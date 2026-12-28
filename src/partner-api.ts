import { createHash, createHmac, randomUUID } from "node:crypto";

import type {
	PartnerCardSummary,
	PartnerCards,
	PartnerCheckout,
	PartnerCheckoutReconciliation,
	PartnerEvmAuthorization,
	PartnerFundingProgram,
	PartnerOrderConfirmation,
	PartnerOrderIntent,
	PartnerOrderOperation,
	PartnerOrderStatus,
	PartnerOtpDelivery,
	PartnerOtpSession,
	PartnerPaymentEvidence,
	PartnerPaymentInstructions,
	PartnerProfile,
	PartnerProfileInput,
	PartnerQuote,
	PartnerQuoteQuery,
	PartnerSolanaAuthorization,
	PartnerToken,
	PartnerTransactionQuery,
	PartnerTransactions,
	PartnerWalletProof,
} from "./partner-api-types";

export type * from "./partner-api-types";

export interface PartnerTransportOptions {
	/** Assigned HTTPS Partner API origin, with no path, query or fragment. */
	origin: string;
	/** Per-request timeout in milliseconds. Defaults to 30 seconds. */
	timeoutMs?: number;
	fetch?: typeof fetch;
}

export interface PartnerApiOptions extends PartnerTransportOptions {
	keyId: string;
	secret: string;
}

export interface PartnerSessionOptions extends PartnerTransportOptions {
	accessToken: string;
}

export class PartnerApiError extends Error {
	readonly #payload: unknown;

	constructor(
		readonly status: number,
		readonly correlationId: string | null,
		readonly retryAfter: string | null,
		payload: unknown,
	) {
		super(`Partner API returned HTTP ${status}`);
		this.name = "PartnerApiError";
		this.#payload = payload;
	}

	/** JSON error details for handling validation and conflicts. May contain customer data. */
	get payload(): unknown {
		return this.#payload;
	}
}

const prefix = "/partner/v1";

function urlSegment(id: string): string {
	if (!id || id === "." || id === "..") throw new TypeError("Expected a resource ID");
	return encodeURIComponent(id);
}

function ordersPath(operation: PartnerOrderOperation): string {
	if (operation !== "create" && operation !== "reload")
		throw new TypeError("Invalid order operation");
	return `/orders/${operation}`;
}

function checkoutPath(operation: PartnerOrderOperation): string {
	if (operation !== "create" && operation !== "reload")
		throw new TypeError("Invalid checkout operation");
	return operation === "create" ? "/card-checkout" : "/card-checkout/reload";
}

function withQuery(path: string, query: Record<string, string | number | undefined>): string {
	const params = new URLSearchParams();
	for (const [key, value] of Object.entries(query)) {
		if (value !== undefined) params.set(key, String(value));
	}
	return params.size ? `${path}?${params}` : path;
}

class PartnerTransport {
	readonly origin: string;
	readonly timeoutMs: number;
	readonly fetch: typeof fetch;

	constructor({
		origin,
		timeoutMs = 30_000,
		fetch: fetchImpl = globalThis.fetch,
	}: PartnerTransportOptions) {
		const url = new URL(origin);
		if (url.protocol !== "https:" || url.username || url.password || url.href !== `${url.origin}/`)
			throw new TypeError("Expected the assigned HTTPS Partner API origin");
		if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647)
			throw new RangeError("Invalid Partner API timeout");
		this.origin = url.origin;
		this.timeoutMs = timeoutMs;
		this.fetch = fetchImpl;
	}

	async request<Response>(
		method: "GET" | "POST" | "PATCH",
		path: string,
		headers: Record<string, string>,
		body?: string,
	): Promise<Response> {
		const response = await this.fetch(`${this.origin}${prefix}${path}`, {
			method,
			headers: {
				Accept: "application/json",
				...headers,
				...(body !== undefined && { "Content-Type": "application/json" }),
			},
			body,
			redirect: "error",
			cache: "no-store",
			signal: AbortSignal.timeout(this.timeoutMs),
		});
		if (!response.ok) {
			const payload: unknown = await response.json().catch(() => undefined);
			throw new PartnerApiError(
				response.status,
				response.headers.get("x-correlation-id"),
				response.headers.get("retry-after"),
				payload,
			);
		}
		return (await response.json()) as Response;
	}
}

