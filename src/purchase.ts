import { encodeBase58 } from "ethers";
import { isDeepStrictEqual } from "node:util";
import type { PartnerSession } from "./partner-api";
import type {
	PartnerQuote,
	PartnerOrderOperation,
	PartnerQuoteQuery,
	PartnerWalletProof,
	PartnerOrderIntent,
	PartnerEvmAuthorization,
	PartnerSolanaAuthorization,
	PartnerPaymentInstructions,
	PartnerPaymentEvidence,
	PartnerOrderConfirmation,
} from "./partner-api-types";
import type { EvmCardPurchase } from "./services";
import type { ZebecCardSolanaService } from "./solana-services";

/** Durable partner storage scoped to one customer and one logical purchase request. */
export interface PurchaseJournal {
	/** Atomically insert once. Return false for an existing request, including concurrent calls. */
	begin(entry: {
		operation: PartnerOrderOperation;
		quote: PartnerQuote;
		proof: PartnerWalletProof;
	}): Promise<boolean>;
	saveIntent(intentId: string): Promise<void>;
	savePayment(intentId: string, payment: PartnerPaymentEvidence): Promise<void>;
}

type Wallet =
	| {
			kind: "evm";
			service: {
				purchaseCard(input: EvmCardPurchase): Promise<{
					hash: string;
					wait(): Promise<{ hash: string; status: number | null } | null>;
				}>;
			};
			options?: Omit<EvmCardPurchase, "intent">;
	  }
	| { kind: "solana"; service: Pick<ZebecCardSolanaService, "purchaseCard"> };

export type PartnerPurchase = (
	| { operation: "create"; query: PartnerQuoteQuery<"create"> }
	| { operation: "reload"; query: PartnerQuoteQuery<"reload"> }
) & {
	/** Present the quote and return the funding wallet's signature over its exact signingMessage. */
	signQuote(quote: PartnerQuote): Promise<string>;
	wallet: Wallet;
	journal: PurchaseJournal;
};

export interface PartnerPurchaseResult extends PartnerOrderConfirmation {
	intentId: string;
	payment: PartnerPaymentEvidence;
}

/** Preserve the submitted transaction even if the partner's durable write fails. */
export class PaymentSaveError extends Error {
	constructor(
		readonly intentId: string,
		readonly payment: PartnerPaymentEvidence,
		cause: unknown,
	) {
		super("Could not save submitted payment. Reconcile this transaction before continuing.", {
			cause,
		});
		this.name = "PaymentSaveError";
	}
}

/** Narrow an API intent for the EVM purchase service. The wallet still validates the authorization. */
export function isEvmOrderIntent(
	intent: PartnerOrderIntent,
): intent is PartnerOrderIntent & { status: "PENDING"; feeAuthorization: PartnerEvmAuthorization } {
	return (
		intent.status === "PENDING" &&
		(intent.feeAuthorization?.scheme === "EVM_CARD_V2_EIP712" ||
			intent.feeAuthorization?.scheme === "EVM_CARD_INTENT_EIP712")
	);
}

/** Narrow an API intent for the Solana purchase service, which requires payment instructions. */
export function isSolanaOrderIntent(intent: PartnerOrderIntent): intent is PartnerOrderIntent & {
	status: "PENDING";
	feeAuthorization: PartnerSolanaAuthorization;
	quote: PartnerQuote & { payment: PartnerPaymentInstructions };
} {
	return (
		intent.status === "PENDING" &&
		!!intent.feeAuthorization &&
		(intent.feeAuthorization.scheme === "SOLANA_CARD_V2_ED25519" ||
			((intent.feeAuthorization.scheme === undefined ||
				intent.feeAuthorization.scheme === "SOLANA_CARD_INTENT_ED25519") &&
				!!intent.feeAuthorization.signatureData?.messageBase64 &&
				!!intent.feeAuthorization.signatureData.signatureBase64)) &&
		intent.quote?.payment?.chain === "SOLANA"
	);
}

async function recordPayment(
	journal: PurchaseJournal,
	intentId: string,
	payment: PartnerPaymentEvidence,
) {
	try {
		await journal.savePayment(intentId, { ...payment });
	} catch (error) {
		throw new PaymentSaveError(intentId, payment, error);
	}
}

