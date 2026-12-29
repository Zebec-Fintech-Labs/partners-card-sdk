import { ethers } from "ethers";

import {
	CardOrderFailedError,
	PartnerApiError,
	PaymentFailedError,
	PaymentOutcomeUnknownError,
	PaymentPendingConfirmationError,
	ProfileIncompleteError,
	UnfinishedOrderError,
	ValidationError,
} from "./errors.js";
import { MemoryOrderStore, OrderAttempt, OrderStore } from "./order-store.js";
import {
	intentIdFrom,
	OrderOperation,
	PartnerApiClient,
	PartnerIntent,
	PartnerOrderQuote,
	PartnerProgram,
	PartnerQuoteRequest,
} from "./partner-api-client.js";
import { isTransientError } from "./partner-http.js";
import { CardPayer, PayerAccount, PaymentRecorder, SubmittedPayment } from "./payers.js";
import { contractTypeForProgram } from "./programs.js";

export interface ZebecCardClientOptions {
	api: PartnerApiClient;
	payer: CardPayer;
	/** Defaults to `MemoryOrderStore`, which does not survive a restart. */
	store?: OrderStore;
}

export interface PaymentRequest {
	/** Token to pay with: an EVM contract address or Solana mint accepted by the program. */
	sourceToken: string;
	/** Exact amount to spend, as a decimal string in token units. */
	sourceAmount: string;
	/** Called with each quote before the wallet signs it. Throw to cancel. */
	onQuote?(quote: PartnerOrderQuote): void | Promise<void>;
}

export interface CreateCardRequest extends PaymentRequest {
	programId: string;
}

export interface ReloadCardRequest extends PaymentRequest {
	cardId: string;
}

/** A paid order accepted by the Partner API. The card may not be issued yet. */
export interface CardOrder {
	operation: OrderOperation;
	programId: string;
	cardId?: string;
	intentId: string;
	txHash: string;
	orderId: string;
	statusUrl: string;
}

export type ResumeResult =
	| { attemptId: string; status: "confirmed"; order: CardOrder }
	/** Nothing was paid. Repeat the original request to continue it. */
	| { attemptId: string; status: "unpaid" }
	/** Nothing was paid and the reservation is gone. */
	| { attemptId: string; status: "expired" }
	| { attemptId: string; status: "error"; error: unknown };

interface Target {
	account: PayerAccount;
	operation: OrderOperation;
	request: PartnerQuoteRequest;
	/** Source token decimals, when program discovery reports them. */
	tokenDecimals?: number;
	onQuote?: PaymentRequest["onQuote"];
}

const CONFIRM_RETRY_DELAYS_MS = [750, 1500];
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const isPast = (time?: string) => time !== undefined && Date.parse(time) <= Date.now();

function isExpiredQuoteError(error: unknown) {
	return (
		error instanceof PartnerApiError &&
		(error.status === 410 || (error.status === 400 && /quote.*expired/i.test(error.message)))
	);
}

/** Creates and reloads Silver and Carbon cards: quote, sign, reserve, pay and confirm. */
export class ZebecCardClient {
	private readonly api: PartnerApiClient;
	private readonly payer: CardPayer;
	private readonly store: OrderStore;
	private readonly active = new Set<string>();

	constructor({ api, payer, store = new MemoryOrderStore() }: ZebecCardClientOptions) {
		this.api = api;
		this.payer = payer;
		this.store = store;
	}

	/** Silver and Carbon programs payable from the connected wallet's chain. */
	async getPrograms(operation: OrderOperation = "create"): Promise<PartnerProgram[]> {
		const { sourceChain } = await this.payer.getAccount();
		return (await this.api.getPrograms(operation, sourceChain)).filter(({ programId }) => {
			try {
				contractTypeForProgram(programId);
				return true;
			} catch {
				return false;
			}
		});
	}

