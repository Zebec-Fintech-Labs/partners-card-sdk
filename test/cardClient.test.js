const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { ethers } = require("ethers");
const { Keypair, VersionedTransaction } = require("@solana/web3.js");
const {
	ERC20__factory,
	MemoryOrderStore,
	PartnerApiClient,
	PartnerAuth,
	USDC_ADDRESS,
	ZEBEC_CARD_ADDRESS,
	ZebecCard__factory,
	ZebecCardClient,
	evmPayer,
	solanaPayer,
} = require("../dist");
const { signCardIntent } = require("./helpers/evmIntent");
const {
	accountInfo,
	authorize: authorizeSolana,
	blockhash,
	deriveConfigPda,
	encodeConfig,
	u64,
} = require("./helpers/solanaIntent");

const ORIGIN = "https://partner.example";
const reply = (status, body) => new Response(JSON.stringify(body), { status });

/** In-memory Partner API. `state.on[route]` overrides one route's response. */
function fakeApi({ chain, token, authorize, cards = [] }) {
	const state = { calls: [], on: {}, intents: {}, quotes: 0, profile: { isComplete: true } };
	const programId = "carbon-intl";
	const routes = {
		"GET profile": () => reply(200, { email: "holder@example.org", ...state.profile }),
		"GET cards": () => reply(200, { cards }),
		"GET programs": () =>
			reply(200, {
				programs: [
					{
						programId,
						currencies: ["USD"],
						acceptedTokens: [{ chain, sourceTokenMint: token, decimals: 6 }],
					},
					{ programId: "black-intl", currencies: ["USD"], acceptedTokens: [] },
				],
			}),
		"GET quote": (url) => {
			const quoteId = `quote-${++state.quotes}`;
			state.quote = {
				quoteId,
				programId,
				...(url.searchParams.has("cardId") ? { cardId: url.searchParams.get("cardId") } : {}),
				amount: { amount: 11.88, currencyCode: "USD" },
				tokenAmountAtomic: "12000000",
				payment: { method: "fee-authorization", chain, network: "TESTNET", tokenAddress: token },
				signingMessage: `Accept ${quoteId}`,
				...state.quotePatch,
			};
			return reply(200, state.quote);
		},
		"POST intent": async (url, body) => {
			const intentId = `00000000-0000-4000-8000-${String(state.quotes).padStart(12, "0")}`;
			state.intents[intentId] ??= {
				intentId,
				status: "PENDING",
				quote: state.quote,
				feeAuthorization: await authorize(intentId),
			};
			return reply(201, { intent: state.intents[intentId] });
		},
		"GET intent": (url) => {
			const intent = state.intents[url.pathname.split("/").pop()];
			return intent ? reply(200, intent) : reply(404, { message: "Not found" });
		},
		"POST confirm": () =>
			reply(200, { orderId: "order-1", statusUrl: "/partner/v1/order-status/order-1" }),
		"GET status": () => reply(200, { transactionStatus: "SUCCESS" }),
	};
	const routeOf = (method, path) => {
		if (path.endsWith("/profile")) return `${method} profile`;
		if (path.endsWith("/v1/cards")) return `${method} cards`;
		if (path.endsWith("/programs")) return `${method} programs`;
		if (path.endsWith("/quote")) return `${method} quote`;
		if (path.endsWith("/confirm")) return `${method} confirm`;
		if (path.includes("/order-status/")) return `${method} status`;
		return `${method} intent`;
	};
	state.fetch = async (url, { method, body, headers }) => {
		const route = routeOf(method, url.pathname);
		const parsed = body && JSON.parse(body);
		state.calls.push({ route, url, body: parsed, headers });
		const normal = () => routes[route](url, parsed);
		return state.on[route] ? state.on[route](normal) : normal();
	};
	state.count = (route) => state.calls.filter((call) => call.route === route).length;
	return state;
}

/** Runs an override for the first `times` calls, then the normal route. */
const first = (times, override) => (normal) => (times-- > 0 ? override(normal) : normal());

