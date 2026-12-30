import { AnchorProvider, BN, Program } from "@coral-xyz/anchor";
import {
	AccountMeta,
	AddressLookupTableAccount,
	ComputeBudgetProgram,
	Ed25519Program,
	PublicKey,
	Transaction,
	TransactionInstruction,
	TransactionMessage,
	VersionedTransaction,
} from "@solana/web3.js";
import { getBytes, sha256 } from "ethers";
import { Buffer } from "buffer";

import { ZEBEC_INSTANT_CARD_IDL } from "./artifacts/index.js";
import type { ZebecInstantCard } from "./artifacts/index.js";
import { SwapQuoteUnavailableError } from "./errors.js";

export type SolanaNetwork = "mainnet-beta" | "devnet";
export type SolanaCardProgram = Program<ZebecInstantCard>;

/** Structural wallet accepted by `AnchorProvider`, without depending on Anchor's wallet class. */
export interface AnchorWallet {
	publicKey: PublicKey;
	signTransaction<T extends Transaction | VersionedTransaction>(transaction: T): Promise<T>;
	signAllTransactions<T extends Transaction | VersionedTransaction>(
		transactions: T[],
	): Promise<T[]>;
}

/** Solana fields consumed from a pending Partner API order intent. */
export interface SolanaFeeAuthorization {
	scheme: "SOLANA_CARD_INTENT_ED25519";
	messageLayout: "CARD_INTENT_V1";
	intentId: string;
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
		/** The accepted quote. Its token amount is in base units. */
		quote?: {
			amount: { currencyCode: string };
			payment: { chain: string; network: string; tokenAddress: string };
			tokenAmountAtomic: string;
		};
		feeAuthorization?: SolanaFeeAuthorization;
	};
}

const CONFIG_PROGRAM_ID = new PublicKey("zCNFkvPNsC72zcFZQ6R2ogGpN8BPE124y4bAJhCD2QC");
const JUPITER_PROGRAM_ID = new PublicKey("JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4");
// Contract layout v4 prefixes version, payment kind and UUID to the signed payment terms.
const INTENT_LAYOUT_VERSION = 4;
const SIGNED_MESSAGE_SIZE = 130;

/** Review setup and cleanup instructions not covered by the fee signature. */
export type ApproveSwapInstructions = (instructions: {
	before: readonly TransactionInstruction[];
	after: readonly TransactionInstruction[];
}) => boolean | Promise<boolean>;

interface SwapInstruction {
	data: Buffer;
	keys: AccountMeta[];
	before: TransactionInstruction[];
	after: TransactionInstruction[];
	lookupTables: AddressLookupTableAccount[];
}

function decodeIntentId(intentId: string): Buffer {
	if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(intentId))
		throw new Error("Solana card intent ID must be a UUID");
	return Buffer.from(intentId.replaceAll("-", ""), "hex");
}

/** Pays pending Solana intents with the unified execute_card_intent instruction. */
export class ZebecCardSolanaService {
	readonly program: SolanaCardProgram;

	constructor(
		readonly provider: AnchorProvider,
		readonly network: SolanaNetwork,
		program?: SolanaCardProgram,
		private readonly approveSwapInstructions?: ApproveSwapInstructions,
	) {
		this.program = program ?? new Program<ZebecInstantCard>(ZEBEC_INSTANT_CARD_IDL, provider);
	}