	/**
	 * Pays for a new card. Resolves once the Partner API accepts the payment; use `waitForOrder` for
	 * issuance. Repeating an interrupted request continues it instead of paying twice.
	 */
	async createCard({ programId, ...payment }: CreateCardRequest): Promise<CardOrder> {
		contractTypeForProgram(programId);
		const profile = await this.api.getProfile();
		if (!profile.isComplete)
			throw new ProfileIncompleteError(profile.missingFields ?? [], profile.isLocked === true);
		return this.placeOrder("create", payment, ({ programId: id }) => id === programId);
	}

	/** Adds funds to an existing reloadable card. Behaves like `createCard` otherwise. */
	async reloadCard({ cardId, ...payment }: ReloadCardRequest): Promise<CardOrder> {
		const card = (await this.api.getCards()).find(({ id }) => id === cardId);
		if (!card) throw new ValidationError("Card does not belong to this cardholder");
		if (!card.capabilities?.canReload) throw new ValidationError("Card is not reloadable");
		return this.placeOrder(
			"reload",
			payment,
			(program) =>
				program.programId === card.programId && program.currencies.includes(card.currency),
			cardId,
		);
	}

	/** Unfinished orders of the connected wallet. */
	async listPending(): Promise<OrderAttempt[]> {
		const { id, address } = await this.payer.getAccount();
		return (await this.store.list()).filter(
			(attempt) =>
				attempt.origin === this.api.origin && attempt.account === id && attempt.address === address,
		);
	}

	/** Confirms every order that was already paid. Never asks the wallet for a payment. */
	async resumePending(): Promise<ResumeResult[]> {
		const results: ResumeResult[] = [];
		for (const { id: attemptId } of await this.listPending()) {
			try {
				results.push(
					await this.exclusive(attemptId, async (): Promise<ResumeResult> => {
						const attempt = await this.store.get(attemptId);
						if (!attempt) return { attemptId, status: "expired" };
						const intent = this.wasPaid(attempt) ? undefined : await this.recoverIntent(attempt);
						if (this.wasPaid(attempt))
							return { attemptId, status: "confirmed", order: await this.finish(attempt) };
						if (intent) return { attemptId, status: "unpaid" };
						await this.store.delete(attemptId);
						return { attemptId, status: "expired" };
					}),
				);
			} catch (error) {
				results.push({ attemptId, status: "error", error });
			}
		}
		return results;
	}

	/**
	 * Confirms one paid order. Supply `payment` if its hash was not captured, or if the wallet
	 * replaced the transaction. Legacy Solana payments also need the purchase counter if it was not
	 * saved.
	 */
	async resume(attemptId: string, payment?: SubmittedPayment): Promise<CardOrder> {
		return this.exclusive(attemptId, async () => {
			const attempt = await this.store.get(attemptId);
			if (!attempt) throw new ValidationError(`No unfinished order ${attemptId}`);
			if (payment) {
				if (!attempt.intentId) throw new ValidationError("This attempt never reserved an intent");
				attempt.payment = { purchaseCounter: attempt.payment?.purchaseCounter, ...payment };
				await this.save(attempt);
			}
			if (!this.wasPaid(attempt))
				throw new ValidationError(
					"This order is unpaid; repeat the original request to continue it",
				);
			return this.finish(attempt);
		});
	}

	/** Forgets an unfinished order. Only do this after checking that no payment was sent. */
	async discard(attemptId: string): Promise<void> {
		await this.exclusive(attemptId, () => this.store.delete(attemptId));
	}

	/** Polls until the card is issued or reloaded. Rejects if the order fails. */
	async waitForOrder(
		{ orderId, statusUrl }: Pick<CardOrder, "orderId" | "statusUrl">,
		{ timeoutMs = 10 * 60_000, intervalMs = 10_000 } = {},
	): Promise<void> {
		const deadline = Date.now() + timeoutMs;
		for (;;) {
			try {
				const status = await this.api.getOrderStatus(statusUrl);
				if (status === "SUCCESS") return;
				if (["FAILED", "CANCELED", "REFUNDED"].includes(status))
					throw new CardOrderFailedError(orderId, status);
			} catch (error) {
				if (error instanceof CardOrderFailedError || !isTransientError(error)) throw error;
			}
			if (Date.now() + intervalMs > deadline)
				throw new Error(`Timed out waiting for card order ${orderId}; it may still complete`);
			await delay(intervalMs);
		}
	}

