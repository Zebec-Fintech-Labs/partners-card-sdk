export interface PartnerTransportOptions {
	/** Assigned HTTPS Partner API origin, with no path, query or fragment. */
	origin: string;
	/** Per-request timeout in milliseconds. Defaults to 30 seconds. */
	timeoutMs?: number;
	fetch?: typeof fetch;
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

export const prefix = "/partner/v1";

export class PartnerTransport {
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
		method: string,
		path: string,
		headers: Record<string, string>,
		body?: string,
		allowEmpty = false,
	): Promise<Response> {
		const url = new URL(path, this.origin);
		if (url.origin !== this.origin)
			throw new TypeError("Expected the configured Partner API origin");
		const response = await this.fetch(url.href, {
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
		if (allowEmpty) {
			const text = await response.text();
			try {
				return JSON.parse(text);
			} catch {
				return undefined as Response;
			}
		}
		return (await response.json()) as Response;
	}
}
