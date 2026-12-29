export class UnsupportedChainError extends Error {
	name: string = "UnsupportedChainError";

	constructor(chainId: number) {
		super("Unsupported chainId: " + chainId);
	}
}

export class InvalidEmailError extends Error {
	name: string = "InvalidEmailError";

	constructor(email: string) {
		super("Invalid email: " + email);
	}
}

export class NotEnoughBalanceError extends Error {
	name: string = "NotEnoughBalanceError";

	constructor(currentBalance: string, requiredBalance: string) {
		super(
			"Not enough balance. Current amount: " +
				currentBalance +
				" Required amount: " +
				requiredBalance,
		);
	}
}

export class CardPurchaseAmountOutOfRangeError extends Error {
	name: string = "BuyAmountOutOfRangeError";

	constructor(minRange: string, maxRange: string) {
		super("Amount must be with range: " + minRange + " - " + maxRange);
	}
}

export class DailyCardPurchaseLimitExceedError extends Error {
	name: string = "DailyCardPurchaseLimitExceedError";

	constructor(dailyLimit: string, purchaseOfADay: string) {
		super(
			"Requested card purchase amount exceeds daily purchase limit. Daily limit: " +
				dailyLimit +
				" Today's purchase amount: " +
				purchaseOfADay,
		);
	}
}

export class ValidationError extends Error {
	name: string = "ValidationError";

	constructor(message: string) {
		super(message);
	}
}

/** Raised when a DEX-routed token quote cannot be used for execution. */
export class SwapQuoteUnavailableError extends Error {
	constructor(message = "No swap quote available. Please fetch a fresh quote and try again.") {
		super(message);
		this.name = "SwapQuoteUnavailableError";
	}
}

/** Raised for non-2xx Partner API responses. */
export class PartnerApiError extends Error {
	name: string = "PartnerApiError";

	constructor(
		message: string,
		readonly status: number,
		/** Parsed response body, or undefined if it was empty or not JSON. */
		readonly payload: unknown,
		readonly correlationId?: string,
	) {
		super(message);
	}
}

/** The cardholder profile must be completed before a card can be issued. */
export class ProfileIncompleteError extends Error {
	name: string = "ProfileIncompleteError";

	constructor(
		readonly missingFields: string[],
		/** When true, the issuer locked the profile and partner edits are rejected. */
		readonly isLocked: boolean,
	) {
		super(
			`Cardholder profile is incomplete${missingFields.length ? ` (missing: ${missingFields.join(", ")})` : ""}`,
		);
	}
}

/** An earlier order for the same target is still open, so a new one was not started. */
export class UnfinishedOrderError extends Error {
	name: string = "UnfinishedOrderError";

	constructor(
		message: string,
		/** Saved attempt to pass to `resume` or `discard`, when this client knows it. */
		readonly attemptId?: string,
		readonly intentId?: string,
	) {
		super(message);
	}
}

/** The payment was submitted but the order is not confirmed yet. Resume it; do not pay again. */
export class PaymentPendingConfirmationError extends Error {
	name: string = "PaymentPendingConfirmationError";

	constructor(
		readonly attemptId: string,
		readonly intentId: string,
		readonly txHash: string,
		cause: unknown,
	) {
		super(
			`Payment ${txHash} was submitted but intent ${intentId} is not confirmed yet. Do not pay again; resume the order: ${cause instanceof Error ? cause.message : String(cause)}`,
			{ cause },
		);
	}
}

/** The wallet may have sent a payment, but no transaction hash was obtained. */
export class PaymentOutcomeUnknownError extends Error {
	name: string = "PaymentOutcomeUnknownError";

	constructor(
		readonly attemptId: string,
		readonly intentId: string,
		cause?: unknown,
	) {
		super(
			`A payment for intent ${intentId} may have been sent. Check the wallet history, then resume with its transaction hash, or discard the attempt if nothing was sent`,
			{ cause },
		);
	}
}

/** The payment transaction failed or never landed, so no tokens were spent by it. */
export class PaymentFailedError extends Error {
	name: string = "PaymentFailedError";

	constructor(
		readonly attemptId: string,
		readonly intentId: string,
		readonly txHash: string,
	) {
		super(`Payment transaction ${txHash} for intent ${intentId} failed`);
	}
}

/** A paid order ended without a successful issuance or reload. */
export class CardOrderFailedError extends Error {
	name: string = "CardOrderFailedError";

	constructor(
		readonly orderId: string,
		readonly status: string,
	) {
		super(`Card order ${orderId} is ${status}`);
	}
}
