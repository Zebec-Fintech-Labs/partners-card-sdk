const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { ethers } = require("ethers");
const { ZebecCardSolanaService } = require("../dist");

const WSOL = "So11111111111111111111111111111111111111112";
const bytes = (address) =>
	Buffer.from(ethers.getBytes(ethers.toBeHex(ethers.decodeBase58(address), 32)));
const u64 = (value) => {
	const buffer = Buffer.alloc(8);
	buffer.writeBigUInt64LE(BigInt(value));
	return buffer;
};
const key = (address) => ({ toBase58: () => address });

describe("Solana signed card purchases", () => {
	const buyer = ethers.encodeBase58(crypto.randomBytes(32));
	const usdc = ethers.encodeBase58(crypto.randomBytes(32));
	let calls, cardService, service, intent, counter;

	function authorize({ user = buyer, amount = 12000000, expiresIn = 300, data } = {}) {
		const hash = crypto
			.createHash("sha256")
			.update(data ?? Buffer.concat([bytes(usdc), u64(amount)]))
			.digest();
		const validUntil = Math.floor(Date.now() / 1000) + expiresIn;
		const message = Buffer.concat([
			bytes(user),
			hash,
			u64(120000),
			crypto.randomBytes(32),
			u64(validUntil),
		]);
		return {
			messageBase64: message.toString("base64"),
			signatureBase64: crypto.randomBytes(64).toString("base64"),
		};
	}
	function useSwap(inputMint = WSOL) {
		intent.quote.payment.tokenAddress = inputMint;
		intent.quote.tokenAmountAtomic = "1000000000";
		Object.assign(intent.feeAuthorization, {
			paymentKind: "SWAP",
			signatureData: authorize({ data: Buffer.from("swap") }),
			swapTransactionBase64: Buffer.from("jupiter").toString("base64"),
			quoteResponse: { inputMint, outputMint: usdc, inAmount: "1000000000" },
		});
	}

	beforeEach(() => {
		calls = [];
		counter = 42n;
		const buy = (method) => async (params) => {
			calls.push([method, params]);
			return { execute: async () => "tx-signature" };
		};
		cardService = {
			network: "devnet",
			provider: { publicKey: key(buyer) },
			getNextCardIndex: async () => counter,
			getCardConfigInfo: async () => ({ usdcMint: key(usdc) }),
			buySilverCardV2: buy("silver"),
			buyCarbonCardV2: buy("carbon"),
		};
		service = new ZebecCardSolanaService(cardService, {
			getProfile: async () => ({ email: "CardHolder@example.org" }),
		});
		intent = {
			intentId: "intent",
			status: "PENDING",
			quote: {
				programId: "carbon-intl",
				amount: { amount: 11.88, currencyCode: "USD" },
				payment: { chain: "SOLANA", network: "TESTNET", tokenAddress: usdc },
				tokenAmountAtomic: "12000000",
			},
			feeAuthorization: {
				intentId: "intent",
				nextCardCounter: "42",
				signatureData: authorize(),
			},
		};
	});

	it("pays a direct USDC intent with the signed terms", async () => {
		assert.deepEqual(await service.purchaseCard({ intent }), {
			signature: "tx-signature",
			purchaseCounter: 42,
		});
		const [[method, params]] = calls;
		assert.equal(method, "carbon");
		assert.equal(Number(params.amount), 12);
		assert.equal(params.inputMintAddress, usdc);
		assert.equal(params.outputMintAddress, usdc);
		assert.equal(params.nextCardCounter, 42n);
		assert.equal(params.currency, "USD");
		assert.equal(params.reloadCardId, "");
		assert.equal(params.signatureData.message.length, 112);
		assert.equal(params.validUntil, params.signatureData.message.readBigInt64LE(104));
		assert.equal(
			params.emailHash.toString("hex"),
			crypto.createHash("sha256").update("CardHolder@example.org").digest("hex"),
		);
		// The companion SDK selects a swap by the presence of this key.
		assert.ok(!("quoteInfo" in params));
	});
	it("reloads the quoted card", async () => {
		intent.quote.cardId = "card-1";
		await service.purchaseCard({ intent });
		assert.equal(calls[0][1].reloadCardId, "card-1");
	});
	it("accepts a mainnet quote on mainnet", async () => {
		cardService.network = "mainnet-beta";
		intent.quote.payment.network = "MAINNET";
		assert.equal((await service.purchaseCard({ intent })).signature, "tx-signature");
	});
	it("issues a Silver card", async () => {
		intent.quote.programId = "silver-regional-na";
		await service.purchaseCard({ intent });
		assert.equal(calls[0][0], "silver");
	});
	it("pays a swap with the backend's exact transaction", async () => {
		useSwap();
		await service.purchaseCard({ intent });
		const params = calls[0][1];
		assert.equal(params.swapTransactionBytes.toString(), "jupiter");
		assert.equal(params.quoteInfo, intent.feeAuthorization.quoteResponse);
		assert.equal(params.wrapAndUnwrapWsol, true);
	});

	for (const [name, alter, error] of [
		["a non-pending intent", () => (intent.status = "COMPLETED"), /pending intent/],
		["another intent's authorization", () => (intent.feeAuthorization.intentId = "x"), /pending/],
		["a missing quote", () => delete intent.quote, /accepted quote/],
		["a missing program", () => delete intent.quote.programId, /missing its card program/],
		["a conflicting program", () => (intent.cardProgram = "silver-regional-na"), /different card/],
		["a mainnet quote on devnet", () => (intent.quote.payment.network = "MAINNET"), /network/],
		["a testnet quote on mainnet", () => (cardService.network = "mainnet-beta"), /network/],
		["an unknown quote network", () => (intent.quote.payment.network = "DEVNET"), /network/],
		["a missing quote network", () => delete intent.quote.payment.network, /network/],
		["an EVM quote", () => (intent.quote.payment.chain = "ETHEREUM"), /network/],
		["a disconnected wallet", () => (cardService.provider = {}), /connected/],
		[
			"another wallet's authorization",
			() => (intent.feeAuthorization.signatureData = authorize({ user: usdc })),
			/connected wallet/,
		],
		[
			"an expired authorization",
			() => (intent.feeAuthorization.signatureData = authorize({ expiresIn: -1 })),
			/expired/,
		],
		["an altered amount", () => (intent.quote.tokenAmountAtomic = "13000000"), /USDC amount/],
		[
			"an unknown message layout",
			() =>
				(intent.feeAuthorization.signatureData.messageBase64 =
					Buffer.alloc(136).toString("base64")),
			/layout/,
		],
		["a stale counter", () => (counter = 43n), /counter has changed/],
		[
			"a reload without its card",
			() => (intent.quote.signingMessage = "Action: reload\nCarbon Card: x"),
			/card ID/,
		],
		[
			"a swap without its transaction",
			() => {
				useSwap();
				delete intent.feeAuthorization.swapTransactionBase64;
			},
			/swap quote/,
		],
		[
			"a swap with another amount",
			() => {
				useSwap();
				intent.feeAuthorization.quoteResponse.inAmount = "2";
			},
			/Swap route/,
		],
	])
		it("rejects " + name + " before building a transaction", async () => {
			alter();
			await assert.rejects(service.purchaseCard({ intent }), error);
			assert.deepEqual(calls, []);
		});
});
