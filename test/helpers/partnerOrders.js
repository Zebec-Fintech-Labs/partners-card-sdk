const assert = require("node:assert/strict");
const { createHash, createHmac, randomUUID } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { createInterface } = require("node:readline/promises");
const { setTimeout: delay } = require("node:timers/promises");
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
		email: env("PARTNER_USER_EMAIL"),
		otpCode: env("PARTNER_OTP_CODE"),
		cardId: env("PARTNER_CARD_ID", "CARD_ID") || "",
		/** Optional: card program to issue when the customer has no cards yet. */
		programId: env("PARTNER_PROGRAM_ID") || "",
		sourceAmount,
	};
}

class PartnerApi {
	constructor(config) {
		this.config = config;
	}

	async request(path, { method = "GET", token, body, headers = {} } = {}) {
		const url = new URL(path, `${this.config.baseUrl}/`);
		assert.equal(url.origin, this.config.baseUrl, "Refusing to send credentials to another origin");
		const response = await fetch(url, {
			method,
			headers: {
				...(body !== undefined ? { "Content-Type": "application/json" } : {}),
				...(token ? { Authorization: `Bearer ${token}` } : {}),
				...headers,
			},
			body,
		});
		const text = await response.text();
		let payload;
		if (text) {
			try {
				payload = JSON.parse(text);
			} catch {
				payload = undefined;
			}
		}
		if (!response.ok) {
			const correlationId = response.headers.get("X-Correlation-Id") || "unavailable";
			const message = Array.isArray(payload?.message)
				? payload.message.join("; ")
				: payload?.message;
			const error = new Error(
				`${method} ${url.pathname} returned HTTP ${response.status} (reference ${correlationId})${message ? `: ${message}` : ""}`,
			);
			error.status = response.status;
			error.payload = payload;
			throw error;
		}
		return payload;
	}

	signedPost(path, payload) {
		const body = JSON.stringify(payload);
		const timestamp = String(Date.now());
		const bodyHash = createHash("sha256").update(body, "utf8").digest("hex");
		const message = [timestamp, "POST", path, bodyHash].join("\n");
		const signature = createHmac("sha256", this.config.secret)
			.update(message, "utf8")
			.digest("hex");
		return this.request(path, {
			method: "POST",
			body,
			headers: {
				"X-Partner-Key": this.config.keyId,
				"X-Timestamp": timestamp,
				"X-Nonce": randomUUID(),
				"X-Signature": signature,
			},
		});
	}

	async signIn() {
		if (this.config.accessToken) return this.config.accessToken;
		const email = requiredEnv("PARTNER_USER_EMAIL");
		let code = this.config.otpCode;
		if (!code) {
			const delivery = await this.signedPost("/partner/v1/auth/otp/send", { email });
			if (!process.stdin.isTTY) {
				throw new Error(
					"A sandbox OTP was sent. Set PARTNER_OTP_CODE in .env and rerun this test, or provide PARTNER_ACCESS_TOKEN.",
				);
			}
			const terminal = createInterface({ input: process.stdin, output: process.stdout });
			try {
				code = (await terminal.question(`Code sent to ${delivery.maskedEmail}: `)).trim();
			} finally {
				terminal.close();
			}
		}
		const session = await this.signedPost("/partner/v1/auth/otp/verify", { email, code });
		assert.ok(session?.accessToken, "OTP verification did not return an access token");
		return session.accessToken;
	}
}

const directUsdcToken = (program, chain) =>
	program.acceptedTokens?.find((candidate) => chain.isUsdc(candidate.sourceTokenMint));

async function promptForFields(fields) {
	const terminal = createInterface({ input: process.stdin, output: process.stdout });
	try {
		const values = {};
		for (const field of fields) {
			values[field] = (await terminal.question(`Sandbox cardholder ${field}: `)).trim();
		}
		return values;
	} finally {
		terminal.close();
	}
}

