import assert from "node:assert/strict";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { createInterface } from "node:readline/promises";

import { PartnerTransport, type PartnerTransportOptions } from "./partner-transport";
export type { PartnerApiError } from "./partner-transport";

export interface OrderServiceConfig extends Omit<PartnerTransportOptions, "origin"> {
	/** Partner API origin, without a path or trailing slash. */
	baseUrl: string;
	keyId: string;
	secret: string;
	/** When set, `signIn` returns it without requesting an OTP. */
	accessToken?: string;
	otpCode?: string;
	email?: string;
}

export interface OrderServiceRequestOptions {
	method?: string;
	token?: string;
	/** Serialized JSON body. */
	body?: string;
	headers?: Record<string, string>;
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
	readonly #config: OrderServiceConfig;
	readonly transport: PartnerTransport;

	constructor(config: OrderServiceConfig) {
		if (!config.keyId?.trim() || !config.secret?.trim())
			throw new TypeError("Partner key ID and secret are required");
		this.#config = { ...config };
		this.transport = new PartnerTransport({ ...config, origin: config.baseUrl });
	}

	/** Resolves to undefined when the response body is empty or not JSON. `T` is not validated. */
	async request<T = unknown>(
		path: string,
		{ method = "GET", token, body, headers = {} }: OrderServiceRequestOptions = {},
	): Promise<T | undefined> {
		return this.transport.request(
			method,
			path,
			{
				...(token && { Authorization: `Bearer ${token}` }),
				...headers,
			},
			body,
			true,
		);
	}

	signedPost<T>(path: string, payload: unknown, allowEmpty: false): Promise<T>;
	signedPost<T = unknown>(path: string, payload: unknown): Promise<T | undefined>;
	signedPost<T = unknown>(
		path: string,
		payload: unknown,
		allowEmpty = true,
	): Promise<T | undefined> {
		const body = JSON.stringify(payload);
		const timestamp = String(Date.now());
		const bodyHash = createHash("sha256")
			.update(body ?? "", "utf8")
			.digest("hex");
		const message = [timestamp, "POST", path, bodyHash].join("\n");
		const signature = createHmac("sha256", this.#config.secret)
			.update(message, "utf8")
			.digest("hex");
		return this.transport.request(
			"POST",
			path,
			{
				"X-Partner-Key": this.#config.keyId,
				"X-Timestamp": timestamp,
				"X-Nonce": randomUUID(),
				"X-Signature": signature,
			},
			body,
			allowEmpty,
		);
	}

	async signIn(): Promise<string> {
		if (this.#config.accessToken) return this.#config.accessToken;
		const email = this.#config.email ?? requiredEnv("PARTNER_USER_EMAIL");
		let code = this.#config.otpCode;
		if (!code) {
			const delivery = await this.signedPost<OtpDelivery>(
				"/partner/v1/auth/otp/send",
				{ email },
				false,
			);
			if (!process.stdin.isTTY) {
				throw new Error(
					"A sandbox OTP was sent. Set PARTNER_OTP_CODE in .env and rerun this test, or provide PARTNER_ACCESS_TOKEN.",
				);
			}
			const terminal = createInterface({ input: process.stdin, output: process.stdout });
			try {
				code = (await terminal.question(`Code sent to ${delivery.maskedEmail}: `)).trim();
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
