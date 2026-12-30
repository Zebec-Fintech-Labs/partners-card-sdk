import { ethers } from "ethers";

import { ERC20__factory, ZebecCard__factory } from "./artifacts/typechain-types/index.js";
import { parseSupportedChain, SupportedEvmChain } from "./chains.js";
import { USDC_ADDRESS, ZEBEC_CARD_ADDRESS } from "./constants.js";

/** EVM fields consumed from a pending Partner API order intent. Amounts are base units. */
export interface EvmFeeAuthorization {
	scheme: "EVM_CARD_INTENT_EIP712";
	messageLayout: "CARD_INTENT_V1";
	intentId: string;
	chainId: string;
	contractAddress: string;
	userAddress: string;
	tokenAddress: string;
	usdcAddress: string;
	amountRaw: string;
	feeAmountRaw: string;
	minReturnAmountRaw?: string;
	paymentKind?: string;
	signatureData: { validUntil: string; signature: string };
}

export interface EvmSwapRoute {
	executor: string;
	routeData: string;
	description: {
		srcToken: string;
		dstToken: string;
		srcReceiver: string;
		dstReceiver: string;
		amount: bigint;
		minReturnAmount: bigint;
		flags: bigint;
	};
}

/** Convert the human-readable amounts in a Partner 1inch rawQuote.swapParams. */
export function fromPartnerSwapParams(
	params: Omit<EvmSwapRoute, "description"> & {
		description: Omit<EvmSwapRoute["description"], "amount" | "minReturnAmount" | "flags"> & {
			srcAmount: string;
			minReturnAmount: string;
			flags: string;
		};
	},
	sourceDecimals: number,
	settlementDecimals: number,
): EvmSwapRoute {
	const { srcAmount, minReturnAmount, flags, ...addresses } = params.description;
	return {
		...params,
		description: {
			...addresses,
			amount: ethers.parseUnits(srcAmount, sourceDecimals),
			minReturnAmount: ethers.parseUnits(minReturnAmount, settlementDecimals),
			flags: BigInt(flags),
		},
	};
}

export interface EvmCardServiceOptions {
	/** Pin independently of the authorization, never copy from the quote. */
	baseSepoliaCardAddress?: string;
	resolveSwapRoute?(request: {
		intentId: string;
		chainId: number;
		buyer: string;
		cardContract: string;
		sourceToken: string;
		settlementToken: string;
		amount: bigint;
		minReturnAmount: bigint;
	}): Promise<EvmSwapRoute>;
}

export interface EvmCardPurchase {
	intent: {
		intentId: string;
		status: string;
		feeAuthorization?: EvmFeeAuthorization;
	};
	/** Optional precomputed route. Otherwise the configured resolver supplies the swap route. */
	route?: EvmSwapRoute;
	/** Wrap the missing source-token balance using native currency. */
	wrapNative?: boolean;
	/** Additional native value explicitly required by a payable swap route, in wei. */
	swapValueWei?: bigint;
}

const cardIntentTypes = {
	CardIntent: [
		{ name: "layoutVersion", type: "uint8" },
		{ name: "paymentKind", type: "uint8" },
		{ name: "intentId", type: "bytes16" },
		{ name: "user", type: "address" },
		{ name: "payloadHash", type: "bytes32" },
		{ name: "feeAmount", type: "uint256" },
		{ name: "validUntil", type: "uint256" },
	],
};
const swapDescriptionType =
	"tuple(address srcToken,address dstToken,address srcReceiver,address dstReceiver,uint256 amount,uint256 minReturnAmount,uint256 flags)";
const abi = ethers.AbiCoder.defaultAbiCoder();
const cardIntentSelector =
	ZebecCard__factory.createInterface().getFunction("executeCardIntent").selector;