describe("ZebecCardClient", () => {
	const realFetch = globalThis.fetch;
	let api, store, client, payment;

	const connect = (payer) => {
		globalThis.fetch = api.fetch;
		store = new MemoryOrderStore();
		client = newClient(payer);
	};
	const newClient = (payer) =>
		new ZebecCardClient({
			api: new PartnerApiClient({ baseUrl: ORIGIN, accessToken: async () => "session" }),
			payer,
			store,
		});
	afterEach(() => {
		globalThis.fetch = realFetch;
	});

	describe("with an EVM wallet", () => {
		const chainId = 11155111;
		const usdc = USDC_ADDRESS[chainId];
		const proxy = ZEBEC_CARD_ADDRESS[chainId];
		const wallet = ethers.Wallet.createRandom();
		const authority = ethers.Wallet.createRandom();
		const txHash = ethers.id("payment");
		const cardConnect = ZebecCard__factory.connect;
		const tokenConnect = ERC20__factory.connect;
		let sent, send, receipt, payer;

		async function authorize(intentId) {
			const validUntil = Math.floor(Date.now() / 1000) + 300;
			const { signature } = await signCardIntent({
				authority,
				chainId,
				proxy,
				intentId,
				buyer: wallet.address,
				usdc,
				amount: 12000000n,
				feeAmount: 120000n,
				validUntil,
			});
			return {
				scheme: "EVM_CARD_INTENT_EIP712",
				messageLayout: "CARD_INTENT_V1",
				paymentKind: "DIRECT",
				intentId,
				chainId: String(chainId),
				contractAddress: proxy,
				userAddress: wallet.address,
				tokenAddress: usdc,
				usdcAddress: usdc,
				amountRaw: "12000000",
				feeAmountRaw: "120000",
				signatureData: { validUntil: String(validUntil), signature },
			};
		}

		beforeEach(() => {
			sent = 0;
			send = async () => ({ hash: txHash });
			receipt = async () => ({ status: 1 });
			const signer = {
				getAddress: async () => wallet.address,
				signMessage: (message) => wallet.signMessage(message),
				sendTransaction: async (transaction) => {
					sent++;
					return send(transaction);
				},
				provider: {
					getNetwork: async () => ({ chainId: BigInt(chainId) }),
					waitForTransaction: async () => receipt(),
				},
			};
			ZebecCard__factory.connect = (_address, runner) => ({
				cardConfigV2: async () => ({
					usdcAddress: usdc,
					revenueVault: wallet.address,
					cardVault: wallet.address,
					feeSigner: authority.address,
					paused: false,
				}),
				cardIntentPurchases: async () => ({ amount: 0n, purchasedAt: 0n }),
				executeCardIntent: async () => runner.sendTransaction({ to: proxy }),
			});
			ERC20__factory.connect = () => ({
				balanceOf: async () => 10n ** 12n,
				allowance: async () => 10n ** 12n,
			});
			api = fakeApi({
				chain: "ETHEREUM",
				token: usdc,
				authorize,
				cards: [
					{
						id: "card-1",
						programId: "carbon-intl",
						currency: "USD",
						capabilities: { canReload: true },
					},
				],
			});
			payer = evmPayer(signer);
			connect(payer);
			payment = { programId: "carbon-intl", sourceToken: usdc.toLowerCase(), sourceAmount: "12" };
		});
		afterEach(() => {
			ZebecCard__factory.connect = cardConnect;
			ERC20__factory.connect = tokenConnect;
		});

		it("creates a card and waits for issuance", async () => {
			const order = await client.createCard(payment);
			assert.equal(order.txHash, txHash);
			assert.equal(order.orderId, "order-1");
			assert.equal(sent, 1);
			const reservation = api.calls.find(({ route }) => route === "POST intent");
			assert.equal(
				ethers.verifyMessage("Accept quote-1", reservation.body.signature),
				wallet.address,
			);
			assert.equal(reservation.headers.Authorization, "Bearer session");
			const confirmation = api.calls.find(({ route }) => route === "POST confirm");
			assert.deepEqual(confirmation.body, { txHash });
			assert.deepEqual(await client.listPending(), []);
			await client.waitForOrder(order);
		});

		it("reloads the requested card", async () => {
			const { programId, ...reload } = payment;
			const order = await client.reloadCard({ ...reload, cardId: "card-1" });
			assert.equal(order.operation, "reload");
			assert.equal(order.cardId, "card-1");
			await assert.rejects(client.reloadCard({ ...reload, cardId: "other" }), /does not belong/);
		});

		it("offers only supported programs and rejects Black cards", async () => {
			assert.deepEqual(
				(await client.getPrograms()).map(({ programId }) => programId),
				["carbon-intl"],
			);
			await assert.rejects(client.createCard({ ...payment, programId: "black-intl" }), /Silver/);
		});

		it("requires a complete profile", async () => {
			api.profile = { isComplete: false, missingFields: ["city"] };
			await assert.rejects(client.createCard(payment), {
				name: "ProfileIncompleteError",
				missingFields: ["city"],
			});
		});

		it("rejects quotes that differ from the request before signing", async () => {
			for (const patch of [
				{ tokenAmountAtomic: "12000001" },
				{ payment: { method: "fee-authorization", chain: "BASE" } },
				{ programId: "silver-intl" },
				{ cardId: "someone-else" },
			]) {
				api.quotePatch = patch;
				await assert.rejects(client.createCard(payment), { name: "ValidationError" });
			}
			assert.equal(api.count("POST intent"), 0);
		});

		it("rejects a substituted quote before requesting a payment", async () => {
			api.on["POST intent"] = async (normal) => {
				const body = await (await normal()).json();
				body.intent.quote.quoteId = "different";
				return reply(201, body);
			};
			await assert.rejects(client.createCard(payment), /does not match the accepted quote/);
			assert.equal(sent, 0);
		});

		it("rejects an authorization above the approved amount", async () => {
			api.on["POST intent"] = async (normal) => {
				const body = await (await normal()).json();
				body.intent.feeAuthorization.amountRaw = "13000000";
				return reply(201, body);
			};
			await assert.rejects(client.createCard(payment), /does not match the accepted quote/);
			assert.equal(sent, 0);
		});

		it("requotes once when the quote expires during signing", async () => {
			const expired = () => reply(400, { message: "Fee quote quote-1 has expired" });
			api.on["POST intent"] = first(1, expired);
			await client.createCard(payment);
			assert.equal(api.quotes, 2);

			api.on["POST intent"] = expired;
			await assert.rejects(client.createCard(payment), { name: "PartnerApiError", status: 400 });
			assert.equal(api.quotes, 4);
			assert.equal(sent, 1);
		});

		it("recovers the same intent when the reservation response is lost", async () => {
			api.on["POST intent"] = first(1, async (normal) => {
				await normal();
				throw new TypeError("fetch failed");
			});
			await assert.rejects(client.createCard(payment), /fetch failed/);
			await client.createCard(payment);
			assert.equal(api.quotes, 1);
			assert.equal(Object.keys(api.intents).length, 1);
			assert.equal(sent, 1);
		});

		it("reports another open order instead of paying for it", async () => {
			api.on["POST intent"] = () => reply(409, { existingIntentId: "foreign" });
			api.intents.foreign = { intentId: "foreign", status: "PENDING", quote: { quoteId: "x" } };
			await assert.rejects(client.createCard(payment), {
				name: "UnfinishedOrderError",
				intentId: "foreign",
			});
			assert.equal(sent, 0);
		});

		it("retries confirmation, then resumes without paying again", async () => {
			api.on["POST confirm"] = first(3, () => reply(503, {}));
			await assert.rejects(client.createCard(payment), {
				name: "PaymentPendingConfirmationError",
				txHash,
			});
			assert.equal(api.count("POST confirm"), 3);
			// A new client sharing the store stands in for a restarted application.
			const [result] = await newClient(payer).resumePending();
			assert.equal(result.status, "confirmed");
			assert.equal(result.order.txHash, txHash);
			assert.equal(sent, 1);
			assert.deepEqual(await store.list(), []);
		});

		it("continues a paid order when the same request is repeated", async () => {
			receipt = async () => {
				throw new Error("timeout");
			};
			await assert.rejects(client.createCard(payment), {
				name: "PaymentPendingConfirmationError",
			});
			await assert.rejects(client.createCard({ ...payment, sourceAmount: "13" }), {
				name: "UnfinishedOrderError",
			});
			receipt = async () => ({ status: 1 });
			await client.createCard(payment);
			assert.equal(sent, 1);
		});

		it("never pays again while the first payment's outcome is unknown", async () => {
			send = async () => {
				throw new Error("connection reset");
			};
			let attemptId;
			await assert.rejects(client.createCard(payment), (error) => {
				attemptId = error.attemptId;
				return error.name === "PaymentOutcomeUnknownError";
			});
			await assert.rejects(client.createCard(payment), { name: "PaymentOutcomeUnknownError" });
			const [result] = await client.resumePending();
			assert.equal(result.error.name, "PaymentOutcomeUnknownError");
			assert.equal(sent, 1);
			const order = await client.resume(attemptId, { txHash });
			assert.equal(order.txHash, txHash);
		});

		it("reuses the intent after the user rejects the payment", async () => {
			send = async () => {
				throw ethers.makeError("rejected", "ACTION_REJECTED", { action: "sendTransaction" });
			};
			await assert.rejects(client.createCard(payment), { code: "ACTION_REJECTED" });
			assert.deepEqual(
				(await client.resumePending()).map(({ status }) => status),
				["unpaid"],
			);
			send = async () => ({ hash: txHash });
			await client.createCard(payment);
			assert.equal(api.quotes, 1);
		});

		it("allows another payment only after the first one failed on chain", async () => {
			receipt = async () => ({ status: 0 });
			await assert.rejects(client.createCard(payment), { name: "PaymentFailedError" });
			receipt = async () => ({ status: 1 });
			await client.createCard(payment);
			assert.equal(sent, 2);
			assert.equal(api.quotes, 1);
		});

		it("confirms even if the hash cannot be saved after broadcast", async () => {
			const set = store.set.bind(store);
			store.set = async (id, attempt) => {
				if (attempt.payment) throw new Error("disk full");
				return set(id, attempt);
			};
			assert.equal((await client.createCard(payment)).txHash, txHash);
		});

		it("blocks overlapping identical requests", async () => {
			const results = await Promise.allSettled([
				client.createCard(payment),
				client.createCard(payment),
			]);
			assert.deepEqual(results.map(({ status }) => status).sort(), ["fulfilled", "rejected"]);
			assert.equal(sent, 1);
		});

		it("tracks the card call through real ethers wallet and contract classes", async () => {
			ZebecCard__factory.connect = cardConnect;
			ERC20__factory.connect = tokenConnect;
			const card = ZebecCard__factory.createInterface();
			const erc20 = ERC20__factory.createInterface();
			const rawTransactions = [];
			let revert = false;
			const answer = (output) => {
				if (output.type === "tuple") return output.components.map(answer);
				if (output.name === "maxCardAmount") return 10n ** 12n;
				if (output.type === "address") return usdc;
				return output.type.startsWith("uint") ? 1n : "";
			};
			const call = (data) => {
				const contract = card.parseTransaction({ data }) ? card : erc20;
				const { fragment, name } = contract.parseTransaction({ data });
				const known = {
					cardConfigV2: [usdc, wallet.address, wallet.address, authority.address, false],
					cardIntentPurchases: [0n, 0n],
					balanceOf: [10n ** 12n],
					allowance: [10n ** 12n],
				};
				return contract.encodeFunctionResult(fragment, known[name] ?? fragment.outputs.map(answer));
			};
			class Provider extends ethers.JsonRpcProvider {
				async send(method, [parameter]) {
					if (method === "eth_call") return call(parameter.data);
					if (method === "eth_blockNumber") return "0x1";
					if (method === "eth_getTransactionCount") return "0x0";
					if (method === "eth_estimateGas") {
						if (revert) throw ethers.makeError("reverted", "CALL_EXCEPTION", {});
						return "0x5208";
					}
					if (method === "eth_sendRawTransaction") {
						rawTransactions.push(ethers.Transaction.from(parameter));
						return rawTransactions.at(-1).hash;
					}
					throw new Error(`Unexpected ${method}`);
				}
				async getFeeData() {
					return new ethers.FeeData(1n, 1n, 1n);
				}
			}
			const provider = new Provider("http://localhost:1", chainId, {
				staticNetwork: true,
				cacheTimeout: -1,
			});
			try {
				const realPayer = evmPayer(wallet.connect(provider));
				const events = [];
				const intentId = "00000000-0000-4000-8000-000000000001";
				const pay = async () =>
					realPayer.pay(
						{
							intentId,
							status: "PENDING",
							feeAuthorization: await authorize(intentId),
						},
						{
							starting: async () => events.push("starting"),
							notSent: async () => events.push("notSent"),
							submitted: async (submitted) => events.push(submitted.txHash),
						},
					);
				const submitted = await pay();
				assert.equal(submitted.txHash, rawTransactions[0].hash);
				assert.equal(card.parseTransaction(rawTransactions[0]).name, "executeCardIntent");
				assert.deepEqual(events.splice(0), ["starting", submitted.txHash]);

				revert = true;
				await assert.rejects(pay(), { code: "CALL_EXCEPTION" });
				assert.deepEqual(events, ["starting", "notSent"]);
				assert.equal(rawTransactions.length, 1);
			} finally {
				provider.destroy();
			}
		});

		it("reports orders that were not fulfilled", async () => {
			const order = await client.createCard(payment);
			api.on["GET status"] = () => reply(200, { transactionStatus: "FAILED" });
			await assert.rejects(client.waitForOrder(order), {
				name: "CardOrderFailedError",
				status: "FAILED",
			});
		});
	});

	describe("with a Solana wallet", () => {
		const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
		const buyer = Keypair.fromSeed(
			privateKey.export({ format: "der", type: "pkcs8" }).subarray(-32),
		);
		const usdc = Keypair.generate().publicKey;
		let broadcasts, executeError, status, live;

		beforeEach(async () => {
			broadcasts = 0;
			executeError = undefined;
			status = { confirmationStatus: "finalized", err: null };
			live = true;
			api = fakeApi({
				chain: "SOLANA",
				token: usdc.toBase58(),
				authorize: async (intentId) => ({
					intentId,
					paymentKind: "DIRECT",
					signatureData: authorizeSolana({
						user: buyer.publicKey,
						intentId,
						data: Buffer.concat([usdc.toBuffer(), u64(12000000)]),
					}),
				}),
			});
			const configData = await encodeConfig({
				usdcMint: usdc,
				revenueVault: Keypair.generate().publicKey,
				cardVault: Keypair.generate().publicKey,
				feeSigner: Keypair.generate().publicKey,
				paused: false,
			});
			connect(
				solanaPayer({
					network: "devnet",
					pollIntervalMs: 1,
					timeoutMs: 50,
					connection: {
						getLatestBlockhash: async () => ({
							blockhash: blockhash(),
							lastValidBlockHeight: 100,
						}),
						getAccountInfoAndContext: async (address) => {
							assert.ok(address.equals(deriveConfigPda()));
							return { context: { slot: 1 }, value: accountInfo(configData) };
						},
						sendRawTransaction: async (raw) => {
							broadcasts++;
							if (executeError) throw executeError;
							const transaction = VersionedTransaction.deserialize(raw);
							return ethers.encodeBase58(transaction.signatures[0]);
						},
						confirmTransaction: async () => ({ value: { err: null } }),
						isBlockhashValid: async () => ({ value: live }),
						getSignatureStatuses: async () => ({ value: [status] }),
					},
					wallet: {
						publicKey: buyer.publicKey,
						signMessage: async (message) => crypto.sign(null, message, privateKey),
						signTransaction: async (transaction) => {
							transaction.sign([buyer]);
							return transaction;
						},
						signAllTransactions: async (transactions) => {
							for (const transaction of transactions) transaction.sign([buyer]);
							return transactions;
						},
					},
				}),
			);
			payment = {
				programId: "carbon-intl",
				sourceToken: usdc.toBase58(),
				sourceAmount: "12",
			};
		});

		it("creates a card and confirms with only the transaction hash", async () => {
			const order = await client.createCard(payment);
			const reservation = api.calls.find(({ route }) => route === "POST intent");
			assert.ok(
				crypto.verify(
					null,
					Buffer.from("Accept quote-1"),
					publicKey,
					Buffer.from(reservation.body.signature, "base64"),
				),
			);
			const confirmation = api.calls.find(({ route }) => route === "POST confirm");
			assert.deepEqual(confirmation.body, { txHash: order.txHash });
		});

		it("does not broadcast if the signature cannot be saved", async () => {
			const set = store.set.bind(store);
			store.set = async (id, attempt) => {
				if (attempt.payment) throw new Error("disk full");
				return set(id, attempt);
			};
			await assert.rejects(client.createCard(payment), /disk full/);
			assert.equal(broadcasts, 0);
		});

		it("checks the chain when sending reports an error after signing", async () => {
			executeError = new Error("confirmation timed out");
			await client.createCard(payment);
			assert.equal(broadcasts, 1);
		});

		it("does not pay again while a signed transaction may still land", async () => {
			status = null;
			await assert.rejects(client.createCard(payment), {
				name: "PaymentPendingConfirmationError",
			});
			await assert.rejects(client.createCard(payment), {
				name: "PaymentPendingConfirmationError",
			});
			assert.equal(broadcasts, 1);
			live = false;
			await assert.rejects(client.createCard(payment), { name: "PaymentFailedError" });
			status = { confirmationStatus: "finalized", err: null };
			await client.createCard(payment);
			assert.equal(broadcasts, 2);
		});
	});
});

