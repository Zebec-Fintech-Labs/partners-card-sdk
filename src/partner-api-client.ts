import { ValidationError } from "./errors.js";
import { parsePartnerOrigin, partnerRequest } from "./partner-http.js";
import { EvmFeeAuthorization } from "./services.js";
import { SolanaFeeAuthorization } from "./solana-services.js";

export type OrderOperation = "create" | "reload";

export interface PartnerProfile {
	email: string;
	isComplete?: boolean;
	isLocked?: boolean;
	missingFields?: string[];
	[key: string]: unknown;
}

export interface PartnerCard {
	id: string;
	programId: string;
	currency: string;
	capabilities?: { canReload?: boolean };
	[key: string]: unknown;
}

export interface PartnerSourceToken {
	/** Partner API chain name, for example `SOLANA`. */
	chain: string;
	/** EVM contract address or Solana mint. */
	sourceTokenMint: string;
	symbol?: string;
	network?: string;
	decimals?: number;
	[key: string]: unknown;
}

export interface PartnerProgram {
	programId: string;
	displayName?: string;
	currencies: string[];
	acceptedTokens: PartnerSourceToken[];
	[key: string]: unknown;
}

export interface PartnerQuoteRequest {
	programId: string;
	sourceChain: string;
	sourceTokenMint: string;
	sourceAmount: string;
	buyerAddress: string;
	/** Card to reload. Required for the reload operation. */
	cardId?: string;
}

export interface PartnerOrderQuote {
	quoteId: string;
	programId: string;
	cardId?: string;
	/** Card credit. */
	amount: { amount?: string | number; currencyCode: string };
	/** Exact wallet debit in base units of the source token. */
	tokenAmountAtomic: string;
	payment: {
		method: string;
		chain: string;
		network: string;
		tokenAddress?: string;
		tokenDecimals?: number;
	};
	/** Message the paying wallet signs to accept the quote. */
	signingMessage: string;
	expiresAt?: string;
}

export interface PartnerIntent {
	intentId: string;
	status: string;
	expiresAt?: string;
	cardProgram?: string;
	quote?: PartnerOrderQuote;
	feeAuthorization?: EvmFeeAuthorization | SolanaFeeAuthorization;
	/** Present once a payment is linked to the intent. */
	txHash?: string;
	orderId?: string;
}

export interface PaymentConfirmation {
	txHash: string;
	/** Only used by legacy Solana instructions. */
	purchaseCounter?: number;
}

export interface PartnerApiClientConfig {
	/** Assigned Partner API origin, without a path. */
	baseUrl: string;
	/** Cardholder access token, or a function returning a current one. */
	accessToken: string | (() => string | Promise<string>);
}

type Wrapped<T> = T & { intent?: T; data?: T & { intent?: T } };

/** Reads the intent ID from an intent, or from a 409 naming the intent already open. */
export function intentIdFrom(payload: unknown): string | undefined {
	const body = payload as
		| (Wrapped<{ intentId?: string }> & { existingIntentId?: string })
		| null
		| undefined;
	return (
		body?.intentId ||
		body?.existingIntentId ||
		body?.intent?.intentId ||
		body?.data?.intentId ||
		body?.data?.intent?.intentId
	);
}

function unwrapIntent(payload: unknown): PartnerIntent {
	const body = payload as Wrapped<PartnerIntent> | null | undefined;
	const intent = body?.intent || body?.data?.intent || body?.data || body;
	if (!intent?.intentId || !intent.status)
		throw new Error("Partner API did not return an order intent");
	return intent;
}

/** Partner API calls made on behalf of one signed-in cardholder. Holds no partner secret. */
export class PartnerApiClient {
	readonly origin: string;

	constructor(private readonly config: PartnerApiClientConfig) {
		this.origin = parsePartnerOrigin(config.baseUrl);
	}

	async getProfile(): Promise<PartnerProfile> {
		return this.expectObject(await this.request("/partner/v1/profile"), "profile");
	}

	async updateProfile(fields: Record<string, unknown>): Promise<PartnerProfile> {
		return this.expectObject(
			await this.request("/partner/v1/profile", "PATCH", fields),
			"updated profile",
		);
	}

	async getCards(): Promise<PartnerCard[]> {
		const body = (await this.request("/partner/v1/cards")) as { cards?: PartnerCard[] } | undefined;
		return body?.cards ?? [];
	}

	/** Programs available to this cardholder, with the tokens each accepts on the chain. */
	async getPrograms(operation: OrderOperation, sourceChain: string): Promise<PartnerProgram[]> {
		const query = new URLSearchParams({ sourceChain });
		const body = (await this.request(`${this.root(operation)}/programs?${query}`)) as
			| { programs?: PartnerProgram[] }
			| undefined;
		return body?.programs ?? [];
	}

	async getQuote(
		operation: OrderOperation,
		request: PartnerQuoteRequest,
	): Promise<PartnerOrderQuote> {
		const { cardId, ...required } = request;
		const query = new URLSearchParams({ ...required, ...(cardId ? { cardId } : {}) });
		return this.expectObject(await this.request(`${this.root(operation)}/quote?${query}`), "quote");
	}

	/** Reserves a quote. Repeating the same quote and signature recovers the same intent. */
	async createIntent(
		operation: OrderOperation,
		accepted: { quoteId: string; signature: string },
	): Promise<PartnerIntent> {
		return unwrapIntent(await this.request(this.root(operation), "POST", accepted));
	}

	async getIntent(operation: OrderOperation, intentId: string): Promise<PartnerIntent> {
		return unwrapIntent(
			await this.request(`${this.root(operation)}/${encodeURIComponent(intentId)}`),
		);
	}

	/** Links a payment to its intent. Safe to repeat with the same transaction. */
	async confirmIntent(
		operation: OrderOperation,
		intentId: string,
		payment: PaymentConfirmation,
	): Promise<{ orderId: string; statusUrl: string }> {
		const body = (await this.request(
			`${this.root(operation)}/${encodeURIComponent(intentId)}/confirm`,
			"POST",
			payment,
		)) as { orderId?: string; statusUrl?: string } | undefined;
		if (!body?.orderId || !body.statusUrl)
			throw new Error("Confirmation did not return an order ID and status URL");
		return { orderId: body.orderId, statusUrl: body.statusUrl };
	}

	/** Reads the transaction status of a confirmed order, for example `PENDING` or `SUCCESS`. */
	async getOrderStatus(statusUrl: string): Promise<string> {
		type Status = { transactionStatus?: string };
		const body = (await this.request(statusUrl)) as
			| (Status & { order?: Status; data?: Status })
			| undefined;
		const status =
			body?.transactionStatus || body?.order?.transactionStatus || body?.data?.transactionStatus;
		if (!status) throw new ValidationError("Order status response has no transactionStatus");
		return status;
	}

	private root(operation: OrderOperation) {
		return `/partner/v1/orders/${operation}`;
	}

	private async request(path: string, method = "GET", payload?: unknown): Promise<unknown> {
		const { accessToken } = this.config;
		return partnerRequest(this.origin, path, {
			method,
			token: typeof accessToken === "function" ? await accessToken() : accessToken,
			body: payload === undefined ? undefined : JSON.stringify(payload),
		});
	}

	private expectObject<T>(payload: unknown, name: string): T {
		if (!payload || typeof payload !== "object")
			throw new Error(`Partner API did not return a ${name}`);
		return payload as T;
	}
}