	private async placeOrder(
		operation: OrderOperation,
		{ sourceToken, sourceAmount, onQuote }: PaymentRequest,
		matches: (program: PartnerProgram) => boolean,
		cardId?: string,
	): Promise<CardOrder> {
		if (!/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(sourceAmount) || !/[1-9]/.test(sourceAmount))
			throw new ValidationError("sourceAmount must be a positive decimal string");
		const account = await this.payer.getAccount();
		const program = (await this.getPrograms(operation)).find(matches);
		if (!program)
			throw new ValidationError(`Card program is not available on ${account.sourceChain}`);
		const token = program.acceptedTokens?.find(
			({ chain, sourceTokenMint }) =>
				chain === account.sourceChain && this.payer.isSameToken(sourceTokenMint, sourceToken),
		);
		if (!token)
			throw new ValidationError(`${program.programId} does not accept token ${sourceToken}`);

		const target: Target = {
			account,
			operation,
			onQuote,
			tokenDecimals: token.decimals,
			request: {
				programId: program.programId,
				sourceChain: token.chain,
				sourceTokenMint: token.sourceTokenMint,
				sourceAmount,
				buyerAddress: account.address,
				...(cardId ? { cardId } : {}),
			},
		};
		const id = [
			this.api.origin,
			account.id,
			account.address,
			operation,
			program.programId,
			cardId ?? "new",
		].join("|");
		return this.exclusive(id, () => this.run(id, target));
	}

	private async run(id: string, target: Target): Promise<CardOrder> {
		let attempt = await this.store.get(id);
		let intent: PartnerIntent | undefined;
		if (attempt) {
			if (!this.wasPaid(attempt)) intent = await this.recoverIntent(attempt);
			const open = this.wasPaid(attempt) || intent;
			const { sourceTokenMint, sourceAmount } = target.request;
			if (
				open &&
				(attempt.sourceAmount !== sourceAmount ||
					!this.payer.isSameToken(attempt.sourceToken, sourceTokenMint))
			)
				throw new UnfinishedOrderError(
					"An earlier order with a different token or amount is unfinished. Resume it, or wait for it to expire if it is unpaid",
					id,
					attempt.intentId,
				);
			if (this.wasPaid(attempt)) return this.finish(attempt);
			if (!intent) await this.store.delete(id);
		}
		if (!attempt || !intent) ({ attempt, intent } = await this.reserve(id, target));
		await this.pay(attempt, intent);
		return this.finish(attempt);
	}

	/** Quotes, signs and reserves. Repeats once if the quote expires while the wallet prompt is open. */
	private async reserve(
		id: string,
		target: Target,
		canRetry = true,
	): Promise<{ attempt: OrderAttempt; intent: PartnerIntent }> {
		const { account, operation, request, onQuote } = target;
		const quote = await this.api.getQuote(operation, request);
		this.checkQuote(quote, target);
		await onQuote?.(quote);
		const attempt: OrderAttempt = {
			id,
			origin: this.api.origin,
			account: account.id,
			address: account.address,
			operation,
			programId: request.programId,
			cardId: request.cardId,
			sourceToken: request.sourceTokenMint,
			sourceAmount: request.sourceAmount,
			quote,
			signature: await this.payer.signMessage(quote.signingMessage),
		};
		// Saved first, so a lost response can be recovered with the same quote and signature.
		await this.save(attempt);
		try {
			return { attempt, intent: await this.submitQuote(attempt) };
		} catch (error) {
			if (isTransientError(error)) throw error;
			await this.store.delete(id);
			if (canRetry && isExpiredQuoteError(error)) return this.reserve(id, target, false);
			if (error instanceof PartnerApiError && error.status === 409)
				throw new UnfinishedOrderError(
					`Another ${operation} order is still open for this cardholder: ${error.message}`,
					undefined,
					intentIdFrom(error.payload),
				);
			throw error;
		}
	}

