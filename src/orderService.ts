import assert from "node:assert/strict";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { createInterface } from "node:readline/promises";

export interface OrderServiceConfig {
	/** Partner API origin, without a path or trailing slash. */
	baseUrl: string;
	keyId: string;
	secret: string;
	/** When set, `signIn` returns it without requesting an OTP. */
	accessToken?: string;
	otpCode?: string;
}

export interface OrderServiceRequestOptions {
	method?: string;
	token?: string;
	/** Serialized JSON body. */
	body?: string;
	headers?: Record<string, string>;
}

/** Error thrown for non-2xx Partner API responses. */
export interface PartnerApiError extends Error {
	status: number;
	/** Parsed response body, or undefined if it was empty or not JSON. */
	payload: unknown;
}

interface ErrorPayload {
	message?: string | string[];
}

interface OtpDelivery {
	maskedEmail: string;
}

interface OtpSession {
	accessToken: string;
}

function requiredEnv(name: string): string {
	const value = process.env[name];
	if (!value) throw new Error(`Missing ${name} in .env`);
	return value;
}

export class OrderService {
	private readonly config: OrderServiceConfig;

	constructor(config: OrderServiceConfig) {
		this.config = config;
	}

	/** Resolves to undefined when the response body is empty or not JSON. `T` is not validated. */
	async request<T = unknown>(
		path: string,
		{ method = "GET", token, body, headers = {} }: OrderServiceRequestOptions = {},
	): Promise<T | undefined> {
		const url = new URL(path, `${this.config.baseUrl}/`);
		assert.equal(url.origin, this.config.baseUrl, "Refusing to send credentials to another origin");
		const response = await fetch(url, {
			method,
			headers: {
				...(body !== undefined ? { "Content-Type": "application/json" } : {}),
				...(token ? { Authorization: `Bearer ${token}` } : {}),
				...headers,
			},
			body,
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
			const correlationId = response.headers.get("X-Correlation-Id") || "unavailable";
			const errorMessage = (payload as ErrorPayload | null | undefined)?.message;
			const message = Array.isArray(errorMessage) ? errorMessage.join("; ") : errorMessage;
			const error = Object.assign(
				new Error(
					`${method} ${url.pathname} returned HTTP ${response.status} (reference ${correlationId})${message ? `: ${message}` : ""}`,
				),
				{ status: response.status, payload },
			) satisfies PartnerApiError;
			throw error;
		}
		return payload as T | undefined;
	}

	signedPost<T = unknown>(path: string, payload: unknown): Promise<T | undefined> {
		const body = JSON.stringify(payload);
		const timestamp = String(Date.now());
		const bodyHash = createHash("sha256").update(body, "utf8").digest("hex");
		const message = [timestamp, "POST", path, bodyHash].join("\n");
		const signature = createHmac("sha256", this.config.secret)
			.update(message, "utf8")
			.digest("hex");
		return this.request<T>(path, {
			method: "POST",
			body,
			headers: {
				"X-Partner-Key": this.config.keyId,
				"X-Timestamp": timestamp,
				"X-Nonce": randomUUID(),
				"X-Signature": signature,
			},
		});
	}

	async signIn(): Promise<string> {
		if (this.config.accessToken) return this.config.accessToken;
		const email = requiredEnv("PARTNER_USER_EMAIL");
		let code = this.config.otpCode;
		if (!code) {
			const delivery = await this.signedPost<OtpDelivery>("/partner/v1/auth/otp/send", { email });
			if (!process.stdin.isTTY) {
				throw new Error(
					"A sandbox OTP was sent. Set PARTNER_OTP_CODE in .env and rerun this test, or provide PARTNER_ACCESS_TOKEN.",
				);
			}
			const terminal = createInterface({ input: process.stdin, output: process.stdout });
			try {
				code = (await terminal.question(`Code sent to ${delivery!.maskedEmail}: `)).trim();
			} finally {
				terminal.close();
			}
		}
		const session = await this.signedPost<OtpSession>("/partner/v1/auth/otp/verify", {
			email,
			code,
		});
		assert.ok(session?.accessToken, "OTP verification did not return an access token");
		return session.accessToken;
	}
}
