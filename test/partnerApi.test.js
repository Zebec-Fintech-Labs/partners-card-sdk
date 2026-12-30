const assert = require("node:assert/strict");
const { createHash, createHmac } = require("node:crypto");
const {
	PartnerApi,
	PartnerApiError,
	PartnerSession,
} = require("@zebec-network/partners-card-sdk/server");

const origin = "https://assigned-sandbox.example";
const keyId = "example-key";
const secret = "example-secret";
const token = "customer-token";

function recordRequests(respond = () => Response.json({ ok: true })) {
	const calls = [];
	const fetch = async (url, options) => {
		const call = { url: new URL(url), ...options, headers: new Headers(options.headers) };
		calls.push(call);
		return respond(call);
	};
	return { calls, api: new PartnerApi({ origin, keyId, secret, fetch }) };
}

function assertSigned(call, body) {
	const { url, headers, method } = call;
	assert.equal(method, "POST");
	assert.equal(call.body, body);
	assert.equal(headers.get("content-type"), body === undefined ? null : "application/json");
	assert.equal(headers.get("x-partner-key"), keyId);
	assert.match(headers.get("x-nonce"), /^[a-f\d-]{36}$/);
	assert.equal(headers.has("authorization"), false);

	const bodyHash = createHash("sha256")
		.update(body ?? "")
		.digest("hex");
	const signed = [headers.get("x-timestamp"), method, url.pathname + url.search, bodyHash].join(
		"\n",
	);
	assert.equal(
		headers.get("x-signature"),
		createHmac("sha256", secret).update(signed).digest("hex"),
	);
}