	private async submitQuote(attempt: OrderAttempt): Promise<PartnerIntent> {
		const { operation, quote, signature } = attempt;
		let intent: PartnerIntent;
		try {
			intent = await this.api.createIntent(operation, { quoteId: quote.quoteId, signature });
		} catch (error) {
			// A 409 may name the intent this same quote already created.
			const existingId =
				error instanceof PartnerApiError && error.status === 409 && intentIdFrom(error.payload);
			if (!existingId) throw error;
			intent = await this.api.getIntent(operation, existingId);
			if (intent.quote?.quoteId !== quote.quoteId) throw error;
		}
		attempt.intentId = intent.intentId;
		await this.save(attempt);
		return intent;
	}

	/**
	 * Returns the intent of an unpaid attempt if it can still be paid. If the backend already has a
	 * payment for it, records that payment on the attempt instead.
	 */
	private async recoverIntent(attempt: OrderAttempt): Promise<PartnerIntent | undefined> {
		let intent: PartnerIntent;
		try {
			intent = attempt.intentId
				? await this.api.getIntent(attempt.operation, attempt.intentId)
				: await this.submitQuote(attempt);
		} catch (error) {
			// The reservation does not exist, and an unreserved quote cannot have been paid.
			if (error instanceof PartnerApiError && [400, 404, 409, 410].includes(error.status))
				return undefined;
			throw error;
		}
		if (await this.adoptPayment(attempt, intent)) return undefined;
		if (intent.orderId || intent.status === "CONFIRMING" || intent.status === "COMPLETED")
			throw new UnfinishedOrderError(
				`Intent ${intent.intentId} is already paid (${intent.status})`,
				attempt.id,
				intent.intentId,
			);
		const payable =
			intent.status === "PENDING" && intent.feeAuthorization && !isPast(intent.expiresAt);
		return payable ? intent : undefined;
	}

	/** Copies a payment the backend knows about onto an attempt that has none. */
	private async adoptPayment(attempt: OrderAttempt, intent: PartnerIntent): Promise<boolean> {
		if (!intent.txHash) return false;
		const auth = intent.feeAuthorization;
		attempt.payment = {
			txHash: intent.txHash,
			...(auth && "nextCardCounter" in auth
				? { purchaseCounter: Number(auth.nextCardCounter) }
				: {}),
		};
		await this.save(attempt);
		return true;
	}

	private async pay(attempt: OrderAttempt, reserved: PartnerIntent): Promise<void> {
		// Intents may omit the accepted quote, which identifies the program and currency.
		const intent = { ...reserved, quote: reserved.quote ?? attempt.quote };
		this.checkIntent(intent, attempt);
		const recorder: PaymentRecorder = {
			starting: async () => {
				attempt.paymentStarted = true;
				await this.save(attempt);
			},
			notSent: async () => {
				attempt.paymentStarted = undefined;
				await this.save(attempt);
			},
			submitted: async (payment) => {
				await this.save({ ...attempt, payment });
			},
		};
		try {
			attempt.payment = await this.payer.pay(intent, recorder);
		} catch (error) {
			if (attempt.paymentStarted)
				throw new PaymentOutcomeUnknownError(attempt.id, intent.intentId, error);
			throw error;
		}
	}

	/** Waits for a submitted payment, then confirms its intent. */
	private async finish(attempt: OrderAttempt): Promise<CardOrder> {
		const { id, operation, programId, cardId } = attempt;
		const intentId = attempt.intentId as string;
		if (!attempt.payment) {
			const intent = await this.api.getIntent(operation, intentId);
			if (!(await this.adoptPayment(attempt, intent)))
				throw new PaymentOutcomeUnknownError(id, intentId);
		}
		const payment = attempt.payment as SubmittedPayment;
		const { txHash, purchaseCounter } = payment;
		let accepted: { orderId: string; statusUrl: string };
		try {
			if ((await this.payer.waitForPayment(payment)) === "failed") {
				attempt.payment = undefined;
				attempt.paymentStarted = undefined;
				await this.save(attempt);
				throw new PaymentFailedError(id, intentId, txHash);
			}
			accepted = await this.confirm(operation, intentId, {
				txHash,
				...(purchaseCounter !== undefined ? { purchaseCounter } : {}),
			});
		} catch (error) {
			if (error instanceof PaymentFailedError) throw error;
			throw new PaymentPendingConfirmationError(id, intentId, txHash, error);
		}
		// Confirmation is idempotent, so a stale entry is harmless and must not fail a paid order.
		await this.store.delete(id).catch(() => undefined);
		return { operation, programId, cardId, intentId, txHash, ...accepted };
	}