/** Issuance requires a complete cardholder profile (docs: Partner API issuance, step 2). */
async function ensureCompleteProfile(api, token) {
	let profile = await api.request("/partner/v1/profile", { token });
	if (profile?.isComplete) return profile;
	if (profile?.isLocked)
		throw new Error("Profile is incomplete but locked by the issuer; partner edits are rejected");
	const missing = profile?.missingFields || [];
	if (!process.stdin.isTTY) {
		throw new Error(
			`Profile is incomplete (missing: ${missing.join(", ")}). Complete it with PATCH /partner/v1/profile or rerun this test in a terminal.`,
		);
	}
	profile = await api.request("/partner/v1/profile", {
		method: "PATCH",
		token,
		body: JSON.stringify(await promptForFields(missing)),
	});
	assert.ok(
		profile?.isComplete,
		`Profile is still missing: ${(profile?.missingFields || []).join(", ")}`,
	);
	return profile;
}

/**
 * Progress of each order is saved locally so an interrupted run resumes the same intent instead of
 * reserving another one (the API answers HTTP 409 while an intent for the program is still pending)
 * or paying twice. See docs.zebec.io partner-api/integration-operations "Resume an interrupted top-up".
 */
const ATTEMPTS_FILE = path.join(__dirname, "..", ".partner-orders.local.json");

function readAttempts() {
	try {
		return JSON.parse(fs.readFileSync(ATTEMPTS_FILE, "utf8"));
	} catch (error) {
		if (error.code === "ENOENT") return {};
		throw error;
	}
}

function writeAttempt(key, attempt) {
	const attempts = readAttempts();
	if (attempt) attempts[key] = attempt;
	else delete attempts[key];
	fs.writeFileSync(ATTEMPTS_FILE, `${JSON.stringify(attempts, null, "\t")}\n`, { mode: 0o600 });
}

const unwrapIntent = (payload) =>
	payload?.intent || payload?.data?.intent || payload?.data || payload;
const intentIdFrom = (payload) =>
	payload?.intentId ||
	payload?.existingIntentId ||
	payload?.intent?.intentId ||
	payload?.data?.intentId ||
	payload?.data?.intent?.intentId;

const transactionStatusOf = (status) =>
	status?.transactionStatus || status?.order?.transactionStatus || status?.data?.transactionStatus;

/**
 * The API allows one Carbon creation per customer and program at a time, on any chain. Stop before
 * quoting if a run on another chain already paid for one that is not finished.
 */
async function assertNoOtherOrder({ api, token, config, operation, programId, key }) {
	if (operation !== "create" || !programId.split("-").includes("carbon")) return;
	for (const [otherKey, other] of Object.entries(readAttempts())) {
		const [baseUrl, chainId, , otherOperation, otherProgram] = otherKey.split("|");
		if (
			otherKey === key ||
			baseUrl !== config.baseUrl ||
			otherOperation !== operation ||
			otherProgram !== programId ||
			!other.statusUrl
		)
			continue;
		let status;
		try {
			status = transactionStatusOf(await api.request(other.statusUrl, { token }));
		} catch (error) {
			// The saved order belongs to another sandbox customer.
			if ([403, 404].includes(error.status)) continue;
			throw error;
		}
		if (status === "SUCCESS") continue;
		assert.fail(
			`Order ${other.orderId} on chain ${chainId} already paid for a ${programId} card and is ${status}. ` +
				"Finish it by rerunning that chain's test (it will not pay again), or have Zebec resolve it. " +
				"To test this chain meanwhile, use another PARTNER_USER_EMAIL.",
		);
	}
}

/**
 * Quote → sign → reserve → pay → confirm → poll for /partner/v1/orders/{create|reload}, resuming a
 * saved attempt for the same customer wallet, program and card when one exists.
 *
 * `chain` supplies the wallet: `id`, `address`, `isUsdc(mint)`, `signMessage(message)`, an optional
 * `assertFunded()`, `pay(intent, save)` which must save `txHash`, and `waitForPayment(attempt)` which
 * resolves to the confirmation body, or to undefined if the transaction failed.
 */
