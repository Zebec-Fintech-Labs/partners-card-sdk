import { PartnerApiError, ValidationError } from "./errors.js";

export interface PartnerRequestOptions {
	method?: string;
	token?: string;
	/** Serialized JSON body. */
	body?: string;
	headers?: Record<string, string>;
}

const REQUEST_TIMEOUT_MS = 30_000;

/** Validates an assigned API origin. Plain HTTP is accepted for localhost only. */
export function parsePartnerOrigin(baseUrl: string): string {
	const url = new URL(baseUrl);
	const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
	if (url.protocol !== "https:" && !(local && url.protocol === "http:"))
		throw new ValidationError("Partner API must use HTTPS");
	if (url.username || url.password || url.pathname !== "/" || url.search || url.hash)
		throw new ValidationError("baseUrl must be the assigned API origin without a path");
	return url.origin;
}

/** Resolves to undefined when the response body is empty or not JSON. */
export async function partnerRequest(
	origin: string,
	path: string,
	{ method = "GET", token, body, headers = {} }: PartnerRequestOptions = {},
): Promise<unknown> {
	const url = new URL(path, `${origin}/`);
	if (url.origin !== origin)
		throw new ValidationError("Refusing to send credentials to another origin");
	const response = await fetch(url, {
		method,
		headers: {
			...(body !== undefined ? { "Content-Type": "application/json" } : {}),
			...(token ? { Authorization: `Bearer ${token}` } : {}),
			...headers,
		},
		body,
		redirect: "error",
		cache: "no-store",
		signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
	});
	const text = await response.text();
	let payload: unknown;
	if (text) {
		try {
			payload = JSON.parse(text);
		} catch {
			payload = undefined;
		}
	}
	if (!response.ok) {
		const correlationId = response.headers.get("X-Correlation-Id") || undefined;
		const detail = (payload as { message?: string | string[] } | null | undefined)?.message;
		const message = Array.isArray(detail) ? detail.join("; ") : detail;
		throw new PartnerApiError(
			`${method} ${url.pathname} returned HTTP ${response.status} (reference ${correlationId ?? "unavailable"})${message ? `: ${message}` : ""}`,
			response.status,
			payload,
			correlationId,
		);
	}
	return payload;
}

/** Whether repeating the same idempotent request may succeed. */
export function isTransientError(error: unknown): boolean {
	if (error instanceof ValidationError) return false;
	if (!(error instanceof PartnerApiError)) return true;
	return error.status === 408 || error.status === 429 || error.status >= 500;
}
