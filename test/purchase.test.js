const assert = require("node:assert/strict");
const {
	PartnerSession,
	PaymentSaveError,
	PartnerApiError,
	OrderService,
} = require("@zebec-network/partners-card-sdk/server");

const origin = "https://partner.example";
function fixture(kind = "evm", operation = "create") {
	const solana = kind === "solana";
	const events = [];
	const saved = {};
	const query = {
		programId: "carbon-intl",
		...(operation === "reload" && { cardId: "card" }),
		sourceChain: solana ? "SOLANA" : "BASE",
		sourceAmount: "100",
		sourceTokenMint: "token",
		buyerAddress: "buyer",
	};
	const expiresAt = new Date(Date.now() + 60000).toISOString();
	const quote = {
		quoteId: "original",
		programId: query.programId,
		...(query.cardId && { cardId: query.cardId }),
		amount: { amount: 98, currencyCode: "USD" },
		tokenAmountAtomic: "100000000",
		expiresAt,
		signingMessage: "exact message",
		signatureScheme: kind,
		payment: {
			method: "fee-authorization",
			chain: query.sourceChain,
			network: "MAINNET",
			tokenAddress: "token",
		},
	};
	const intent = {
		intentId: "intent",
		status: "PENDING",
		expiresAt,
		quote,
		feeAuthorization: {
			scheme: solana ? "SOLANA_CARD_V2_ED25519" : "EVM_CARD_V2_EIP712",
			intentId: "intent",
			userAddress: "buyer",
			tokenAddress: "token",
			amountRaw: quote.tokenAmountAtomic,
			...(solana && { nextCardCounter: "7" }),
		},
	};
	const response = { receipt: { hash: "hash", status: 1 }, confirmStatus: 202 };
	const session = new PartnerSession({
		origin,
		accessToken: "customer",
		fetch: async (url, opts) => {
			assert.equal(opts.headers.Authorization, "Bearer customer");
			const { pathname, searchParams } = new URL(url);
			const root = "/partner/v1/orders/" + operation;
			if (pathname === root + "/quote") {
				events.push("quote");
				assert.equal(opts.method, "GET");
				assert.deepEqual(Object.fromEntries(searchParams), query);
				return Response.json(quote);
			}
			assert.equal(opts.method, "POST");
			if (pathname === root) {
				events.push("reserve");
				assert.deepEqual(JSON.parse(opts.body), saved.proof);
				return Response.json(intent);
			}
			assert.equal(pathname, root + "/intent/confirm");
			events.push("confirm");
			assert.deepEqual(JSON.parse(opts.body), saved.payment);
			return Response.json(
				{ orderId: "order", statusUrl: "/order-status/order" },
				{ status: response.confirmStatus },
			);
		},
	});
	const input = {
		operation,
		query,
		signQuote: async (q) => {
			events.push("sign");
			assert.deepEqual(q, quote);
			return "proof";
		},
		journal: {
			async begin(entry) {
				events.push("begin");
				if (saved.proof) return false;
				Object.assign(saved, entry);
				return true;
			},
			async saveIntent(id) {
				events.push("intent");
				saved.intentId = id;
			},
			async savePayment(id, payment) {
				events.push("payment");
				assert.equal(id, saved.intentId);
				saved.payment = payment;
			},
		},
		wallet: {
			kind,
			service: {
				async purchaseCard(args) {
					events.push("pay");
					assert.equal(args.intent.intentId, saved.intentId);
					assert.deepEqual(args.intent.quote, quote);
					saved.walletArgs = args;
					if (solana) return { signature: "finalized", purchaseCounter: 7 };
					return {
						hash: "hash",
						wait: async () => {
							events.push("wait");
							return response.receipt;
						},
					};
				},
			},
		},
	};
	return { run: () => session.purchaseCard(input), input, events, saved, quote, intent, response };
}

