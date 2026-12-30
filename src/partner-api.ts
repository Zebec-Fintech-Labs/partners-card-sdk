import { createHash, createHmac, randomUUID } from "node:crypto";
import { PartnerTransport, prefix, type PartnerTransportOptions } from "./partner-transport";

import type {
	PartnerCardSummary,
	PartnerCards,
	PartnerCheckout,
	PartnerCheckoutReconciliation,
	PartnerFundingProgram,
	PartnerOrderConfirmation,
	PartnerWalletProof,
	PartnerPaymentEvidence,
	PartnerOrderIntent,
	PartnerOrderOperation,
	PartnerOrderStatus,
	PartnerOtpDelivery,
	PartnerOtpSession,
	PartnerProfile,
	PartnerProfileInput,
	PartnerQuote,
	PartnerQuoteQuery,
	PartnerToken,
	PartnerTransactionQuery,
	PartnerTransactions,
} from "./partner-api-types";

export { PartnerApiError, type PartnerTransportOptions } from "./partner-transport";

export type * from "./partner-api-types";

export interface PartnerApiOptions extends PartnerTransportOptions {
	keyId: string;
	secret: string;
}

export interface PartnerSessionOptions extends PartnerTransportOptions {
	accessToken: string;
}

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

/** Fail closed when an older server returns a non-unified contract authorization. */
function checkIntent(intent: PartnerOrderIntent): PartnerOrderIntent {
	const auth = intent.feeAuthorization;
	if (
		auth &&
		auth.scheme !== "STELLAR_CARD_ED25519" &&
		((auth.scheme !== "EVM_CARD_INTENT_EIP712" && auth.scheme !== "SOLANA_CARD_INTENT_ED25519") ||
			auth.messageLayout !== "CARD_INTENT_V1" ||
			auth.intentId !== intent.intentId ||
			"nonce" in auth ||
			"nextCardCounter" in auth)
	)
		throw new Error("Expected a unified CARD_INTENT_V1 authorization");
	return intent;
}

/** Server-side Partner API client for operations signed with partner credentials. */
export class PartnerApi {
	readonly #transport: PartnerTransport;
	readonly #keyId: string;
	readonly #secret: string;

	constructor({ keyId, secret, ...options }: PartnerApiOptions) {
		if (!keyId?.trim() || !secret?.trim())
			throw new TypeError("Partner key ID and secret are required");
		this.#keyId = keyId;
		this.#secret = secret;
		this.#transport = new PartnerTransport(options);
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

	#signedPost<Response>(endpoint: string, payload?: object): Promise<Response> {
		const path = prefix + endpoint;
		const body = JSON.stringify(payload);
		const timestamp = String(Date.now());
		const bodyHash = createHash("sha256")
			.update(body ?? "", "utf8")
			.digest("hex");
		const message = [timestamp, "POST", path, bodyHash].join("\n");
		const signature = createHmac("sha256", this.#secret).update(message, "utf8").digest("hex");
		return this.#transport.request<Response>(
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
		return this.#request<PartnerOrderIntent>("POST", ordersPath(operation), proof).then(
			checkIntent,
		);
	}

	getIntent(operation: PartnerOrderOperation, intentId: string): Promise<PartnerOrderIntent> {
		return this.#request<PartnerOrderIntent>(
			"GET",
			`${ordersPath(operation)}/${urlSegment(intentId)}`,
		).then(checkIntent);
	}

	/** Submit known payment evidence for the original intent. Safe to resume with the same evidence. */
	confirmOrder(
		operation: PartnerOrderOperation,
		intentId: string,
		payment: PartnerPaymentEvidence,
	): Promise<PartnerOrderConfirmation> {
		if ("purchaseCounter" in payment)
			throw new TypeError("Partner orders do not accept a purchase counter");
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
			prefix + path,
			{
				Authorization: `Bearer ${this.#accessToken}`,
			},
			payload === undefined ? undefined : JSON.stringify(payload),
		);
	}
}
