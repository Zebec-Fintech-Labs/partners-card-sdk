const assert = require("node:assert/strict");
const { PartnerSession } = require("@zebec-network/partners-card-sdk/server");
const fs = require("node:fs");
const path = require("node:path");

const root = "/partner/v1/orders/create";
const baseUrl = "https://sandbox.example.org";
const programId = "silver";
const config = { baseUrl, sourceChain: "ETHEREUM", sourceAmount: "10" };

function session(sub, partnerId = "partner", iat = 1) {
	const claims = { sub, partnerId, platformId: "platform", scope: "partner-delegated", iat };
	return `header.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.signature`;
}

function scenario(intentId, { chainId = 1, interrupt = false, txHash = `tx-${intentId}` } = {}) {
	const requests = [];
	const intent = { intentId, status: "PENDING", feeAuthorization: {} };
	const api = {
		async request(url, { body } = {}) {
			requests.push(url);
			if (url === "/partner/v1/cards") return { cards: [] };
			if (url === "/partner/v1/profile") return { isComplete: true };
			if (url.startsWith(`${root}/programs?`))
				return {
					programs: [
						{ programId, acceptedTokens: [{ chain: "ETHEREUM", sourceTokenMint: "usdc" }] },
					],
				};
			if (url.startsWith(`${root}/quote?`))
				return {
					programId,
					payment: { method: "fee-authorization" },
					quoteId: "quote",
					signingMessage: "sign",
				};
			if (url === root || url === `${root}/${intentId}`) return intent;
			if (url === `${root}/${intentId}/confirm`) {
				assert.deepEqual(JSON.parse(body), { txHash });
				return { orderId: "order", statusUrl: "/order" };
			}
			if (url === "/partner/v1/order-status/order") return { transactionStatus: "PENDING" };
			throw Object.assign(new Error("Intent not found"), { status: 404 });
		},
	};
	let payments = 0;
	const chain = {
		id: chainId,
		address: "wallet",
		isUsdc: () => true,
		signMessage: async () => "wallet-signature",
		pay: async (_intent, save) => {
			payments++;
			save({ txHash });
		},
		waitForPayment: async (attempt) => {
			assert.equal(attempt.txHash, txHash);
			if (interrupt) throw new Error("Interrupted after submission");
			return { txHash: attempt.txHash };
		},
	};
	const client = new PartnerSession({
		origin: baseUrl,
		accessToken: "test",
		fetch: async (url, options) =>
			Response.json(await api.request(url.slice(baseUrl.length), options)),
	});
	return { session: client, chain, config, requests, payments: () => payments };
}

describe("Partner integration order checkpoints", () => {
	let directory, issueOrReload;

	beforeEach(() => {
		// Run the integration helper with its normal relative checkpoint paths in a clean sandbox.
		directory = fs.mkdtempSync(path.join(__dirname, ".partner-orders-test-"));
		const helper = path.join(directory, "helpers", "partnerOrders.js");
		fs.mkdirSync(path.dirname(helper));
		fs.copyFileSync(require.resolve("./helpers/partnerOrders"), helper);
		({ issueOrReload } = require(helper));
	});
	afterEach(() => fs.rmSync(directory, { recursive: true, force: true }));

	it("isolates shared-wallet customers and partners and resumes across token rotation", async () => {
		const first = scenario("first", { interrupt: true });
		await assert.rejects(issueOrReload({ ...first, token: session("first") }), /Interrupted/);
		for (const [customer, partner] of [
			["second", "partner"],
			["first", "other-partner"],
		]) {
			const other = scenario("other");
			await issueOrReload({ ...other, token: session(customer, partner) });
			assert.equal(other.requests.includes(`${root}/first`), false);
			assert.equal(other.payments(), 1);
		}
		const resumed = scenario("first");
		await issueOrReload({ ...resumed, token: session("first", "partner", 2) });
		assert.ok(resumed.requests.includes(`${root}/first/confirm`));
		assert.equal(resumed.payments(), 0);
	});

	it("preserves submitted transactions for concurrent runs on different chains", async () => {
		const token = session("customer");
		const chains = [1, "solana-devnet"];
		await Promise.all(
			chains.map((chainId) => {
				const run = scenario(String(chainId), { chainId, interrupt: true });
				return assert.rejects(issueOrReload({ ...run, token }), /Interrupted/);
			}),
		);
		assert.equal(fs.readdirSync(path.join(directory, ".partner-orders.local")).length, 2);
		await Promise.all(
			chains.map(async (chainId) => {
				const run = scenario(String(chainId), { chainId });
				await issueOrReload({ ...run, token });
				assert.equal(run.payments(), 0);
			}),
		);
	});

	it("imports a legacy transaction only after the API confirms ownership, and only once", async () => {
		const oldKey = [baseUrl, 1, "wallet", "create", programId, "new"].join("|");
		const legacy = { [oldKey]: { intentId: "legacy", txHash: "old-tx" } };
		fs.writeFileSync(path.join(directory, ".partner-orders.local.json"), JSON.stringify(legacy));
		const other = scenario("other");
		await issueOrReload({ ...other, token: session("other") });
		assert.equal(other.payments(), 1);

		const owner = session("owner");
		const resumed = scenario("legacy", { txHash: "old-tx" });
		await issueOrReload({ ...resumed, token: owner });
		assert.ok(resumed.requests.includes(`${root}/legacy/confirm`));
		assert.equal(resumed.payments(), 0);

		const next = scenario("next");
		await issueOrReload({ ...next, token: owner });
		assert.equal(next.requests.includes(`${root}/legacy`), false);
		assert.equal(next.payments(), 1);
	});
});