// The partner signing backend targets this upgradeable BSC testnet proxy.
const IMPLEMENTATION_SLOT = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";
async function assertBscTestnetCardIntent(provider: ethers.Provider, proxy: string) {
	const block = await provider.getBlockNumber();
	const slot = await provider.getStorage(proxy, IMPLEMENTATION_SLOT, block);
	const implementation = ethers.getAddress(ethers.dataSlice(slot, 12));
	const runtime = ethers.getBytes(await provider.getCode(implementation, block));
	let found = false;
	// Read PUSH4 selector / EQ instructions, skipping immediate data in other pushes.
	for (let i = 0; i < runtime.length && !found; i++) {
		const opcode = runtime[i];
		if (opcode === 0x63 && runtime[i + 5] === 0x14)
			found = ethers.hexlify(runtime.slice(i + 1, i + 5)) === cardIntentSelector;
		if (opcode >= 0x60 && opcode <= 0x7f) i += opcode - 0x5f;
	}
	if (!found)
		throw new Error("BSC Testnet card proxy is awaiting the unified card intent deployment");
}

function assertFresh(validUntil: bigint) {
	if (validUntil <= BigInt(Math.floor(Date.now() / 1000)))
		throw new Error("Fee authorization expired");
}

function intentIdBytes(intentId: string) {
	if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(intentId))
		throw new Error("EVM card intent ID must be a UUID");
	return ethers.hexlify(ethers.getBytes(`0x${intentId.replaceAll("-", "")}`));
}

export class ZebecCardEvmService {
	constructor(
		readonly signer: ethers.Signer,
		private readonly options: EvmCardServiceOptions = {},
	) {}