describe("Partner API access", () => {
	const realFetch = globalThis.fetch;
	afterEach(() => {
		globalThis.fetch = realFetch;
	});

	it("discovers Binance with the Partner API identifier for both chain IDs", async () => {
		for (const chainId of [56n, 97n]) {
			const payer = evmPayer({
				provider: { getNetwork: async () => ({ chainId }) },
				getAddress: async () => ethers.ZeroAddress,
			});
			assert.equal((await payer.getAccount()).sourceChain, "BINANCE");
		}
	});

	it("signs one-time code requests", async () => {
		let request;
		globalThis.fetch = async (url, options) => {
			request = { url, ...options };
			return reply(200, { accessToken: "session" });
		};
		const auth = new PartnerAuth({ baseUrl: ORIGIN, keyId: "key", secret: "secret" });
		await auth.verifyOtp("holder@example.org", "123456");
		assert.equal(request.redirect, "error");
		assert.equal(request.cache, "no-store");
		const hash = crypto.createHash("sha256").update(request.body).digest("hex");
		const message = [request.headers["X-Timestamp"], "POST", request.url.pathname, hash].join("\n");
		assert.equal(
			request.headers["X-Signature"],
			crypto.createHmac("sha256", "secret").update(message).digest("hex"),
		);
	});

	it("does not send the session to another origin or over plain HTTP", async () => {
		globalThis.fetch = async () => assert.fail("Request was sent");
		const api = new PartnerApiClient({ baseUrl: ORIGIN, accessToken: "session" });
		await assert.rejects(api.getOrderStatus("https://evil.example/status"), /another origin/);
		assert.throws(
			() => new PartnerApiClient({ baseUrl: "http://partner.example", accessToken: "session" }),
			/HTTPS/,
		);
	});
});