describe("Partner API server entry point", () => {
	it("preserves atomic fee and net values on a Solana exact-output quote", async () => {
		const amounts = {
			tokenAmountAtomic: "10100000",
			feeAmountAtomic: "100000",
			netAmountAtomic: "10000000",
		};
		const { api, calls } = recordRequests(() => Response.json(amounts));
		const result = await api.withSession(token).quoteOrder("create", {
			programId: "silver-regional-na",
			sourceChain: "SOLANA",
			sourceTokenMint: "usdc",
			buyerAddress: "buyer",
			targetAmount: "10.00",
		});
		assert.equal(calls[0].url.searchParams.get("targetAmount"), "10.00");
		assert.equal(calls[0].url.searchParams.has("sourceAmount"), false);
		assert.deepEqual(result, amounts);
	});

	for (const [scheme, messageLayout] of [
		["EVM_CARD_V2_EIP712", "DIRECT_PAYMENT_V2"],
		["EVM_CARD_V2_EIP712", "SWAP_AND_BUY_V2"],
		["SOLANA_CARD_V2_ED25519", "CARD_V2"],
		["EVM_CARD_INTENT_EIP712", "SWAP_AND_BUY_V2"],
	])
		it("rejects " + scheme + " / " + messageLayout + " on reservation and recovery", async () => {
			const { api } = recordRequests(() =>
				Response.json({
					intentId: "id",
					feeAuthorization: { intentId: "id", scheme, messageLayout },
				}),
			);
			const session = api.withSession(token);
			await assert.rejects(
				session.reserveOrder("create", { quoteId: "q", signature: "proof" }),
				/CARD_INTENT_V1/,
			);
			await assert.rejects(session.getIntent("reload", "id"), /CARD_INTENT_V1/);
		});
	for (const auth of [
		{ scheme: "EVM_CARD_INTENT_EIP712", messageLayout: "CARD_INTENT_V1" },
		{ scheme: "SOLANA_CARD_INTENT_ED25519", messageLayout: "CARD_INTENT_V1" },
		{ scheme: "STELLAR_CARD_ED25519" },
		undefined,
	])
		it("preserves " + (auth?.scheme ?? "deposit") + " payment instructions", async () => {
			const intent = {
				intentId: "id",
				...(auth && { feeAuthorization: { ...auth, intentId: "id" } }),
			};
			const { api } = recordRequests(() => Response.json(intent));
			const session = api.withSession(token);
			assert.deepEqual(
				await session.reserveOrder("create", { quoteId: "q", signature: "proof" }),
				intent,
			);
			assert.deepEqual(await session.getIntent("reload", "id"), intent);
		});
	it("rejects counter-based confirmation before sending a request", () => {
		const { api, calls } = recordRequests();
		assert.throws(
			() =>
				api.withSession(token).confirmOrder("create", "id", { txHash: "hash", purchaseCounter: 0 }),
			/counter/,
		);
		assert.equal(calls.length, 0);
	});

	it("matches the published OTP signature vector and generates a fresh nonce per call", async () => {
		const { api, calls } = recordRequests();
		const now = Date.now;
		Date.now = () => 1700000000000;
		try {
			await api.sendOtp({ email: "reader@example.com" });
			await api.sendOtp({ email: "reader@example.com" });
		} finally {
			Date.now = now;
		}

		assert.equal(calls[0].url.href, origin + "/partner/v1/auth/otp/send");
		assertSigned(calls[0], '{"email":"reader@example.com"}');
		assert.equal(
			calls[0].headers.get("x-signature"),
			"e482ff29b60e469f369d77c07010572c9ec301aa793199fdd4f620cfda9f77d6",
		);
		assert.notEqual(calls[0].headers.get("x-nonce"), calls[1].headers.get("x-nonce"));
	});

	it("uses distinct credentials for registration, OTP, refresh, and concurrent cardholders", async () => {
		const { api, calls } = recordRequests(({ url }) =>
			Response.json(
				url.pathname.endsWith("/verify")
					? { accessToken: token, userId: "user-a", isNewUser: true }
					: { accessToken: "refreshed-token" },
			),
		);
		await api.getRegistrationStatus("reader@example.com");
		const verified = await api.verifyOtp({ email: "reader@example.com", code: "001234" });
		const session = api.withSession(verified.accessToken);
		const replacement = await session.refreshToken();
		await Promise.all([session.getProfile(), api.withSession(replacement.accessToken).listCards()]);

		assert.equal(verified.isNewUser, true);
		assert.equal(calls[0].url.pathname, "/partner/v1/auth/registration/status");
		assertSigned(calls[0], '{"email":"reader@example.com"}');
		assert.equal(calls[1].url.pathname, "/partner/v1/auth/otp/verify");
		assertSigned(calls[1], '{"email":"reader@example.com","code":"001234"}');
		assert.equal(calls[2].url.pathname, "/partner/v1/auth/token/refresh");
		assert.equal(calls[2].body, undefined);
		for (const [index, accessToken] of [
			[2, token],
			[3, token],
			[4, "refreshed-token"],
		]) {
			assert.equal(calls[index].headers.get("authorization"), `Bearer ${accessToken}`);
			assert.equal(calls[index].headers.has("x-partner-key"), false);
			assert.equal(calls[index].headers.has("x-signature"), false);
		}
		assert.equal(JSON.stringify(api), "{}");
		assert.equal(JSON.stringify(session), "{}");
	});

	for (const operation of ["create", "reload"]) {
		it(`routes and preserves payment evidence for ${operation} orders`, async () => {
			const { api, calls } = recordRequests();
			const session = api.withSession(token);
			const path = "/partner/v1/orders/" + operation;
			const cardId = operation === "reload" ? "card-id" : undefined;
			const proof = { quoteId: "quote-id", signature: "wallet-proof" };
			const payment = { txHash: "original-transaction" };
			await session.listPrograms(operation, "SOLANA");
			await session.quoteOrder(operation, {
				programId: "carbon-intl",
				sourceChain: "SOLANA",
				sourceTokenMint: "a+b",
				sourceAmount: "100.000001",
				buyerAddress: "wallet & address",
				cardId,
			});
			await session.reserveOrder(operation, proof);
			await session.getIntent(operation, "intent-id");
			await session.confirmOrder(operation, "intent-id", payment);
			await session.confirmOrder(operation, "intent-id", payment);
			await session.getOrderStatus("order-id");

			assert.deepEqual(
				calls.map(({ method, url }) => [method, url.pathname]),
				[
					["GET", path + "/programs"],
					["GET", path + "/quote"],
					["POST", path],
					["GET", path + "/intent-id"],
					["POST", path + "/intent-id/confirm"],
					["POST", path + "/intent-id/confirm"],
					["GET", "/partner/v1/order-status/order-id"],
				],
			);
			assert.equal(calls[0].url.search, "?sourceChain=SOLANA");
			assert.match(
				calls[1].url.search,
				/sourceTokenMint=a%2Bb&sourceAmount=100\.000001&buyerAddress=wallet\+%26\+address/,
			);
			assert.equal(calls[1].url.searchParams.get("cardId"), cardId ?? null);
			assert.deepEqual(JSON.parse(calls[2].body), proof);
			assert.deepEqual(JSON.parse(calls[4].body), payment);
			assert.equal(calls[4].body, calls[5].body);
			assert.ok(calls.every(({ headers }) => headers.get("authorization") === `Bearer ${token}`));
		});
	}

	it("reads card history and preserves profile updates", async () => {
		const { api, calls } = recordRequests();
		const session = api.withSession(token);
		const update = { firstName: "Jane", address2: null };
		await session.updateProfile(update);
		await session.getCard("card-id");
		await session.listCardTransactions("card-id", { page: 2, term: "lastYear" });
		await session.listDefaultCardTransactions();

		assert.equal(calls[0].method, "PATCH");
		assert.equal(calls[0].url.pathname, "/partner/v1/profile");
		assert.deepEqual(JSON.parse(calls[0].body), update);
		assert.equal(calls[1].url.pathname, "/partner/v1/cards/card-id");
		assert.equal(
			calls[2].url.href,
			origin + "/partner/v1/cards/card-id/transactions?page=2&term=lastYear",
		);
		assert.equal(calls[3].url.pathname, "/partner/v1/cards/transactions");
	});

	for (const operation of ["create", "reload"]) {
		it(`uses delegated checkout reads and signs ${operation} pricing, approval and reconciliation`, async () => {
			const { api, calls } = recordRequests();
			const session = api.withSession(token);
			const path = "/partner/v1/card-checkout" + (operation === "reload" ? "/reload" : "");
			const requestId = "request-id";
			if (operation === "create")
				await session.createCheckout({ requestId, programId: "carbon-intl" });
			else await session.reloadCheckout({ requestId, cardId: "card-id" });
			await session.getCheckout(operation, "order-id");
			await api.quoteCheckout(operation, "order-id");
			await api.approveCheckout(operation, "order-id", "quote-id");
			await api.reconcileCheckout(operation, "order-id", "aleo-transaction");

			assert.equal(calls[0].url.pathname, path);
			assert.equal(JSON.parse(calls[0].body).requestId, requestId);
			assert.equal(calls[1].url.pathname, path + "/order-id");
			assert.equal(calls[1].headers.get("authorization"), `Bearer ${token}`);
			assert.equal(calls[2].url.pathname, path + "/order-id/quote");
			assertSigned(calls[2], undefined);
			assert.equal(calls[3].url.pathname, path + "/order-id/approve");
			assertSigned(calls[3], '{"quoteId":"quote-id"}');
			assert.equal(calls[4].url.pathname, path + "/order-id/reconcile");
			assertSigned(calls[4], '{"transactionId":"aleo-transaction"}');
		});
	}

	it("returns the original API error details without exposing them in serialized errors or retrying", async () => {
		const payload = { message: ["Quote expired"], existingIntentId: "intent-id" };
		const { api, calls } = recordRequests(() =>
			Response.json(payload, {
				status: 429,
				headers: { "X-Correlation-Id": "reference", "Retry-After": "10" },
			}),
		);
		await assert.rejects(api.withSession(token).getProfile(), (error) => {
			assert.ok(error instanceof PartnerApiError);
			assert.equal(error.status, 429);
			assert.equal(error.correlationId, "reference");
			assert.equal(error.retryAfter, "10");
			assert.deepEqual(error.payload, payload);
			assert.doesNotMatch(JSON.stringify(error), /Quote expired|intent-id|customer-token/);
			return true;
		});
		assert.equal(calls.length, 1);
	});

	it("rejects a non-origin configuration and requires fetch to refuse redirects and caching", async () => {
		for (const invalid of [
			"http://example.com",
			"https://example.com/api",
			"https://user@example.com",
			"https://example.com/?",
		]) {
			assert.throws(() => new PartnerSession({ origin: invalid, accessToken: token }), TypeError);
		}
		const { api, calls } = recordRequests(() => new Response("bad gateway", { status: 502 }));
		const session = api.withSession(token);
		assert.throws(() => session.getCard(".."), TypeError);
		await assert.rejects(session.getProfile(), { name: "PartnerApiError", status: 502 });
		assert.equal(calls[0].url.origin, origin);
		assert.equal(calls[0].redirect, "error");
		assert.equal(calls[0].cache, "no-store");
		assert.ok(calls[0].signal instanceof AbortSignal);
	});

	it("exposes only the wallet runner and the server wrapper", () => {
		assert.deepEqual(Object.keys(require("@zebec-network/partners-card-sdk")), [
			"executeCardIntent",
		]);
		assert.deepEqual(Object.keys(require("@zebec-network/partners-card-sdk/server")).sort(), [
			"PartnerApi",
			"PartnerApiError",
			"PartnerSession",
		]);
		assert.equal(PartnerSession.prototype.purchaseCard, undefined);
	});
});