async function runOrder({ api, token, chain, config, operation, programId, cardId, query, label }) {
	const root = `/partner/v1/orders/${operation}`;
	const key = [config.baseUrl, chain.id, chain.address, operation, programId, cardId || "new"].join(
		"|",
	);
	let attempt = readAttempts()[key] || (config.intentId ? { intentId: config.intentId } : {});
	const save = (patch) => {
		attempt = { ...attempt, ...patch, updatedAt: new Date().toISOString() };
		writeAttempt(key, attempt);
	};
	const readIntent = async (intentId) =>
		unwrapIntent(await api.request(`${root}/${encodeURIComponent(intentId)}`, { token }));

	let intent;
	if (attempt.intentId) {
		console.log(`Resuming ${operation} intent ${attempt.intentId}`);
		intent = await readIntent(attempt.intentId);
		const payable = intent?.status === "PENDING" && intent?.feeAuthorization;
		if (!payable && !intent?.orderId && !intent?.txHash && !attempt.txHash) {
			console.log(`Discarding unpaid intent ${attempt.intentId} with status ${intent?.status}`);
			attempt = {};
			writeAttempt(key, null);
			intent = undefined;
		}
	}

	if (!intent) await assertNoOtherOrder({ api, token, config, operation, programId, key });

	if (!intent && attempt.quoteId && attempt.signature) {
		// The reservation response was lost: the same quote and signature recover the same intent.
		try {
			intent = unwrapIntent(
				await api.request(root, {
					method: "POST",
					token,
					body: JSON.stringify({ quoteId: attempt.quoteId, signature: attempt.signature }),
				}),
			);
			save({ intentId: intent.intentId, quoteId: undefined, signature: undefined });
			console.log(`Recovered ${operation} intent ${intent.intentId} from quote ${attempt.quoteId}`);
		} catch (error) {
			if (![400, 409, 410].includes(error.status)) throw error;
			const existingId = error.status === 409 && intentIdFrom(error.payload);
			intent = existingId ? await readIntent(existingId) : undefined;
			// The saved quote was not the one accepted for an already pending intent.
			if (intent)
				save({ intentId: existingId, quoteId: undefined, signature: undefined, quote: undefined });
		}
	}

	if (!intent) {
		await chain.assertFunded?.();
		const quote = await api.request(`${root}/quote?${query}`, { token });
		assert.equal(quote?.programId, programId, "Quote targets a different program");
		if (cardId) assert.equal(quote?.cardId, cardId, "Quote targets a different card");
		assert.equal(quote?.payment?.method, "fee-authorization");
		assert.ok(quote?.quoteId, "Quote is missing quoteId");
		assert.equal(typeof quote?.signingMessage, "string", "Quote is missing signingMessage");

		const signature = await chain.signMessage(quote.signingMessage);
		save({ quoteId: quote.quoteId, signature, quote });
		try {
			const reservation = await api.request(root, {
				method: "POST",
				token,
				body: JSON.stringify({ quoteId: quote.quoteId, signature }),
			});
			console.log("Reservation:", reservation);
			intent = unwrapIntent(reservation);
		} catch (error) {
			const existingId = error.status === 409 && intentIdFrom(error.payload);
			if (!existingId) {
				if (error.status === 409)
					error.message +=
						`. Another ${operation} intent or order, possibly on another chain, is still open for this customer. ` +
						"If it is an unpaid intent, set PARTNER_INTENT_ID (SOLANA_PARTNER_INTENT_ID on Solana) to that intent ID to resume it, or wait for the intent to expire and rerun.";
				throw error;
			}
			console.log(`Resuming already pending ${operation} intent ${existingId}`);
			intent = await readIntent(existingId);
			// The new quote was not the one accepted for this intent.
			save({ quote: undefined });
		}
		assert.ok(intent?.intentId, "Reservation did not return an intentId");
		save({ intentId: intent.intentId, quoteId: undefined, signature: undefined });
		console.log(`Reserved ${operation} intent ${intent.intentId}`);
	}
	// Recovered intents may omit the accepted quote, which identifies the program and currency.
	intent = { ...intent, quote: intent.quote || attempt.quote };
	if (intent.cardProgram)
		assert.equal(intent.cardProgram, programId, "Intent targets a different program");

	let { orderId, statusUrl } = attempt;
	orderId ||= intent.orderId;
	statusUrl ||= intent.statusUrl;
	if (!statusUrl) {
		if (!attempt.txHash && intent.txHash) save({ txHash: intent.txHash });
		if (!attempt.txHash && orderId)
			throw new Error(
				`Intent ${intent.intentId} already has order ${orderId} but no transaction hash to recover its status URL`,
			);
		if (!attempt.txHash) {
			assert.equal(intent.status, "PENDING", `Intent ${intent.intentId} is not payable`);
			console.log("Intent:", intent);
			try {
				await chain.pay(intent, save);
			} catch (error) {
				error.message += ` (intent ${intent.intentId}; if it can no longer be paid, wait for it to expire and rerun)`;
				throw error;
			}
			console.log(
				`Submitted intent ${intent.intentId} with purchase transaction ${attempt.txHash}`,
			);
		}
		const confirmationBody = await chain.waitForPayment(attempt);
		if (!confirmationBody) {
			const { txHash } = attempt;
			save({ txHash: undefined });
			assert.fail(`The card purchase transaction ${txHash} failed`);
		}

		// Confirmation is idempotent for the same intent and transaction.
		const confirmation = await api.request(
			`${root}/${encodeURIComponent(intent.intentId)}/confirm`,
			{
				method: "POST",
				token,
				body: JSON.stringify(confirmationBody),
			},
		);
		assert.ok(confirmation?.orderId, "Confirmation did not return an orderId");
		assert.ok(confirmation?.statusUrl, "Confirmation did not return a statusUrl");
		({ orderId, statusUrl } = confirmation);
		save({ orderId, statusUrl });
	}
	console.log(`Confirmed order ${orderId}; waiting for fulfillment`);

	// FAILED/CANCELED keeps the saved attempt so a rerun never pays again before reconciliation.
	const status = await waitForOrder({ api, token, statusUrl, orderId, label });
	writeAttempt(key, null);
	return status;
}