	private async confirm(
		...args: Parameters<PartnerApiClient["confirmIntent"]>
	): Promise<{ orderId: string; statusUrl: string }> {
		for (const wait of CONFIRM_RETRY_DELAYS_MS) {
			try {
				return await this.api.confirmIntent(...args);
			} catch (error) {
				if (!isTransientError(error)) throw error;
				await delay(wait);
			}
		}
		return this.api.confirmIntent(...args);
	}

	private checkQuote(quote: PartnerOrderQuote, { request, ...target }: Target) {
		if (quote.programId !== request.programId)
			throw new ValidationError("Quote targets a different program");
		if ((quote.cardId ?? undefined) !== request.cardId)
			throw new ValidationError("Quote targets a different card");
		if (quote.payment?.method !== "fee-authorization")
			throw new ValidationError("Quote does not support fee-authorized payment");
		if (!quote.quoteId || typeof quote.signingMessage !== "string" || !quote.tokenAmountAtomic)
			throw new ValidationError("Quote is incomplete");
		if (quote.payment.chain !== request.sourceChain)
			throw new ValidationError("Quote uses a different payment chain");
		const { tokenAddress, tokenDecimals = target.tokenDecimals } = quote.payment;
		if (tokenAddress && !this.payer.isSameToken(tokenAddress, request.sourceTokenMint))
			throw new ValidationError("Quote uses a different payment token");
		if (
			tokenDecimals !== undefined &&
			BigInt(quote.tokenAmountAtomic) > ethers.parseUnits(request.sourceAmount, tokenDecimals)
		)
			throw new ValidationError("Quote charges more than the requested amount");
	}

	/** The wallet approved the saved quote, so the authorization must not ask for anything else. */
	private checkIntent(intent: PartnerIntent & { quote: PartnerOrderQuote }, attempt: OrderAttempt) {
		const { quote } = attempt;
		const auth = intent.feeAuthorization;
		const approved = BigInt(quote.tokenAmountAtomic);
		if (
			(intent.cardProgram ?? attempt.programId) !== attempt.programId ||
			intent.quote.programId !== attempt.programId ||
			(intent.quote.cardId ?? undefined) !== attempt.cardId ||
			intent.quote.quoteId !== quote.quoteId ||
			intent.quote.payment?.chain !== quote.payment.chain ||
			intent.quote.payment?.network !== quote.payment.network ||
			intent.quote.payment?.method !== quote.payment.method ||
			(intent.quote.payment.tokenAddress !== undefined &&
				!this.payer.isSameToken(intent.quote.payment.tokenAddress, attempt.sourceToken)) ||
			intent.quote.tokenAmountAtomic !== quote.tokenAmountAtomic ||
			(auth &&
				"amountRaw" in auth &&
				(BigInt(auth.amountRaw) !== approved ||
					!this.payer.isSameToken(auth.tokenAddress, attempt.sourceToken)))
		)
			throw new ValidationError("Order intent does not match the accepted quote");
	}

	private wasPaid(attempt: OrderAttempt) {
		return Boolean(attempt.payment || attempt.paymentStarted);
	}

	private save(attempt: OrderAttempt) {
		return this.store.set(attempt.id, attempt);
	}

	/** Prevents overlapping calls, such as a double click, from paying the same order twice. */
	private async exclusive<T>(id: string, action: () => Promise<T>): Promise<T> {
		if (this.active.has(id))
			throw new UnfinishedOrderError("This order is already in progress", id);
		this.active.add(id);
		try {
			return await action();
		} finally {
			this.active.delete(id);
		}
	}
}
