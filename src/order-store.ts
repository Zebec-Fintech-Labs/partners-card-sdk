import { OrderOperation, PartnerOrderQuote } from "./partner-api-client.js";
import { SubmittedPayment } from "./payers.js";

/** Progress of one unfinished order. JSON-serializable. */
export interface OrderAttempt {
	id: string;
	/** Partner API origin and paying account the attempt belongs to. */
	origin: string;
	account: string;
	address: string;
	operation: OrderOperation;
	programId: string;
	cardId?: string;
	sourceToken: string;
	sourceAmount: string;
	quote: PartnerOrderQuote;
	/** Wallet signature accepting the quote. */
	signature: string;
	intentId?: string;
	/** True from just before the wallet request until its outcome is known. */
	paymentStarted?: boolean;
	payment?: SubmittedPayment;
}

/**
 * Keeps unfinished orders so they can be recovered. Use durable storage in production, scoped to
 * one cardholder, and make `set` resolve only once the value is saved.
 */
export interface OrderStore {
	get(id: string): Promise<OrderAttempt | undefined>;
	set(id: string, attempt: OrderAttempt): Promise<void>;
	delete(id: string): Promise<void>;
	list(): Promise<OrderAttempt[]>;
}

/** Default store. Its contents are lost when the process or page ends. */
export class MemoryOrderStore implements OrderStore {
	private readonly attempts = new Map<string, OrderAttempt>();

	async get(id: string) {
		return structuredClone(this.attempts.get(id));
	}

	async set(id: string, attempt: OrderAttempt) {
		this.attempts.set(id, structuredClone(attempt));
	}

	async delete(id: string) {
		this.attempts.delete(id);
	}

	async list() {
		return structuredClone([...this.attempts.values()]);
	}
}
