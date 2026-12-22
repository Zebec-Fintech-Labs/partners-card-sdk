import { ethers } from "ethers";

import { ERC20__factory, ZebecCard__factory } from "./artifacts";
import { parseSupportedChain, SupportedEvmChain } from "./chains";
import { ZEBEC_CARD_ADDRESS } from "./constants";

/** EVM fields consumed from a pending Partner API order intent. Amounts are base units. */
export interface EvmFeeAuthorization {
	scheme: "EVM_CARD_V2_EIP712";
	messageLayout: "DIRECT_PAYMENT_V2" | "SWAP_AND_BUY_V2";
	intentId: string;
	chainId: string;
	contractAddress: string;
	userAddress: string;
	tokenAddress: string;
	usdcAddress: string;
	amountRaw: string;
	feeAmountRaw: string;
	minReturnAmountRaw?: string;
	nonce: string;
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
	/** Read the profile with the same delegated Partner API session used to create the intent. */
	getProfile(): Promise<{ email: string }>;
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

function contractTypeForProgram(programId: string) {
	if (typeof programId !== "string" || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(programId))
		throw new Error("Invalid card program ID on the partner intent");
	const segments = programId.split("-");
	const carbon = segments.includes("carbon");
	const silver = segments.includes("silver");
	if (carbon === silver) throw new Error("Card program ID must identify either Silver or Carbon");
	return carbon ? "reloadable" : "non_reloadable";
}

function programIdFor({ cardProgram, quote }: EvmCardPurchase["intent"]) {
	const programId = cardProgram ?? quote?.programId;
	if (programId === undefined || programId === null)
		throw new Error("Partner intent is missing its card program ID");
	if (quote?.programId != null && quote.programId !== programId)
		throw new Error("Partner intent and its quote target different card programs");
	return programId;
}

export interface EvmCardPurchase {
	intent: {
		intentId: string;
		status: string;
		/** Program ID, when the response includes it at the top level. */
		cardProgram?: string;
		/** Accepted quote; its program ID is used when `cardProgram` is absent. */
		quote?: { programId?: string };
		feeAuthorization?: EvmFeeAuthorization;
	};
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

// The partner signing backend targets this upgradeable BSC testnet proxy.
const IMPLEMENTATION_SLOT = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";
async function assertBscTestnetV2(provider: ethers.Provider, proxy: string) {
	const block = await provider.getBlockNumber();
	const slot = await provider.getStorage(proxy, IMPLEMENTATION_SLOT, block);
	const implementation = ethers.getAddress(ethers.dataSlice(slot, 12));
	const runtime = ethers.getBytes(await provider.getCode(implementation, block));
	const required = new Set(["0xdecbb73d", "0x59dbfe41"]);
	// Read PUSH4 selector / EQ instructions, skipping immediate data in other pushes.
	for (let i = 0; i < runtime.length && required.size; i++) {
		const opcode = runtime[i];
		if (opcode === 0x63 && runtime[i + 5] === 0x14)
			required.delete(ethers.hexlify(runtime.slice(i + 1, i + 5)));
		if (opcode >= 0x60 && opcode <= 0x7f) i += opcode - 0x5f;
	}
	if (required.size)
		throw new Error(
			"BSC Testnet card proxy is awaiting the expiring v2 direct and swap deployment",
		);
}

function assertFresh(validUntil: bigint) {
	if (validUntil <= BigInt(Math.floor(Date.now() / 1000)))
		throw new Error("Fee authorization expired");
}

export class ZebecCardEvmService {
	constructor(
		readonly signer: ethers.Signer,
		private readonly options: EvmCardServiceOptions,
	) {}