export async function runPurchase(
	session: PartnerSession,
	input: PartnerPurchase,
): Promise<PartnerPurchaseResult> {
	const { operation, wallet, journal } = input;
	const query = { ...input.query };
	if (operation === "reload" ? !query.cardId?.trim() : query.cardId !== undefined)
		throw new TypeError("Only a reload requires a card ID");
	if (
		typeof journal?.begin !== "function" ||
		typeof journal.saveIntent !== "function" ||
		typeof journal.savePayment !== "function"
	)
		throw new TypeError("A purchase journal is required");
	if (
		(wallet?.kind !== "evm" && wallet?.kind !== "solana") ||
		typeof wallet.service?.purchaseCard !== "function"
	)
		throw new TypeError("Expected an EVM or Solana wallet service");

	const quote = await session.quoteOrder(operation, query);
	const paymentTerms = quote.payment;
	if (
		!quote.quoteId ||
		!quote.signingMessage ||
		quote.programId !== query.programId ||
		quote.cardId !== query.cardId ||
		!(Date.parse(quote.expiresAt) > Date.now())
	)
		throw new Error("Missing, mismatched or expired card quote");
	if (
		paymentTerms?.method !== "fee-authorization" ||
		paymentTerms.chain !== query.sourceChain.trim().toUpperCase() ||
		quote.signatureScheme !== wallet.kind ||
		(paymentTerms.chain === "SOLANA") !== (wallet.kind === "solana")
	)
		throw new Error("Quote does not support this wallet payment");
	const normalize = (address: string) => (wallet.kind === "evm" ? address.toLowerCase() : address);
	if (normalize(paymentTerms.tokenAddress) !== normalize(query.sourceTokenMint))
		throw new Error("Quote does not match the selected token");

	const signature = await input.signQuote(structuredClone(quote));
	if (!signature?.trim() || Date.parse(quote.expiresAt) <= Date.now())
		throw new Error("Missing wallet signature or expired quote");
	const proof = { quoteId: quote.quoteId, signature };
	if ((await journal.begin(structuredClone({ operation, quote, proof }))) !== true)
		throw new Error("Purchase already started. Reconcile the saved request before continuing.");

	const reserved = await session.reserveOrder(operation, proof);
	const { intentId, feeAuthorization: auth } = reserved;
	if (!intentId) throw new Error("Missing reservation intent ID");
	await journal.saveIntent(intentId);
	if (
		reserved.status !== "PENDING" ||
		reserved.orderId ||
		reserved.txHash ||
		!(Date.parse(reserved.expiresAt) > Date.now())
	)
		throw new Error("Intent is not payable");
	const intent = { ...reserved, quote };
	// Unified Solana authorizations bind the wallet in the signed message.
	// The service checks the signed payment data against the accepted quote.
	const unifiedSolana =
		wallet.kind === "solana" &&
		isSolanaOrderIntent(intent) &&
		intent.feeAuthorization.scheme !== "SOLANA_CARD_V2_ED25519";
	if (unifiedSolana) {
		const message = Buffer.from(intent.feeAuthorization.signatureData.messageBase64, "base64");
		if (message.length < 32 || encodeBase58(message.subarray(0, 32)) !== query.buyerAddress)
			throw new Error("Reservation does not match the signed purchase");
	}
	if (
		(reserved.cardProgram && reserved.cardProgram !== quote.programId) ||
		(reserved.quote && !isDeepStrictEqual(reserved.quote, quote)) ||
		!auth ||
		auth.intentId !== intentId ||
		((!unifiedSolana || auth.amountRaw !== undefined) &&
			auth.amountRaw !== quote.tokenAmountAtomic) ||
		((!unifiedSolana || auth.userAddress !== undefined) &&
			normalize(auth.userAddress ?? "") !== normalize(query.buyerAddress)) ||
		((!unifiedSolana || auth.tokenAddress !== undefined) &&
			normalize(auth.tokenAddress ?? "") !== normalize(paymentTerms.tokenAddress))
	)
		throw new Error("Reservation does not match the signed purchase");
	let payment: PartnerPaymentEvidence;
	if (wallet.kind === "evm" && isEvmOrderIntent(intent)) {
		const tx = await wallet.service.purchaseCard({ ...wallet.options, intent });
		if (!tx.hash) throw new Error("Missing purchase transaction hash");
		payment = { txHash: tx.hash };
		await recordPayment(journal, intentId, payment);
		const receipt = await tx.wait();
		if (receipt?.status !== 1 || receipt.hash !== payment.txHash)
			throw new Error("No successful receipt for the submitted transaction");
	} else if (wallet.kind === "solana" && isSolanaOrderIntent(intent)) {
		const { signature, purchaseCounter }: { signature: string; purchaseCounter?: number } =
			await wallet.service.purchaseCard({ intent });
		if (!signature) throw new Error("Missing Solana payment evidence");
		payment = { txHash: signature, ...(purchaseCounter !== undefined && { purchaseCounter }) };
		await recordPayment(journal, intentId, payment);
		if (
			purchaseCounter !== undefined &&
			(!Number.isSafeInteger(purchaseCounter) ||
				purchaseCounter <= 0 ||
				purchaseCounter !== Number(intent.feeAuthorization.nextCardCounter))
		)
			throw new Error("Unexpected purchase counter");
	} else {
		throw new Error("Intent does not match the wallet type");
	}
	const confirmation = await session.confirmOrder(operation, intentId, payment);
	return { ...confirmation, intentId, payment };
}
