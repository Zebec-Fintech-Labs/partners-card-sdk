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

export interface EvmV2Authorization extends Omit<EvmFeeAuthorization, "scheme" | "messageLayout"> {
	scheme: "EVM_CARD_V2_EIP712";
	messageLayout: "DIRECT_PAYMENT_V2" | "SWAP_AND_BUY_V2";
	nonce: string;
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
		feeAuthorization?: EvmFeeAuthorization | EvmV2Authorization;
		cardProgram?: string;
		quote?: { programId: string; payment?: { tokenAddress: string } };
	};
	/** V2 only. SHA-256 of the profile email as 64 hex digits without 0x. */
	v2EmailHash?: string;
	/** Optional precomputed route. Otherwise the configured resolver supplies the swap route. */
	route?: EvmSwapRoute;
	/** Wrap the missing source-token balance using native currency. */
	wrapNative?: boolean;
	/** Additional native value explicitly required by a payable swap route, in wei. */
	swapValueWei?: bigint;
}

const uint = (name: string) => ({ name, type: "uint256" });
const address = (name: string) => ({ name, type: "address" });
const feeFields = [uint("feeAmount"), uint("validUntil"), uint("nonce")];
const directTypes = {
	DirectPaymentV2: [address("user"), address("token"), uint("amount"), ...feeFields],
};
const swapTypes = {
	SwapAndBuyV2: [
		address("user"),
		address("srcToken"),
		uint("srcAmount"),
		address("dstToken"),
		...feeFields,
	],
};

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
const cardInterface = ZebecCard__factory.createInterface();

