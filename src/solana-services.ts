import crypto from "crypto";
import { ethers } from "ethers";

import { SwapQuoteUnavailableError } from "./errors";
import { contractTypeForProgram, programIdFor } from "./programs";

/** Solana fields consumed from a pending Partner API order intent. */
export interface SolanaFeeAuthorization {
	intentId?: string;
	/** Global purchase index bound to the signature. Confirm the intent with the same value. */
	nextCardCounter: string | number;
	signatureData: { messageBase64: string; signatureBase64: string };
	paymentKind?: string;
	/** Backend-built Jupiter transaction. The signature covers its exact swap instruction. */
	swapTransactionBase64?: string;
	/** Jupiter quote matching `swapTransactionBase64`. */
	quoteResponse?: {
		inputMint: string;
		outputMint: string;
		inAmount: string;
		[key: string]: unknown;
	};
}

export interface SolanaCardPurchase {
	intent: {
		intentId: string;
		status: string;
		/** Program ID, when the response includes it at the top level. */
		cardProgram?: string;
		/** The accepted quote. Its token amount is in base units. */
		quote?: {
			programId?: string;
			/** Card being reloaded. Absent when issuing a new card. */
			cardId?: string;
			amount: { currencyCode: string };
			payment: { chain: string; network: string; tokenAddress: string };
			tokenAmountAtomic: string;
			signingMessage?: string;
		};
		feeAuthorization?: SolanaFeeAuthorization;
	};
}

export interface SolanaCardServiceOptions {
	/** Read the profile with the same delegated Partner API session used to create the intent. */
	getProfile(): Promise<{ email: string }>;
}

type SolanaPayload = { execute(options?: unknown): Promise<string> };

/**
 * The parts of `ZebecCardV2Service` (zebec-card-v2-sdk 3.0.3 or later) used here.
 * Structural, so the companion Solana SDK stays optional.
 */
export type SolanaCardService = {
	network: "mainnet-beta" | "devnet";
	provider: {
		publicKey?: { toBase58(): string };
		wallet?: { publicKey?: { toBase58(): string } };
	};
	getNextCardIndex(): Promise<bigint>;
	getCardConfigInfo(): Promise<{ usdcMint: string | { toBase58(): string } }>;
	buySilverCardV2(params: Record<string, unknown>): Promise<SolanaPayload>;
	buyCarbonCardV2(params: Record<string, unknown>): Promise<SolanaPayload>;
};

const WSOL_MINT = "So11111111111111111111111111111111111111112";
const USDC_DECIMALS = 6;
// user (32) | data hash (32) | fee (u64) | purchase PDA (32) | valid until (i64), little-endian
const SIGNED_MESSAGE_SIZE = 112;

const publicKeyBytes = (address: string) =>
	Buffer.from(ethers.getBytes(ethers.toBeHex(ethers.decodeBase58(address), 32)));

/** Pays pending Solana intents using their backend-signed fee authorization. */
export class ZebecCardSolanaService {
	constructor(
		readonly cardService: SolanaCardService,
		private readonly options: SolanaCardServiceOptions,
	) {}