	/**
	 * Resolves once the payment is finalized. A rejection after wallet approval is ambiguous:
	 * check the chain before paying again.
	 */
	async executeIntent({ intent }: SolanaCardPurchase): Promise<{ signature: string }> {
		const auth = intent.feeAuthorization;
		if (
			intent.status !== "PENDING" ||
			!auth?.signatureData ||
			auth.scheme !== "SOLANA_CARD_INTENT_ED25519" ||
			auth.messageLayout !== "CARD_INTENT_V1" ||
			auth.intentId !== intent.intentId
		)
			throw new Error("Expected a pending intent with its Solana fee authorization");
		const quote = intent.quote;
		if (!quote) throw new Error("Partner intent is missing its accepted quote");

		const user = this.provider.publicKey;
		if (!user) throw new Error("A connected Solana wallet is required");
		if (
			quote.payment?.chain !== "SOLANA" ||
			quote.payment.network !== (this.network === "mainnet-beta" ? "MAINNET" : "TESTNET")
		)
			throw new Error("Partner quote does not match the Solana network");

		const message = Buffer.from(auth.signatureData.messageBase64, "base64");
		const signature = Buffer.from(auth.signatureData.signatureBase64, "base64");
		if (
			message.length !== SIGNED_MESSAGE_SIZE ||
			message[0] !== INTENT_LAYOUT_VERSION ||
			signature.length !== 64
		)
			throw new Error("Unsupported Solana fee authorization layout");
		const intentId = decodeIntentId(intent.intentId);
		if (!message.subarray(2, 18).equals(intentId))
			throw new Error("Fee authorization does not match the intent ID");
		if (!message.subarray(18, 50).equals(user.toBuffer()))
			throw new Error("Fee authorization does not match the connected wallet");
		const validUntil = message.readBigInt64LE(122);
		const assertFresh = () => {
			if (validUntil <= BigInt(Math.floor(Date.now() / 1000)))
				throw new Error("Fee authorization expired");
		};
		assertFresh();

		const [cardPurchasePda] = PublicKey.findProgramAddressSync(
			[Buffer.from("user_card_intent"), user.toBuffer(), intentId],
			this.program.programId,
		);
		if (!message.subarray(90, 122).equals(cardPurchasePda.toBuffer()))
			throw new Error("Fee authorization does not match the intent purchase account");
		const feeAmount = message.readBigUInt64LE(82);

		const [cardConfigV2] = PublicKey.findProgramAddressSync(
			[Buffer.from("card_config_v2")],
			CONFIG_PROGRAM_ID,
		);
		const config = await this.program.account.cardConfigV2.fetch(cardConfigV2, "confirmed");
		if (config.paused) throw new Error("Solana card purchases are paused");
		const usdc = config.usdcMint;
		const sourceMint = quote.payment.tokenAddress;
		const direct = sourceMint === usdc.toBase58();
		const expectedKind = direct ? "DIRECT" : "SWAP";
		if (
			message[1] !== (direct ? 0 : 1) ||
			(auth.paymentKind && auth.paymentKind.toUpperCase() !== expectedKind)
		)
			throw new Error("Payment authorization does not match the quoted payment token");

		let amount = 0n;
		let swap: SwapInstruction | undefined;
		let dataHash: Buffer;
		if (direct) {
			if (auth.swapTransactionBase64)
				throw new Error("Swap authorization does not match the direct USDC quote");
			amount = BigInt(quote.tokenAmountAtomic);
			if (amount <= feeAmount) throw new Error("Invalid payment amount");
			const amountBytes = Buffer.alloc(8);
			amountBytes.writeBigUInt64LE(amount);
			dataHash = Buffer.from(getBytes(sha256(Buffer.concat([usdc.toBuffer(), amountBytes]))));
		} else {
			const route = auth.quoteResponse;
			if (!auth.swapTransactionBase64 || !route) throw new SwapQuoteUnavailableError();
			if (
				route.inputMint !== sourceMint ||
				route.outputMint !== usdc.toBase58() ||
				BigInt(route.inAmount) !== BigInt(quote.tokenAmountAtomic) ||
				BigInt(route.inAmount) <= 0n
			)
				throw new Error("Swap route does not match the quoted tokens or amount");
			swap = await this.readSwapTransaction(auth.swapTransactionBase64, user);
			dataHash = Buffer.from(getBytes(sha256(swap.data)));
		}
		if (!message.subarray(50, 82).equals(dataHash))
			throw new Error("Fee authorization does not match the payment instruction");

		if (swap) {
			const { before, after } = swap;
			// A unit limit alone cannot transfer assets or set a priority fee.
			const needsReview = [...before, ...after].some(
				(ix) =>
					!ix.programId.equals(ComputeBudgetProgram.programId) ||
					ix.keys.length !== 0 ||
					ix.data.length !== 5 ||
					ix.data[0] !== 2,
			);
			if (needsReview && (await this.approveSwapInstructions?.({ before, after })) !== true)
				throw new Error("Unapproved swap setup or cleanup instructions");
		}

		const { getAssociatedTokenAddressSync } = await import("@solana/spl-token");
		const executeInstruction = await this.program.methods
			.executeCardIntent({
				intentId: Array.from(intentId),
				paymentKind: direct ? { direct: {} } : { swap: {} },
				amount: new BN(amount.toString()),
				swapData: swap?.data ?? Buffer.alloc(0),
				feeAmount: new BN(feeAmount.toString()),
				validUntil: new BN(validUntil.toString()),
			})
			.accounts({
				user,
				feePayer: user,
				usdcToken: usdc,
				cardPurchasePda,
				cardVault: config.cardVault,
				cardVaultAta: getAssociatedTokenAddressSync(usdc, config.cardVault, true),
				revenueVault: config.revenueVault,
				revenueVaultAta: getAssociatedTokenAddressSync(usdc, config.revenueVault, true),
			})
			.accountsPartial({ jupiterProgram: direct ? null : JUPITER_PROGRAM_ID })
			.remainingAccounts(swap?.keys ?? [])
			.instruction();
		const ed25519Instruction = Ed25519Program.createInstructionWithPublicKey({
			publicKey: config.feeSigner.toBytes(),
			signature,
			message,
		});
		const instructions = [
			...(swap?.before ?? []),
			ed25519Instruction,
			executeInstruction,
			...(swap?.after ?? []),
		];
		const { blockhash, lastValidBlockHeight } =
			await this.provider.connection.getLatestBlockhash("finalized");
		const transaction = new VersionedTransaction(
			new TransactionMessage({
				payerKey: user,
				recentBlockhash: blockhash,
				instructions,
			}).compileToV0Message(swap?.lookupTables ?? []),
		);
		assertFresh();
		const txSignature = await this.provider.sendAndConfirm(transaction, [], {
			commitment: "finalized",
			preflightCommitment: "finalized",
			blockhash: { blockhash, lastValidBlockHeight },
		});
		return { signature: txSignature };
	}

