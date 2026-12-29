const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const path = require("node:path");
const { createInterface } = require("node:readline/promises");
const { PartnerApiClient, PartnerAuth, ZebecCardClient } = require("../../dist");
const {
	env,
	loadPartnerConfig,
	requiredEnv,
	checkpointIdentity,
	readCheckpoint,
	writeCheckpoint,
} = require("./partnerOrders");

/** Asks for each field in the terminal. */
async function promptForFields(fields) {
	const terminal = createInterface({ input: process.stdin, output: process.stdout });
	try {
		const values = {};
		for (const field of fields) {
			values[field] = (await terminal.question(`${field}: `)).trim();
		}
		return values;
	} finally {
		terminal.close();
	}
}

async function signIn(config) {
	if (config.accessToken) return config.accessToken;
	const email = requiredEnv("PARTNER_USER_EMAIL");
	const auth = new PartnerAuth(config);
	let code = config.otpCode;
	if (!code) {
		const { maskedEmail } = await auth.sendOtp(email);
		if (!process.stdin.isTTY) {
			throw new Error(
				"A sandbox OTP was sent. Set PARTNER_OTP_CODE in .env and rerun this test, or provide PARTNER_ACCESS_TOKEN.",
			);
		}
		const label = `Code sent to ${maskedEmail ?? email}`;
		code = (await promptForFields([label]))[label];
	}
	return (await auth.verifyOtp(email, code)).accessToken;
}

/** Issuance requires a complete cardholder profile (docs: Partner API issuance, step 2). */
async function ensureCompleteProfile(api) {
	const profile = await api.getProfile();
	if (profile.isComplete) return;
	if (profile.isLocked)
		throw new Error("Profile is incomplete but locked by the issuer; partner edits are rejected");
	const missing = profile.missingFields || [];
	if (!process.stdin.isTTY) {
		throw new Error(
			`Profile is incomplete (missing: ${missing.join(", ")}). Complete it with PATCH /partner/v1/profile or rerun this test in a terminal.`,
		);
	}
	const updated = await api.updateProfile(await promptForFields(missing));
	assert.ok(
		updated.isComplete,
		`Profile is still missing: ${(updated.missingFields || []).join(", ")}`,
	);
}

/** Saves progress locally, so rerunning an interrupted test continues the same order. */
class FileOrderStore {
	constructor(token, origin, account) {
		const key = createHash("sha256")
			.update(JSON.stringify([...checkpointIdentity(token), origin, account.id, account.address]))
			.digest("hex");
		this.file = path.join(__dirname, "..", ".partner-orders.local", "client-" + key + ".json");
	}

	read() {
		return readCheckpoint(this.file) ?? {};
	}

	write(attempts) {
		writeCheckpoint(this.file, attempts);
	}

	async get(id) {
		return this.read()[id];
	}

	async set(id, attempt) {
		this.write({ ...this.read(), [id]: attempt });
	}

	async delete(id) {
		const { [id]: _removed, ...rest } = this.read();
		this.write(rest);
	}

	async list() {
		return Object.values(this.read());
	}
}

/** Issues a first card, or reloads PARTNER_CARD_ID when the customer already has cards. */
async function issueOrReload({ config, payer, usdc, assertFunded }) {
	const accessToken = await signIn(config);
	const api = new PartnerApiClient({ baseUrl: config.baseUrl, accessToken });
	const store = new FileOrderStore(accessToken, api.origin, await payer.getAccount());
	const client = new ZebecCardClient({ api, payer, store });
	const resumed = await client.resumePending();
	for (const result of resumed) {
		console.log(`Earlier attempt ${result.attemptId}: ${result.status}`);
		if (result.status === "error") throw result.error;
	}

	// A rerun that confirmed a previous payment must not initiate another purchase.
	if (resumed.some((result) => result.status === "confirmed")) return;

	const cards = await api.getCards();
	cards.forEach((card) => {
		console.log(
			`- ${card.id} (${card.programId}, ${card.currency})${
				card.capabilities?.canReload ? " [reloadable]" : ""
			}`,
		);
	});
	// Checked before reserving, since an unpayable intent blocks new ones until it expires.
	await assertFunded?.();
	const payment = {
		sourceToken: usdc,
		sourceAmount: config.sourceAmount,
		onQuote: (quote) => console.log(`Quote ${quote.quoteId}:`, quote.amount),
	};
	let order;
	if (cards.length) {
		assert.ok(config.cardId, "This customer already has cards; set PARTNER_CARD_ID to reload one");
		order = await client.reloadCard({ ...payment, cardId: config.cardId });
	} else {
		await ensureCompleteProfile(api);
		const programs = await client.getPrograms();
		const program = programs.find(({ programId, acceptedTokens }) =>
			config.programId
				? programId === config.programId
				: acceptedTokens.some((token) => payer.isSameToken(token.sourceTokenMint, usdc)),
		);
		assert.ok(program, "No matching card program is issuable to this customer on this chain");
		order = await client.createCard({ ...payment, programId: program.programId });
	}

	// Testnet orders are not fulfilled, so check that the order is accepted without waiting for it.
	const status = await api.getOrderStatus(order.statusUrl);
	assert.ok(!["FAILED", "CANCELED"].includes(status), `Order ${order.orderId} is ${status}`);
	console.log(`Confirmed ${order.operation} order ${order.orderId} with status ${status}`);
}

module.exports = { FileOrderStore, env, issueOrReload, loadPartnerConfig, requiredEnv };