	/**
	 * Resolves once the payment is finalized. Confirm the intent with both returned values.
	 * A rejection after wallet approval is ambiguous: check the chain before paying again.
	 */
	async purchaseCard({
		intent,
	}: SolanaCardPurchase): Promise<{ signature: string; purchaseCounter: number }> {
		const auth = intent.feeAuthorization;
		if (
			intent.status !== "PENDING" ||
			!auth?.signatureData ||
			(auth.intentId !== undefined && auth.intentId !== intent.intentId)
		)
			throw new Error("Expected a pending intent with its Solana fee authorization");
		const quote = intent.quote;
		if (!quote) throw new Error("Partner intent is missing its accepted quote");
		const cardType = contractTypeForProgram(programIdFor(intent));
		const reload = Boolean(quote.cardId);
		if (!reload && /^Action: reload$/m.test(quote.signingMessage ?? ""))
			throw new Error("Reload intent is missing its card ID");
		if (reload && cardType !== "reloadable") throw new Error("Silver cards cannot be reloaded");

		const { provider, network } = this.cardService;
		const buyer = (provider.publicKey ?? provider.wallet?.publicKey)?.toBase58();
		if (!buyer) throw new Error("A connected Solana wallet is required");
		const quoteNetwork = network === "mainnet-beta" ? "MAINNET" : "TESTNET";
		if (quote.payment?.chain !== "SOLANA" || quote.payment.network !== quoteNetwork)
			throw new Error("Partner quote does not match the Solana network");

		const message = Buffer.from(auth.signatureData.messageBase64, "base64");
		const signature = Buffer.from(auth.signatureData.signatureBase64, "base64");
		if (message.length !== SIGNED_MESSAGE_SIZE || signature.length !== 64)
			throw new Error("Unsupported Solana fee authorization layout");
		if (!message.subarray(0, 32).equals(publicKeyBytes(buyer)))
			throw new Error("Fee authorization does not match the connected wallet");
		const validUntil = message.readBigInt64LE(104);
		const assertFresh = () => {
			if (validUntil <= BigInt(Math.floor(Date.now() / 1000)))
				throw new Error("Fee authorization expired");
		};
		assertFresh();

		const purchaseCounter = Number(auth.nextCardCounter);
		if (!Number.isSafeInteger(purchaseCounter) || purchaseCounter <= 0)
			throw new Error("Invalid card purchase counter");
		const amount = BigInt(quote.tokenAmountAtomic);
		const config = await this.cardService.getCardConfigInfo();
		const usdc = typeof config.usdcMint === "string" ? config.usdcMint : config.usdcMint.toBase58();
		const sourceMint = quote.payment.tokenAddress;

		let payment: Record<string, unknown>;
		if (sourceMint === usdc) {
			if (auth.paymentKind === "SWAP" || auth.swapTransactionBase64)
				throw new Error("Swap authorization does not match the direct USDC quote");
			if (amount <= message.readBigUInt64LE(64)) throw new Error("Invalid payment amount");
			const amountBytes = Buffer.alloc(8);
			amountBytes.writeBigUInt64LE(amount);
			const dataHash = crypto
				.createHash("sha256")
				.update(publicKeyBytes(usdc))
				.update(amountBytes)
				.digest();
			if (!message.subarray(32, 64).equals(dataHash))
				throw new Error("Fee authorization does not match the quoted USDC amount");
			payment = {
				amount: ethers.formatUnits(amount, USDC_DECIMALS),
				inputMintAddress: usdc,
				outputMintAddress: usdc,
			};
		} else {
			const swap = auth.quoteResponse;
			if (!auth.swapTransactionBase64 || !swap) throw new SwapQuoteUnavailableError();
			if (
				swap.inputMint !== sourceMint ||
				swap.outputMint !== usdc ||
				amount <= 0n ||
				BigInt(swap.inAmount) !== amount
			)
				throw new Error("Swap route does not match the quoted tokens or amount");
			payment = {
				quoteInfo: swap,
				swapTransactionBytes: Buffer.from(auth.swapTransactionBase64, "base64"),
				wrapAndUnwrapWsol: sourceMint === WSOL_MINT,
			};
		}

		const profile = await this.options.getProfile();
		if (typeof profile?.email !== "string" || !/^[^\s@]+@[^\s@]+$/.test(profile.email))
			throw new Error("Partner profile is missing a valid cardholder email");
		// The counter is shared by all buyers, so read it as late as possible.
		if ((await this.cardService.getNextCardIndex()) !== BigInt(purchaseCounter))
			throw new Error(
				"Card purchase counter has changed; check whether this intent was already paid before requesting a new authorization",
			);

		const params = {
			...payment,
			userAddress: buyer,
			nextCardCounter: BigInt(purchaseCounter),
			emailHash: crypto.createHash("sha256").update(profile.email).digest(),
			currency: quote.amount.currencyCode,
			validUntil,
			signatureData: { message, signature },
		};
		const payload =
			cardType === "reloadable"
				? await this.cardService.buyCarbonCardV2({ ...params, reloadCardId: quote.cardId ?? "" })
				: await this.cardService.buySilverCardV2(params);
		assertFresh();
		const txSignature = await payload.execute({
			commitment: "finalized",
			preflightCommitment: "finalized",
		});
		return { signature: txSignature, purchaseCounter };
	}
}
