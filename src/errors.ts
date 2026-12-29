export class SwapQuoteUnavailableError extends Error {
	constructor(message = "No swap quote available. Please fetch a fresh quote and try again.") {
		super(message);
		this.name = "SwapQuoteUnavailableError";
	}
}
