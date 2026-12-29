import { createHash, createHmac, randomUUID } from "crypto";

import { ValidationError } from "./errors.js";
import { parsePartnerOrigin, partnerRequest } from "./partner-http.js";

export interface PartnerAuthConfig {
	/** Assigned Partner API origin, without a path. */
	baseUrl: string;
	keyId: string;
	secret: string;
}

/**
 * Signs a cardholder in with an emailed one-time code.
 * Server-side only: it holds the partner secret, which must never reach a browser.
 */
export class PartnerAuth {
	private readonly origin: string;

	constructor(private readonly config: PartnerAuthConfig) {
		this.origin = parsePartnerOrigin(config.baseUrl);
	}

	async sendOtp(email: string): Promise<{ maskedEmail?: string }> {
		const delivery = await this.signedPost("/partner/v1/auth/otp/send", { email });
		return (delivery ?? {}) as { maskedEmail?: string };
	}

	/** Returns the cardholder's delegated session, whose token `PartnerApiClient` uses. */
	async verifyOtp(email: string, code: string): Promise<{ accessToken: string }> {
		const session = (await this.signedPost("/partner/v1/auth/otp/verify", { email, code })) as
			| { accessToken?: string }
			| undefined;
		if (!session?.accessToken)
			throw new ValidationError("OTP verification did not return an access token");
		return session as { accessToken: string };
	}

	private signedPost(path: string, payload: unknown): Promise<unknown> {
		const body = JSON.stringify(payload);
		const timestamp = String(Date.now());
		const bodyHash = createHash("sha256").update(body, "utf8").digest("hex");
		const message = [timestamp, "POST", path, bodyHash].join("\n");
		const signature = createHmac("sha256", this.config.secret)
			.update(message, "utf8")
			.digest("hex");
		return partnerRequest(this.origin, path, {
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
}