	private async readSwapTransaction(serialized: string, user: PublicKey): Promise<SwapInstruction> {
		const transaction = VersionedTransaction.deserialize(Buffer.from(serialized, "base64"));
		if (!transaction.message.staticAccountKeys[0]?.equals(user))
			throw new Error("Swap transaction fee payer does not match the connected wallet");
		const lookupTables = await Promise.all(
			transaction.message.addressTableLookups.map(async (lookup) => {
				const info = await this.provider.connection.getAccountInfo(lookup.accountKey, "confirmed");
				if (!info) throw new Error(`Address lookup table not found: ${lookup.accountKey}`);
				return new AddressLookupTableAccount({
					key: lookup.accountKey,
					state: AddressLookupTableAccount.deserialize(info.data),
				});
			}),
		);
		const message = TransactionMessage.decompile(transaction.message, {
			addressLookupTableAccounts: lookupTables,
		});
		const swapIndexes = message.instructions.flatMap((instruction, index) =>
			instruction.programId.equals(JUPITER_PROGRAM_ID) ? [index] : [],
		);
		if (swapIndexes.length !== 1)
			throw new Error("Swap transaction must contain exactly one Jupiter instruction");
		const swapIndex = swapIndexes[0];
		const swapInstruction = message.instructions[swapIndex];
		return {
			data: swapInstruction.data,
			keys: swapInstruction.keys,
			before: message.instructions.slice(0, swapIndex),
			after: message.instructions.slice(swapIndex + 1),
			lookupTables,
		};
	}
}