/** Poll the order statusUrl until it reaches SUCCESS; returns the final status payload. */
async function waitForOrder({ api, token, statusUrl, orderId, label }) {
	const deadline = Date.now() + 8 * 60 * 1000;
	let transactionStatus;
	while (Date.now() < deadline) {
		const status = await api.request(statusUrl, { token });
		transactionStatus = transactionStatusOf(status);
		if (transactionStatus === "SUCCESS") return status;
		assert.notEqual(transactionStatus, "FAILED", `The sandbox ${label} failed`);
		assert.notEqual(transactionStatus, "CANCELED", `The sandbox ${label} was canceled`);
		await delay(5000);
	}
	assert.fail(`Timed out waiting for order ${orderId}; last status: ${transactionStatus}`);
}

/** First-card flow: /partner/v1/orders/create (docs.zebec.io partner-api/issuance). */
async function issueCard({ api, token, chain, config }) {
	await ensureCompleteProfile(api, token);

	const discovery = await api.request(
		`/partner/v1/orders/create/programs?sourceChain=${encodeURIComponent(config.sourceChain)}`,
		{ token },
	);
	const programs = discovery?.programs || [];
	console.log(`Issuable programs on ${config.sourceChain}:`);
	programs.forEach((candidate) => {
		console.log(
			`- ${candidate.programId} (${candidate.displayName || "unnamed"}, ${(candidate.currencies || []).join("/")})`,
		);
	});
	assert.ok(
		programs.length,
		`No card program is issuable to this customer on ${config.sourceChain}`,
	);

	const program = config.programId
		? programs.find((candidate) => candidate.programId === config.programId)
		: programs.find((candidate) => directUsdcToken(candidate, chain));
	assert.ok(
		program,
		config.programId
			? `PARTNER_PROGRAM_ID ${config.programId} is not issuable to this customer on ${config.sourceChain}`
			: "No issuable program accepts direct USDC on the selected chain",
	);
	const sourceToken = directUsdcToken(program, chain);
	assert.ok(sourceToken, `Direct USDC issuance is not available for ${program.programId}`);
	console.log(`Issuing a new ${program.programId} card`);

	const query = new URLSearchParams({
		programId: program.programId,
		sourceChain: sourceToken.chain,
		sourceTokenMint: sourceToken.sourceTokenMint,
		sourceAmount: config.sourceAmount,
		buyerAddress: chain.address,
	});
	const status = await runOrder({
		api,
		token,
		chain,
		config,
		operation: "create",
		programId: program.programId,
		query,
		label: "card issuance",
	});

	const cardId = status?.cardId || status?.order?.cardId || status?.data?.cardId;
	const card = cardId
		? await api.request(`/partner/v1/cards/${encodeURIComponent(cardId)}`, { token })
		: (await api.request("/partner/v1/cards", { token }))?.cards?.find(
				(candidate) => candidate.programId === program.programId,
			);
	const issued = card?.card || card?.data || card;
	assert.ok(issued?.id, "The issued card is not visible to the customer");
	assert.equal(issued.programId, program.programId, "Issued card has a different program");
	console.log(
		`Issued card ${issued.id} (${issued.programId}, ${issued.currency}); the customer activates it from the email sent to their verified address`,
	);
}