/** Server-side Partner API client for operations signed with partner credentials. */
export class PartnerApi {
	readonly #transport: PartnerTransport;
	readonly #keyId: string;
	readonly #secret: string;

	constructor({ keyId, secret, ...options }: PartnerApiOptions) {
		if (!keyId?.trim() || !secret?.trim())
			throw new TypeError("Partner key ID and secret are required");
		this.#transport = new PartnerTransport(options);
		this.#keyId = keyId;
		this.#secret = secret;
	}

	getRegistrationStatus(email: string): Promise<{ registered: boolean }> {
		return this.#signedPost("/auth/registration/status", { email });
	}

	sendOtp(input: { email: string; redirectUrl?: string }): Promise<PartnerOtpDelivery> {
		return this.#signedPost("/auth/otp/send", input);
	}

	verifyOtp(input: { email: string; code: string }): Promise<PartnerOtpSession> {
		return this.#signedPost("/auth/otp/verify", input);
	}

	withSession(accessToken: string): PartnerSession {
		return new PartnerSession({
			origin: this.#transport.origin,
			timeoutMs: this.#transport.timeoutMs,
			fetch: this.#transport.fetch,
			accessToken,
		});
	}

	quoteCheckout(operation: PartnerOrderOperation, orderId: string): Promise<PartnerCheckout> {
		return this.#signedPost(`${checkoutPath(operation)}/${urlSegment(orderId)}/quote`);
	}

	approveCheckout(
		operation: PartnerOrderOperation,
		orderId: string,
		quoteId: string,
	): Promise<PartnerCheckout> {
		return this.#signedPost(`${checkoutPath(operation)}/${urlSegment(orderId)}/approve`, {
			quoteId,
		});
	}

	reconcileCheckout(
		operation: PartnerOrderOperation,
		orderId: string,
		transactionId: string,
	): Promise<PartnerCheckoutReconciliation> {
		return this.#signedPost(`${checkoutPath(operation)}/${urlSegment(orderId)}/reconcile`, {
			transactionId,
		});
	}

	#signedPost<Response>(path: string, payload?: object): Promise<Response> {
		const body = payload === undefined ? undefined : JSON.stringify(payload);
		const timestamp = String(Date.now());
		const bodyHash = createHash("sha256")
			.update(body ?? "", "utf8")
			.digest("hex");
		const message = [timestamp, "POST", prefix + path, bodyHash].join("\n");
		const signature = createHmac("sha256", this.#secret).update(message, "utf8").digest("hex");
		return this.#transport.request(
			"POST",
			path,
			{
				"X-Partner-Key": this.#keyId,
				"X-Timestamp": timestamp,
				"X-Nonce": randomUUID(),
				"X-Signature": signature,
			},
			body,
		);
	}
}

/** Server-side Partner API client bound to one delegated cardholder token. */
export class PartnerSession {
	readonly #transport: PartnerTransport;
	readonly #accessToken: string;

	constructor({ accessToken, ...options }: PartnerSessionOptions) {
		if (!accessToken?.trim()) throw new TypeError("A delegated access token is required");
		this.#transport = new PartnerTransport(options);
		this.#accessToken = accessToken;
	}

	/** Returns a replacement token. Store it and construct a new session for subsequent calls. */
	refreshToken(): Promise<PartnerToken> {
		return this.#request("POST", "/auth/token/refresh");
	}

	getProfile(): Promise<PartnerProfile> {
		return this.#request("GET", "/profile");
	}

	updateProfile(profile: PartnerProfileInput): Promise<PartnerProfile> {
		return this.#request("PATCH", "/profile", profile);
	}

	listCards(): Promise<PartnerCards> {
		return this.#request("GET", "/cards");
	}