// The partner signing backend targets this upgradeable BSC testnet proxy.
const IMPLEMENTATION_SLOT = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";
async function assertBscTestnetMethod(
	provider: ethers.Provider,
	proxy: string,
	method: "executeCardIntent" | "buyCardDirectV2" | "swapAndBuyV2",
) {
	const selector = cardInterface.getFunction(method).selector;
	const block = await provider.getBlockNumber();
	const slot = await provider.getStorage(proxy, IMPLEMENTATION_SLOT, block);
	const implementation = ethers.getAddress(ethers.dataSlice(slot, 12));
	const runtime = ethers.getBytes(await provider.getCode(implementation, block));
	let found = false;
	// Read PUSH4 selector / EQ instructions, skipping immediate data in other pushes.
	for (let i = 0; i < runtime.length && !found; i++) {
		const opcode = runtime[i];
		if (opcode === 0x63 && runtime[i + 5] === 0x14)
			found = ethers.hexlify(runtime.slice(i + 1, i + 5)) === selector;
		if (opcode >= 0x60 && opcode <= 0x7f) i += opcode - 0x5f;
	}
	if (!found)
		throw new Error(
			`BSC Testnet card proxy is awaiting the ${method === "executeCardIntent" ? "unified card intent" : method} deployment`,
		);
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

function contractTypeForProgram(programId: string) {
	if (typeof programId !== "string" || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(programId))
		throw new Error("Invalid card program ID on the partner intent");
	const segments = programId.split("-");
	const carbon = segments.includes("carbon");
	const silver = segments.includes("silver");
	if (carbon === silver) throw new Error("Card program ID must identify either Silver or Carbon");
	return carbon ? "reloadable" : "non_reloadable";
}

async function readIntentSigner(
	card: ReturnType<typeof ZebecCard__factory.connect>,
	buyer: string,
	intentId: string,
	usdc: string,
) {
	const [config, purchase] = await Promise.all([
		card.cardConfigV2(),
		card.cardIntentPurchases(buyer, intentId),
	]);
	if (ethers.getAddress(config.usdcAddress) !== usdc)
		throw new Error("Settlement token has changed");
	if (config.paused) throw new Error("Card intent purchases are paused");
	if (purchase.purchasedAt !== 0n) throw new Error("Card intent was already executed");
	return ethers.getAddress(config.feeSigner);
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
		v2EmailHash,
		wrapNative,
		swapValueWei = 0n,
	}: EvmCardPurchase): Promise<ethers.ContractTransactionResponse> {
		const auth = intent.feeAuthorization;
		if (
			intent.status !== "PENDING" ||
			!auth ||
			!(
				(auth.scheme === "EVM_CARD_INTENT_EIP712" && auth.messageLayout === "CARD_INTENT_V1") ||
				(auth.scheme === "EVM_CARD_V2_EIP712" &&
					(auth.messageLayout === "DIRECT_PAYMENT_V2" || auth.messageLayout === "SWAP_AND_BUY_V2"))
			) ||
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
		const v2 = auth.scheme === "EVM_CARD_V2_EIP712";
		const method = !v2
			? "executeCardIntent"
			: auth.messageLayout === "SWAP_AND_BUY_V2"
				? "swapAndBuyV2"
				: "buyCardDirectV2";
		if (chainId === SupportedEvmChain.BscTestnet)
			await assertBscTestnetMethod(this.signer.provider, proxy, method);

		const intentId = intentIdBytes(intent.intentId);
		const card = ZebecCard__factory.connect(proxy, this.signer);
		const tokenAddress = ethers.getAddress(auth.tokenAddress);
		const token = ERC20__factory.connect(tokenAddress, this.signer);
		const usdc = ethers.getAddress(auth.usdcAddress);
		const isSwap = tokenAddress !== usdc;
		if (
			intent.quote?.payment?.tokenAddress === "native" &&
			ethers.getAddress(await card.wEth()) !== tokenAddress
		)
			throw new Error("Native quote requires the wrapped native token");
		let legacy: { cardType: string; emailHash: string; nonce: bigint; admin: string } | undefined;
		if (v2) {
			if (!intent.quote || (intent.cardProgram && intent.cardProgram !== intent.quote.programId))
				throw new Error("Expected a matching V2 card program quote");
			if (!v2EmailHash || !/^[a-f0-9]{64}$/.test(v2EmailHash))
				throw new Error("V2 requires the cardholder email hash");
			if (isSwap !== (auth.messageLayout === "SWAP_AND_BUY_V2"))
				throw new Error("V2 layout does not match the payment token");
			const [config, nonce, admin] = await Promise.all([
				card.cardConfig(),
				card.nonces(buyer),
				card.admin(),
			]);
			if (BigInt(auth.nonce) !== nonce) throw new Error("Buyer nonce has changed");
			if (ethers.getAddress(config.usdcAddress) !== usdc)
				throw new Error("Settlement token has changed");
			legacy = {
				cardType: contractTypeForProgram(intent.quote.programId),
				emailHash: v2EmailHash,
				nonce,
				admin: ethers.getAddress(admin),
			};
		}
		const feeSigner = legacy ? legacy.admin : await readIntentSigner(card, buyer, intentId, usdc);
		if (chainId === SupportedEvmChain.BaseSepolia && usdc !== USDC_ADDRESS[chainId])
			throw new Error("Settlement token has changed");
		if (feeSigner === ethers.ZeroAddress)
			throw new Error("Card intent fee signer is not configured");

		const amount = BigInt(auth.amountRaw);
		const feeAmount = BigInt(auth.feeAmountRaw);
		const validUntil = BigInt(auth.signatureData.validUntil);
		assertFresh(validUntil);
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
			// Keep the validated route stable across asynchronous approval prompts.
			route = { ...route, description: { ...route.description } };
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

		const signature = auth.signatureData.signature;
		const domain = { name: "ZebecCard", version: "2", chainId, verifyingContract: proxy };
		let swapData = "0x";
		if (legacy) {
			const fields = { user: buyer, feeAmount, validUntil, nonce: legacy.nonce };
			const signed = isSwap
				? { ...fields, srcToken: tokenAddress, srcAmount: amount, dstToken: usdc }
				: { ...fields, token: usdc, amount };
			if (
				ethers.verifyTypedData(domain, isSwap ? swapTypes : directTypes, signed, signature) !==
				feeSigner
			)
				throw new Error("Invalid card fee authorization signature");
		} else {
			swapData = route
				? abi.encode(
						["address", swapDescriptionType, "bytes"],
						[route.executor, route.description, route.routeData],
					)
				: "0x";
			const payloadHash = route
				? ethers.keccak256(swapData)
				: ethers.keccak256(abi.encode(["address", "uint256"], [usdc, amount]));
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
		}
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
		if (legacy) {
			const args = [feeAmount, validUntil, legacy.cardType, legacy.emailHash, signature] as const;
			return route
				? card.swapAndBuyV2(route.executor, route.description, route.routeData, ...args, {
						chainId,
						value: swapValueWei,
					})
				: card.buyCardDirectV2(amount, ...args, { chainId });
		}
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