	/** Returns the submitted transaction immediately so the intent can be recovered by hash. */
	async purchaseCard({
		intent,
		route: suppliedRoute,
		wrapNative,
		swapValueWei = 0n,
	}: EvmCardPurchase): Promise<ethers.ContractTransactionResponse> {
		const auth = intent.feeAuthorization;
		if (
			intent.status !== "PENDING" ||
			!auth ||
			auth.scheme !== "EVM_CARD_V2_EIP712" ||
			auth.intentId !== intent.intentId
		)
			throw new Error("Expected a pending intent with its EVM fee authorization");
		const contractCardType = contractTypeForProgram(programIdFor(intent));
		if (!this.signer.provider) throw new Error("A connected wallet is required");
		const network = await this.signer.provider.getNetwork();
		const chainId = parseSupportedChain(Number(network.chainId));
		const proxy = ZEBEC_CARD_ADDRESS[chainId];
		const buyer = ethers.getAddress(await this.signer.getAddress());
		if (
			BigInt(auth.chainId) !== network.chainId ||
			ethers.getAddress(auth.contractAddress) !== proxy ||
			ethers.getAddress(auth.userAddress) !== buyer
		)
			throw new Error("Fee authorization does not match the wallet, network or card proxy");

		if (chainId === SupportedEvmChain.BscTestnet)
			await assertBscTestnetV2(this.signer.provider, proxy);
		const card = ZebecCard__factory.connect(proxy, this.signer);
		const tokenAddress = ethers.getAddress(auth.tokenAddress);
		const token = ERC20__factory.connect(tokenAddress, this.signer);
		const [config, nonce, admin] = await Promise.all([
			card.cardConfig(),
			card.nonces(buyer),
			card.admin(),
		]);
		const usdc = ethers.getAddress(config.usdcAddress);
		if (ethers.getAddress(auth.usdcAddress) !== usdc || BigInt(auth.nonce) !== nonce)
			throw new Error("Settlement token or buyer nonce has changed");

		const amount = BigInt(auth.amountRaw);
		const feeAmount = BigInt(auth.feeAmountRaw);
		const validUntil = BigInt(auth.signatureData.validUntil);
		assertFresh(validUntil);
		const isSwap = auth.messageLayout === "SWAP_AND_BUY_V2";
		if (!isSwap && (suppliedRoute || auth.messageLayout !== "DIRECT_PAYMENT_V2"))
			throw new Error("Swap route does not match the authorized method");
		if (amount <= 0n || feeAmount < 0n || swapValueWei < 0n || (!isSwap && swapValueWei !== 0n))
			throw new Error("Invalid payment amount");
		const domain = { name: "ZebecCard", version: "2", chainId, verifyingContract: proxy };
		const fields = { user: buyer, feeAmount, validUntil, nonce };
		const signed = isSwap
			? { ...fields, srcToken: tokenAddress, srcAmount: amount, dstToken: usdc }
			: { ...fields, token: usdc, amount };
		const signature = auth.signatureData.signature;
		if (
			ethers.verifyTypedData(domain, isSwap ? swapTypes : directTypes, signed, signature) !==
			ethers.getAddress(admin)
		)
			throw new Error("Invalid card fee authorization signature");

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

		const loadBound = route ? route.description.minReturnAmount - feeAmount : amount;
		if (loadBound < config.minCardAmount || loadBound > config.maxCardAmount)
			throw new Error("Payment falls outside the card contract limits");

		const profile = await this.options.getProfile();
		if (typeof profile?.email !== "string" || !/^[^\s@]+@[^\s@]+$/.test(profile.email))
			throw new Error("Partner profile is missing a valid cardholder email");
		const emailHash = ethers.sha256(ethers.toUtf8Bytes(profile.email)).slice(2);
		assertFresh(validUntil);
		const balance = await token.balanceOf(buyer);
		if (balance < amount) {
			if (!wrapNative || ethers.getAddress(await card.wEth()) !== tokenAddress)
				throw new Error("Insufficient payment token balance");
			const wrap = await this.signer.sendTransaction({
				to: tokenAddress,
				value: amount - balance,
				chainId,
			});
			await wrap.wait();
		}
		if ((await token.allowance(buyer, proxy)) < amount) {
			const approval = await token.approve(proxy, amount, { chainId });
			await approval.wait();
		}
		assertFresh(validUntil);
		const args = [feeAmount, validUntil, contractCardType, emailHash, signature] as const;
		return route
			? card.swapAndBuyV2(route.executor, route.description, route.routeData, ...args, {
					chainId,
					value: swapValueWei,
				})
			: card.buyCardDirectV2(amount, ...args, { chainId });
	}
}