	getCard(cardId: string): Promise<PartnerCardSummary> {
		return this.#request("GET", `/cards/${urlSegment(cardId)}`);
	}

	listCardTransactions(
		cardId: string,
		query: PartnerTransactionQuery = {},
	): Promise<PartnerTransactions> {
		return this.#request("GET", withQuery(`/cards/${urlSegment(cardId)}/transactions`, query));
	}

	/** History for the default Carbon card, using the legacy alias. */
	listDefaultCardTransactions(query: PartnerTransactionQuery = {}): Promise<PartnerTransactions> {
		return this.#request("GET", withQuery("/cards/transactions", query));
	}

	listPrograms(
		operation: PartnerOrderOperation,
		sourceChain: string,
	): Promise<{ programs: PartnerFundingProgram[] }> {
		return this.#request("GET", withQuery(`${ordersPath(operation)}/programs`, { sourceChain }));
	}

	quoteOrder<Operation extends PartnerOrderOperation>(
		operation: Operation,
		query: PartnerQuoteQuery<NoInfer<Operation>>,
	): Promise<PartnerQuote> {
		return this.#request("GET", withQuery(`${ordersPath(operation)}/quote`, query));
	}

	reserveOrder(
		operation: PartnerOrderOperation,
		proof: PartnerWalletProof,
	): Promise<PartnerOrderIntent> {
		return this.#request("POST", ordersPath(operation), proof);
	}

	getIntent(operation: PartnerOrderOperation, intentId: string): Promise<PartnerOrderIntent> {
		return this.#request("GET", `${ordersPath(operation)}/${urlSegment(intentId)}`);
	}

	/** Submit known payment evidence for the original intent. Safe to resume with the same evidence. */
	confirmOrder(
		operation: PartnerOrderOperation,
		intentId: string,
		payment: PartnerPaymentEvidence,
	): Promise<PartnerOrderConfirmation> {
		return this.#request(
			"POST",
			`${ordersPath(operation)}/${urlSegment(intentId)}/confirm`,
			payment,
		);
	}

	getOrderStatus(orderId: string): Promise<PartnerOrderStatus> {
		return this.#request("GET", `/order-status/${urlSegment(orderId)}`);
	}

	createCheckout(input: { requestId: string; programId: string }): Promise<PartnerCheckout> {
		return this.#request("POST", checkoutPath("create"), input);
	}

	reloadCheckout(input: { requestId: string; cardId: string }): Promise<PartnerCheckout> {
		return this.#request("POST", checkoutPath("reload"), input);
	}

	getCheckout(operation: PartnerOrderOperation, orderId: string): Promise<PartnerCheckout> {
		return this.#request("GET", `${checkoutPath(operation)}/${urlSegment(orderId)}`);
	}

	#request<Response>(
		method: "GET" | "POST" | "PATCH",
		path: string,
		payload?: object,
	): Promise<Response> {
		return this.#transport.request(
			method,
			path,
			{
				Authorization: `Bearer ${this.#accessToken}`,
			},
			payload === undefined ? undefined : JSON.stringify(payload),
		);
	}
}

/** Narrow an API intent for the EVM purchase service. The wallet still validates the authorization. */
export function isEvmOrderIntent(
	intent: PartnerOrderIntent,
): intent is PartnerOrderIntent & { status: "PENDING"; feeAuthorization: PartnerEvmAuthorization } {
	return intent.status === "PENDING" && intent.feeAuthorization?.scheme === "EVM_CARD_V2_EIP712";
}

/** Narrow an API intent for the Solana purchase service, which requires payment instructions. */
export function isSolanaOrderIntent(intent: PartnerOrderIntent): intent is PartnerOrderIntent & {
	status: "PENDING";
	feeAuthorization: PartnerSolanaAuthorization;
	quote: PartnerQuote & { payment: PartnerPaymentInstructions };
} {
	return (
		intent.status === "PENDING" &&
		intent.feeAuthorization?.scheme === "SOLANA_CARD_V2_ED25519" &&
		intent.quote?.payment?.chain === "SOLANA"
	);
}
