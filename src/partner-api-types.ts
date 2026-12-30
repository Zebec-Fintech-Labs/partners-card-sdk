import type { EvmFeeAuthorization, EvmV2Authorization } from "./services";
import type { SolanaFeeAuthorization } from "./solana-services";

export type PartnerOrderOperation = "create" | "reload";

export interface PartnerToken {
	accessToken: string;
	tokenType: "Bearer";
	expiresIn: number;
	scope: "partner-delegated";
}

export interface PartnerOtpSession extends PartnerToken {
	userId: string;
	isNewUser: boolean;
}

export interface PartnerOtpDelivery {
	success: boolean;
	maskedEmail: string;
	expiresIn: number;
}

export interface PartnerProfileInput {
	firstName?: string;
	lastName?: string;
	address1?: string;
	address2?: string | null;
	city?: string;
	state?: string;
	postalCode?: string;
	countryCode?: string;
	language?: string | null;
	mobilePhone?: string;
	dialCode?: string;
}

export interface PartnerProfile {
	userId: string;
	email: string;
	profile: PartnerProfileInput;
	isComplete: boolean;
	missingFields: Array<keyof PartnerProfileInput>;
	isLocked: boolean;
}

export interface PartnerFundingToken {
	symbol: string;
	chain: string;
	network: string;
	sourceTokenMint: string;
	decimals: number;
}

export interface PartnerFundingProgram {
	programId: string;
	displayName: string;
	currencies: string[];
	acceptedTokens: PartnerFundingToken[];
}

type QuoteQuery = {
	programId: string;
	sourceChain: string;
	sourceTokenMint: string;
	buyerAddress: string;
	transferMode?: "public" | "private";
};

/** Use decimal strings to preserve the exact amount the customer entered. */
export type PartnerQuoteQuery<Operation extends PartnerOrderOperation> = QuoteQuery &
	(Operation extends "reload"
		? { sourceAmount: string | number; cardId: string; targetAmount?: never }
		: { cardId?: never } & (
				| { sourceAmount: string | number; targetAmount?: never }
				/** Available for direct Solana USDC Silver issuance. */
				| { targetAmount: string | number; sourceAmount?: never }
			));

export interface PartnerPaymentInstructions {
	method: "fee-authorization" | "deposit" | "odyssey-contract" | "sui-contract";
	chain: string;
	network: string;
	tokenAddress: string;
	receivingAddress?: string;
	tag?: string;
	requiresSwap?: boolean;
	transferMode?: "public" | "private";
	rawSwapQuote?: unknown;
}

interface CardAmount {
	amount: number;
	currencyCode: string;
}

export interface PartnerQuote {
	quoteId: string;
	programId: string;
	cardId?: string;
	amount: CardAmount;
	tokenAmountAtomic: string;
	expiresAt: string;
	signingMessage: string;
	signingNonce?: string;
	signatureScheme?: string;
	payment?: PartnerPaymentInstructions;
	feeAmount?: string;
	feeCurrency?: string;
	/** Direct Solana USDC exact-output quotes only, in atomic units. */
	feeAmountAtomic?: string;
	netAmountAtomic?: string;
}

export interface PartnerWalletProof {
	quoteId: string;
	signature: string;
	publicKey?: string;
	cantonAlgorithm?: "ed25519" | "ec-dsa-sha-256" | "ec-dsa-sha-384";
	signatureTimestamp?: number;
	domain?: string;
	signatureAddress?: string;
	walletStateInit?: string;
}

export interface PartnerEvmAuthorization extends EvmFeeAuthorization {
	feeQuoteId: string;
	amount: string;
	signerAddress: string;
	signatureData: EvmFeeAuthorization["signatureData"] & { feeAmount: string };
}

export type PartnerEvmV2Authorization = EvmV2Authorization &
	Pick<PartnerEvmAuthorization, "feeQuoteId" | "amount" | "signerAddress" | "signatureData">;

export interface PartnerSolanaAuthorization extends SolanaFeeAuthorization {
	intentId: string;
	feeQuoteId?: string;
	paymentKind: "DIRECT" | "SWAP";
	userAddress?: string;
	usdcMint?: string;
	tokenAddress?: string;
	amount?: string;
	amountRaw?: string;
	feeAmountRaw?: string;
	minReturnAmountRaw?: string;
	validUntil?: string;
	signerPublicKey?: string;
}

export interface PartnerSolanaV2Authorization extends Omit<
	PartnerSolanaAuthorization,
	"scheme" | "messageLayout"
> {
	scheme: "SOLANA_CARD_V2_ED25519";
	messageLayout: "CARD_V2";
	nextCardCounter: string;
}