/** Reload flow: /partner/v1/orders/reload for an existing reloadable card. */
async function reloadCard({ api, token, chain, config, cards }) {
	const card = cards.find((candidate) => candidate.id === config.cardId);
	assert.ok(card, "PARTNER_CARD_ID does not belong to the signed-in sandbox customer");
	assert.equal(card.capabilities?.canReload, true, "The selected card is not reloadable");

	const discovery = await api.request(
		`/partner/v1/orders/reload/programs?sourceChain=${encodeURIComponent(config.sourceChain)}`,
		{ token },
	);
	const program = discovery?.programs?.find(
		(candidate) =>
			candidate.programId === card.programId && candidate.currencies.includes(card.currency),
	);
	assert.ok(program, "The card program and currency are not available on the selected chain");
	const sourceToken = directUsdcToken(program, chain);
	assert.ok(sourceToken, "Direct USDC reload is not available for this card and chain");
	const query = new URLSearchParams({
		cardId: card.id,
		programId: program.programId,
		sourceChain: sourceToken.chain,
		sourceTokenMint: sourceToken.sourceTokenMint,
		sourceAmount: config.sourceAmount,
		buyerAddress: chain.address,
	});
	await runOrder({
		api,
		token,
		chain,
		config,
		operation: "reload",
		programId: program.programId,
		cardId: card.id,
		query,
		label: "reload",
	});
}

/** Issue a first card, or reload the selected card when the customer already has cards. */
async function issueOrReload({ api, token, chain, config }) {
	const cardResponse = await api.request("/partner/v1/cards", { token });
	const cards = cardResponse?.cards || [];
	console.log(`Found ${cards.length} cards for this sandbox customer`);
	cards.forEach((card) => {
		console.log(
			`- ${card.id} (${card.programId}, ${card.currency})${
				card.capabilities?.canReload ? " [reloadable]" : ""
			}`,
		);
	});

	if (cards.length === 0) {
		await issueCard({ api, token, chain, config });
		return;
	}
	await reloadCard({ api, token, chain, config, cards });
}

module.exports = {
	PartnerApi,
	env,
	issueOrReload,
	loadPartnerConfig,
	requiredEnv,
};
