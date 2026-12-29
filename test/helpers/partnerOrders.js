const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createInterface } = require("node:readline/promises");
const { PartnerApiClient, PartnerAuth, ZebecCardClient } = require("../../dist");
require("dotenv").config({ quiet: true });

function env(...names) {
	for (const name of names) {
		if (process.env[name]) return process.env[name];
	}
}

function requiredEnv(...names) {
	const value = env(...names);
	if (!value) throw new Error(`Missing ${names.join(" or ")} in .env`);
	return value;
}

/** Settings shared by every chain. */
function loadPartnerConfig() {
	const baseUrl = new URL(
		requiredEnv("PARTNER_API_ORIGIN", "BACKEND_API_BASE_URL", "API_BASE_URL"),
	);
	assert.equal(baseUrl.protocol, "https:", "Partner API must use HTTPS");
	assert.ok(
		baseUrl.pathname === "/" && !baseUrl.search && !baseUrl.hash,
		"PARTNER_API_ORIGIN must be the assigned API origin without a path",
	);
	const sourceAmount = requiredEnv("SOURCE_AMOUNT");
	assert.match(sourceAmount, /^(?:0|[1-9]\d*)(?:\.\d+)?$/, "Invalid SOURCE_AMOUNT");
	assert.ok(Number(sourceAmount) > 0, "SOURCE_AMOUNT must be greater than zero");
	return {
		baseUrl: baseUrl.origin,
		keyId: requiredEnv("PARTNER_KEY_ID", "API_KEY"),
		secret: requiredEnv("PARTNER_SECRET", "ENCRYPTION_KEY"),
		accessToken: env("PARTNER_ACCESS_TOKEN"),
		otpCode: env("PARTNER_OTP_CODE"),
		cardId: env("PARTNER_CARD_ID", "CARD_ID") || "",
		/** Optional: card program to issue when the customer has no cards yet. */
		programId: env("PARTNER_PROGRAM_ID") || "",
		sourceAmount,
	};
}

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
	constructor(file = path.join(__dirname, "..", ".partner-orders.local.json")) {
		this.file = file;
	}

	read() {
		try {
			return JSON.parse(fs.readFileSync(this.file, "utf8"));
		} catch (error) {
			if (error.code === "ENOENT") return {};
			throw error;
		}
	}

	write(attempts) {
		fs.writeFileSync(this.file, `${JSON.stringify(attempts, null, "\t")}\n`, { mode: 0o600 });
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
	const client = new ZebecCardClient({ api, payer, store: new FileOrderStore() });
	for (const result of await client.resumePending()) {
		console.log(`Earlier attempt ${result.attemptId}: ${result.status}`);
		if (result.status === "error") throw result.error;
	}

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

module.exports = { env, issueOrReload, loadPartnerConfig, requiredEnv };