export interface PartnerStellarAuthorization {
	scheme: "STELLAR_CARD_ED25519";
	paymentKind: "DIRECT" | "TOKEN" | "SWAP";
	intentId: string;
	feeQuoteId: string;
	userAddress: string;
	tokenAddress: string;
	contractId: string;
	usdcContractId: string;
	amount: string;
	amountRaw: string;
	feeAmount: string;
	feeAmountRaw: string;
	index: string;
	expiry: string;
	dailyCardBuyLimit: string;
	minCardAmount: string;
	maxCardAmount: string;
	signature: string;
	signerPublicKey: string;
	sdkMethod:
		| "createSilverCard"
		| "loadCarbonCard"
		| "swapAndCreateSilverCard"
		| "swapAndLoadCarbonCard"
		| "createSilverCardWithToken"
		| "loadCarbonCardWithToken";
	tokenPrice?: string;
	tokenPriceRaw?: string;
	swap?: {
		source_token: string;
		amount_in: string;
		min_usdc_out: string;
		distribution: Array<{
			protocol_id: number;
			path: string[];
			parts: number;
			bytes?: string[] | null;
		}>;
		deadline: number;
		expectedUsdcOutRaw: string;
	};
}

export interface PartnerOrderIntent {
	intentId: string;
	status: "PENDING" | "CONFIRMING" | "COMPLETED" | "EXPIRED" | "FAILED";
	expiresAt: string;
	orderId?: string;
	txHash?: string;
	cardProgram?: string;
	quote?: PartnerQuote;
	feeAuthorization?:
		| PartnerEvmAuthorization
		| PartnerEvmV2Authorization
		| PartnerSolanaV2Authorization
		| PartnerSolanaAuthorization
		| PartnerStellarAuthorization;
}

export interface PartnerPaymentEvidence {
	/** Required for Solana CARD_V2. Omit for CARD_INTENT_V1. */
	purchaseCounter?: number;
	txHash: string;
	signature?: string;
	blockHash?: string;
	paymentId?: string;
}

export interface PartnerOrderConfirmation {
	orderId: string;
	statusUrl: string;
}

export interface PartnerOrderStatus {
	orderId: string;
	isValidated: boolean;
	transactionStatus: string;
	txHash?: string;
	amount?: CardAmount;
	cardId?: string;
	programId?: string;
	operation?: "CREATE" | "RELOAD";
	createdAt: string;
	updatedAt: string;
}

interface CardCapabilities {
	canReload: boolean;
	isTerminal: boolean;
}

interface CardAvailability {
	isStale?: boolean;
	providerUnavailable?: boolean;
	balanceUpdatedAt?: string | null;
	statusUpdatedAt?: string | null;
}

export interface PartnerCarbonCard extends CardAvailability {
	id: string;
	programId: string;
	programName: string;
	currency: string;
	totalLoaded: number;
	region: string;
	state: string | null;
	capabilities: CardCapabilities;
	cardType?: "carbon";
	cardNumber?: string;
	last4?: string | null;
	balance?: string | null;
	balanceUSD?: number | null;
	cardStatus?: string | null;
	onbeStatus?: string | null;
	createdAt?: string;
	nickname?: string | null;
	depletedAt?: string | null;
	archivedAt?: string | null;
	pinned?: boolean;
	pinnedAt?: string | null;
}

export interface PartnerCardSummary extends CardAvailability {
	id: string;
	last4: string | null;
	expiryMonth: string;
	expiryYear: string;
	cardType: "silver" | "carbon";
	cardStatus: string | null;
	availableBalance: { amount: string; currencyCode: string };
	programId: string;
	programName: string;
	region: string;
	state: string | null;
	capabilities: CardCapabilities;
}

export type PartnerCards = Partial<PartnerCardSummary> & { cards: PartnerCarbonCard[] };

export type PartnerTransactionQuery = {
	page?: number;
	take?: number;
	startDate?: string;
	endDate?: string;
	term?: "allTime" | "currentMonth" | "lastSixMonths" | "lastYear";
};

export interface PartnerTransactions {
	items: Array<Record<string, unknown>>;
	page: number;
	take: number;
	itemCount: number;
}

export interface PartnerCheckout {
	orderId: string;
	status: "awaiting_payment" | "payment_received" | "card_funded";
	network: "TESTNET" | "MAINNET";
	tokenProgram: string;
	paymentExpiresAt: string;
	depositAddress?: string;
	receivedUsdcx?: string;
	quote?: { quoteId: string; expiresAt: string; cardAmount: string; currency: string };
	fulfillmentStatus?: string;
	fundingReviewRequired?: boolean;
	cardId?: string;
}

export interface PartnerCheckoutReconciliation {
	orderId: string;
	transactionId: string;
	network: "TESTNET" | "MAINNET";
	blockHeight: number;
	blockTime: string;
	deposits: Array<{
		transitionId: string;
		amountUsdcx: string;
		disposition: "outside_window" | "self_transfer";
	}>;
}