	/** Returns the submitted transaction immediately so the intent can be recovered by hash. */
	async executeIntent({
		intent,
		route: suppliedRoute,
		wrapNative,
		swapValueWei = 0n,
	}: EvmCardPurchase): Promise<ethers.ContractTransactionResponse> {
		const auth = intent.feeAuthorization;
		if (
			intent.status !== "PENDING" ||
			!auth ||
			auth.scheme !== "EVM_CARD_INTENT_EIP712" ||
			auth.messageLayout !== "CARD_INTENT_V1" ||
			auth.intentId !== intent.intentId
		)
			throw new Error("Expected a pending intent with its EVM fee authorization");
		if (!this.signer.provider) throw new Error("A connected wallet is required");
		const network = await this.signer.provider.getNetwork();
		const chainId = parseSupportedChain(Number(network.chainId));
		const configured =
			chainId === SupportedEvmChain.BaseSepolia
				? this.options.baseSepoliaCardAddress
				: ZEBEC_CARD_ADDRESS[chainId];
		if (
			!configured ||
			!ethers.isAddress(configured) ||
			ethers.getAddress(configured) === ethers.ZeroAddress
		)
			throw new Error("Configure a trusted Base Sepolia card proxy before payment");
		const proxy = ethers.getAddress(configured);
		const buyer = ethers.getAddress(await this.signer.getAddress());
		if (
			BigInt(auth.chainId) !== network.chainId ||
			ethers.getAddress(auth.contractAddress) !== proxy ||
			ethers.getAddress(auth.userAddress) !== buyer
		)
			throw new Error("Fee authorization does not match the wallet, network or card proxy");
		if (chainId === SupportedEvmChain.BscTestnet)
			await assertBscTestnetCardIntent(this.signer.provider, proxy);

		const intentId = intentIdBytes(intent.intentId);
		const card = ZebecCard__factory.connect(proxy, this.signer);
		const tokenAddress = ethers.getAddress(auth.tokenAddress);
		const token = ERC20__factory.connect(tokenAddress, this.signer);
		const [config, purchase] = await Promise.all([
			card.cardConfigV2(),
			card.cardIntentPurchases(buyer, intentId),
		]);
		const usdc = ethers.getAddress(config.usdcAddress);
		if (
			(chainId === SupportedEvmChain.BaseSepolia && usdc !== USDC_ADDRESS[chainId]) ||
			ethers.getAddress(auth.usdcAddress) !== usdc
		)
			throw new Error("Settlement token has changed");
		if (!config.feeSigner || ethers.getAddress(config.feeSigner) === ethers.ZeroAddress)
			throw new Error("Card intent fee signer is not configured");
		const feeSigner = ethers.getAddress(config.feeSigner);
		if (config.paused) throw new Error("Card intent purchases are paused");
		if (purchase.purchasedAt !== 0n) throw new Error("Card intent was already executed");

		const amount = BigInt(auth.amountRaw);
		const feeAmount = BigInt(auth.feeAmountRaw);
		const validUntil = BigInt(auth.signatureData.validUntil);
		assertFresh(validUntil);
		const isSwap = tokenAddress !== usdc;
		const expectedKind = isSwap ? "SWAP" : "DIRECT";
		if (auth.paymentKind && auth.paymentKind.toUpperCase() !== expectedKind)
			throw new Error("Payment authorization does not match the quoted payment token");
		if (amount <= 0n || feeAmount < 0n || swapValueWei < 0n || (!isSwap && swapValueWei !== 0n))
			throw new Error("Invalid payment amount");

		let route = suppliedRoute;
		if (isSwap && !route) {
			if (!this.options.resolveSwapRoute || auth.minReturnAmountRaw === undefined)
				throw new Error("Swap purchase requires a route resolver and authorized minimum output");
			route = await this.options.resolveSwapRoute({
				intentId: intent.intentId,
				chainId,
				buyer,
				cardContract: proxy,
				sourceToken: tokenAddress,
				settlementToken: usdc,
				amount,
				minReturnAmount: BigInt(auth.minReturnAmountRaw),
			});
			if (!route) throw new Error("Swap route unavailable for this intent");
			assertFresh(validUntil);
		}
		if (route) {
			if (!isSwap) throw new Error("Swap route does not match the authorized payment token");
			const desc = route.description;
			if (
				ethers.getAddress(desc.srcToken) !== tokenAddress ||
				ethers.getAddress(desc.dstToken) !== usdc ||
				ethers.getAddress(desc.dstReceiver) !== proxy ||
				ethers.getAddress(desc.srcReceiver) !== ethers.getAddress(route.executor) ||
				ethers.getAddress(route.executor) === ethers.ZeroAddress ||
				!ethers.isHexString(route.routeData, true) ||
				route.routeData === "0x" ||
				desc.amount !== amount ||
				auth.minReturnAmountRaw === undefined ||
				desc.minReturnAmount < BigInt(auth.minReturnAmountRaw) ||
				desc.minReturnAmount <= feeAmount ||
				desc.flags < 0n
			)
				throw new Error(
					"Swap route does not satisfy the authorized tokens, receivers, amount or minimum output",
				);
		} else if (tokenAddress !== usdc || feeAmount >= amount || wrapNative) {
			throw new Error("Direct payment requires the authorized USDC amount");
		}

		const swapData = route
			? abi.encode(
					["address", swapDescriptionType, "bytes"],
					[route.executor, route.description, route.routeData],
				)
			: "0x";
		const payloadHash = route
			? ethers.keccak256(swapData)
			: ethers.keccak256(abi.encode(["address", "uint256"], [usdc, amount]));
		const signature = auth.signatureData.signature;
		const domain = { name: "ZebecCard", version: "2", chainId, verifyingContract: proxy };
		const signed = {
			layoutVersion: 1,
			paymentKind: route ? 1 : 0,
			intentId,
			user: buyer,
			payloadHash,
			feeAmount,
			validUntil,
		};
		if (ethers.verifyTypedData(domain, cardIntentTypes, signed, signature) !== feeSigner)
			throw new Error("Invalid card fee authorization signature");

		assertFresh(validUntil);
		const balance = await token.balanceOf(buyer);
		if (balance < amount) {
			if (!wrapNative || ethers.getAddress(await card.wEth()) !== tokenAddress)
				throw new Error("Insufficient payment token balance");
			assertFresh(validUntil);
			const wrap = await this.signer.sendTransaction({
				to: tokenAddress,
				value: amount - balance,
				chainId,
			});
			await wrap.wait();
		}
		if ((await token.allowance(buyer, proxy)) < amount) {
			assertFresh(validUntil);
			const approval = await token.approve(proxy, amount, { chainId });
			await approval.wait();
		}
		assertFresh(validUntil);
		return card.executeCardIntent(
			{
				intentId,
				paymentKind: route ? 1 : 0,
				amount: route ? 0n : amount,
				swapData,
				feeAmount,
				validUntil,
			},
			signature,
			{ chainId, value: swapValueWei },
		);
	}
}