describe("PartnerSession.purchaseCard", () => {
	it("executes one EVM issuance, saves the hash before waiting and returns the accepted order", async () => {
		const f = fixture();
		delete f.intent.quote;
		const result = await f.run();
		assert.deepEqual(f.events, [
			"quote",
			"sign",
			"begin",
			"reserve",
			"intent",
			"pay",
			"payment",
			"wait",
			"confirm",
		]);
		assert.deepEqual(f.saved.proof, { quoteId: "original", signature: "proof" });
		assert.deepEqual(result, {
			intentId: "intent",
			payment: { txHash: "hash" },
			orderId: "order",
			statusUrl: "/order-status/order",
		});
	});
	it("forwards EVM swap options to the wallet service", async () => {
		const f = fixture("evm", "reload");
		f.input.wallet.options = { wrapNative: true, swapValueWei: 1n };
		await f.run();
		assert.equal(f.saved.walletArgs.swapValueWei, 1n);
		assert.equal(f.saved.walletArgs.wrapNative, true);
	});
	it("accepts the unified EVM authorization", async () => {
		const f = fixture();
		f.intent.feeAuthorization.scheme = "EVM_CARD_INTENT_EIP712";
		assert.deepEqual((await f.run()).payment, { txHash: "hash" });
	});
	it("confirms a unified Solana reload with just the finalized signature", async () => {
		const f = fixture("solana", "reload");
		f.input.query.buyerAddress = require("ethers").encodeBase58(Buffer.alloc(32, 1));
		f.intent.feeAuthorization = {
			intentId: "intent",
			paymentKind: "DIRECT",
			signatureData: {
				messageBase64: Buffer.alloc(112, 1).toString("base64"),
				signatureBase64: "signature",
			},
		};
		f.input.wallet.service.purchaseCard = async () => ({ signature: "finalized" });
		assert.deepEqual((await f.run()).payment, { txHash: "finalized" });
	});
	it("rejects a unified Solana authorization for a different wallet before payment", async () => {
		const f = fixture("solana");
		f.intent.feeAuthorization = {
			intentId: "intent",
			paymentKind: "DIRECT",
			signatureData: {
				messageBase64: Buffer.alloc(112, 1).toString("base64"),
				signatureBase64: "signature",
			},
		};
		await assert.rejects(f.run(), /Reservation does not match/);
		assert.ok(!f.events.includes("pay"));
	});
	it("confirms a Solana reload with the finalized signature and purchase counter", async () => {
		const f = fixture("solana", "reload");
		const result = await f.run();
		assert.deepEqual(f.events, [
			"quote",
			"sign",
			"begin",
			"reserve",
			"intent",
			"pay",
			"payment",
			"confirm",
		]);
		assert.deepEqual(result.payment, { txHash: "finalized", purchaseCounter: 7 });
	});
	it("stops a competing request before reserve and payment", async () => {
		const f = fixture();
		const results = await Promise.allSettled([f.run(), f.run()]);
		assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
		assert.match(results.find((r) => r.status === "rejected").reason.message, /already started/);
		assert.equal(f.events.filter((e) => e === "reserve").length, 1);
		assert.equal(f.events.filter((e) => e === "pay").length, 1);
	});
	for (const [reason, change] of [
		["unsupported rail", (f) => (f.quote.payment.method = "deposit")],
		["expired quote", (f) => (f.quote.expiresAt = "2000-01-01")],
		["wrong chain", (f) => (f.quote.payment.chain = "SOLANA")],
		["wrong target", (f) => (f.quote.programId = "other")],
		["missing storage", (f) => delete f.input.journal],
	]) {
		it("rejects " + reason + " before signing", async () => {
			const f = fixture();
			change(f);
			await assert.rejects(f.run());
			assert.ok(!f.events.includes("sign"));
		});
	}
	for (const [reason, change] of [
		["replayed evidence", (i) => (i.txHash = "prior")],
		["completed intent", (i) => (i.status = "COMPLETED")],
		["expired intent", (i) => (i.expiresAt = "2000-01-01")],
		["different quote", (i) => (i.quote = { ...i.quote, quoteId: "other" })],
		["changed debit", (i) => (i.feeAuthorization.amountRaw = "101000000")],
		["wrong buyer", (i) => (i.feeAuthorization.userAddress = "other")],
		["wrong scheme", (i) => (i.feeAuthorization.scheme = "SOLANA_CARD_V2_ED25519")],
	]) {
		it("blocks " + reason + " before paying", async () => {
			const f = fixture();
			change(f.intent);
			await assert.rejects(f.run(), /Intent|Reservation/);
			assert.equal(f.saved.intentId, "intent");
			assert.ok(!f.events.includes("pay"));
		});
	}
	it("does not pay when saving the intent fails", async () => {
		const f = fixture();
		f.input.journal.saveIntent = async () => {
			throw Error("storage");
		};
		await assert.rejects(f.run(), /storage/);
		assert.ok(!f.events.includes("pay"));
	});
	it("preserves transaction evidence on a failed payment write", async () => {
		const f = fixture();
		f.input.journal.savePayment = async () => {
			throw Error("storage");
		};
		await assert.rejects(
			f.run(),
			(e) =>
				e instanceof PaymentSaveError && e.intentId === "intent" && e.payment.txHash === "hash",
		);
		assert.ok(!f.events.includes("confirm"));
	});
	it("never confirms a missing, failed or unrelated receipt", async () => {
		for (const receipt of [null, { status: 0, hash: "hash" }, { status: 1, hash: "other" }]) {
			const f = fixture();
			f.response.receipt = receipt;
			await assert.rejects(f.run(), /receipt/);
			assert.equal(f.saved.payment.txHash, "hash");
			assert.ok(!f.events.includes("confirm"));
		}
	});
	it("retains Solana evidence on counter disagreement", async () => {
		const f = fixture("solana");
		f.intent.feeAuthorization.nextCardCounter = "8";
		await assert.rejects(f.run(), /counter/);
		assert.equal(f.saved.payment.txHash, "finalized");
		assert.ok(!f.events.includes("confirm"));
	});
	it("keeps the original payment on ambiguous confirmation and never auto-retries", async () => {
		const f = fixture();
		f.response.confirmStatus = 503;
		await assert.rejects(f.run(), PartnerApiError);
		assert.equal(f.saved.payment.txHash, "hash");
		await assert.rejects(f.run(), /already started/);
		assert.equal(f.events.filter((e) => e === "pay").length, 1);
	});
});

describe("OrderService shared transport", () => {
	it("keeps the sandbox login and same-origin restriction on raw requests", async () => {
		const service = new OrderService({
			baseUrl: origin,
			accessToken: "customer",
			keyId: "test",
			secret: "secret",
			fetch: async (url, opts) => {
				assert.equal(url, origin + "/profile");
				assert.equal(opts.headers.Authorization, "Bearer customer");
				return new Response(null, { status: 204 });
			},
		});
		const token = await service.signIn();
		await assert.rejects(service.request("//untrusted.example/", { token }), /origin/);
		assert.equal(await service.request("/profile", { token }), undefined);
	});
});
