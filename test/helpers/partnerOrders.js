const assert = require("node:assert/strict");
const { createHash, randomUUID } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { createInterface } = require("node:readline/promises");
const { PartnerApi } = require("@zebec-network/partners-card-sdk/server");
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

async function signIn(config) {
	const api = new PartnerApi({
		origin: config.baseUrl,
		keyId: config.keyId,
		secret: config.secret,
	});
	if (config.accessToken)
		return { session: api.withSession(config.accessToken), token: config.accessToken };
	const email = requiredEnv("PARTNER_USER_EMAIL");
	let code = config.otpCode;
	if (!code) {
		const delivery = await api.sendOtp({ email });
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
	const { accessToken } = await api.verifyOtp({ email, code });
	assert.ok(accessToken, "OTP verification did not return an access token");
	return { session: api.withSession(accessToken), token: accessToken };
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
async function ensureCompleteProfile(session) {
	let profile = await session.getProfile();
	if (profile?.isComplete) return profile;
	if (profile?.isLocked)
		throw new Error("Profile is incomplete but locked by the issuer; partner edits are rejected");
	const missing = profile?.missingFields || [];
	if (!process.stdin.isTTY) {
		throw new Error(
			`Profile is incomplete (missing: ${missing.join(", ")}). Complete it with PATCH /partner/v1/profile or rerun this test in a terminal.`,
		);
	}
	profile = await session.updateProfile(await promptForFields(missing));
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
const ATTEMPTS_DIR = path.join(__dirname, "..", ".partner-orders.local");
const LEGACY_ATTEMPTS_FILE = `${ATTEMPTS_DIR}.json`;

function readCheckpoint(file) {
	try {
		return JSON.parse(fs.readFileSync(file, "utf8"));
	} catch (error) {
		if (error.code === "ENOENT") return undefined;
		throw error;
	}
}

function writeCheckpoint(file, attempt) {
	fs.mkdirSync(ATTEMPTS_DIR, { recursive: true, mode: 0o700 });
	const temporary = `${file}.${randomUUID()}.tmp`;
	try {
		fs.writeFileSync(temporary, `${JSON.stringify(attempt, null, "\t")}\n`, { mode: 0o600 });
		fs.renameSync(temporary, file);
	} finally {
		fs.rmSync(temporary, { force: true });
	}
}

function checkpointIdentity(token) {
	// The API already authenticated this session. These claims only partition local files.
	let claims;
	try {
		claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
	} catch {
		throw new Error("Expected a Partner API delegated access token for checkpoint recovery");
	}
	const identity = [claims?.partnerId, claims?.platformId, claims?.sub];
	assert.ok(
		claims?.scope === "partner-delegated" &&
			identity.every((value) => typeof value === "string" && value.length > 0),
		"Partner API access token is missing the delegated customer or partner identity",
	);
	return identity;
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
 * Quote → sign → reserve → pay → confirm for /partner/v1/orders/{create|reload}, resuming a
 * saved attempt for the same partner, customer, wallet, program and card when one exists.
 *
 * `chain` supplies the wallet: `id`, `address`, `isUsdc(mint)`, `signMessage(message)`, an optional
 * `assertFunded()`, `pay(intent, save)` which must save `txHash`, and `waitForPayment(attempt)` which
 * resolves to the confirmation body, or to undefined if the transaction failed.
 */
async function runOrder({
	session,
	token,
	chain,
	config,
	operation,
	programId,
	cardId,
	query,
	label,
}) {
	const orderKey = [config.baseUrl, chain.id, chain.address, operation, programId, cardId || "new"];
	const key = createHash("sha256")
		.update(JSON.stringify([...checkpointIdentity(token), ...orderKey]))
		.digest("hex");
	const file = path.join(ATTEMPTS_DIR, `${key}.json`);
	const readIntent = async (intentId) => unwrapIntent(await session.getIntent(operation, intentId));

	let attempt = readCheckpoint(file);
	let intent;
	if (!attempt) {
		const legacy = readCheckpoint(LEGACY_ATTEMPTS_FILE)?.[orderKey.join("|")];
		if (
			legacy?.intentId &&
			!legacy.statusUrl &&
			(!config.intentId || config.intentId === legacy.intentId)
		) {
			// The old file did not identify its owner. Import its transaction only after an authorized read.
			try {
				intent = await readIntent(legacy.intentId);
				assert.equal(
					intent?.intentId,
					legacy.intentId,
					"Legacy checkpoint returned a different intent",
				);
				attempt = legacy;
				writeCheckpoint(file, attempt);
			} catch (error) {
				if (error.status !== 404 || config.intentId) throw error;
			}
		}
	}
	if (!attempt || Object.keys(attempt).length === 0)
		attempt = config.intentId ? { intentId: config.intentId } : {};
	const save = (patch) => {
		attempt = { ...attempt, ...patch, updatedAt: new Date().toISOString() };
		writeCheckpoint(file, attempt);
	};

	if (attempt.intentId) {
		console.log(`Resuming ${operation} intent ${attempt.intentId}`);
		intent ??= await readIntent(attempt.intentId);
		const payable = intent?.status === "PENDING" && intent?.feeAuthorization;
		if (!payable && !intent?.orderId && !intent?.txHash && !attempt.txHash) {
			console.log(`Discarding unpaid intent ${attempt.intentId} with status ${intent?.status}`);
			attempt = {};
			writeCheckpoint(file, attempt);
			intent = undefined;
		}
	}

	if (!intent && attempt.quoteId && attempt.signature) {
		// The reservation response was lost: the same quote and signature recover the same intent.
		try {
			intent = unwrapIntent(
				await session.reserveOrder(operation, {
					quoteId: attempt.quoteId,
					signature: attempt.signature,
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
		const quote = await session.quoteOrder(operation, query);
		assert.equal(quote?.programId, programId, "Quote targets a different program");
		if (cardId) assert.equal(quote?.cardId, cardId, "Quote targets a different card");
		assert.equal(quote?.payment?.method, "fee-authorization");
		assert.ok(quote?.quoteId, "Quote is missing quoteId");
		assert.equal(typeof quote?.signingMessage, "string", "Quote is missing signingMessage");

		const signature = await chain.signMessage(quote.signingMessage);
		save({ quoteId: quote.quoteId, signature, quote });
		try {
			const reservation = await session.reserveOrder(operation, {
				quoteId: quote.quoteId,
				signature,
			});
			intent = unwrapIntent(reservation);
		} catch (error) {
			const existingId = error.status === 409 && intentIdFrom(error.payload);
			if (!existingId) {
				if (error.status === 409)
					error.message +=
						`. Another ${operation} intent or order, possibly on another chain, is still open for this customer. ` +
						"If it is an unpaid intent, set PARTNER_INTENT_ID (SOLANA_PARTNER_INTENT_ID on Solana) to resume it, or wait for it to expire. " +
						"If it is a paid order, testnet does not fulfill it, so use another PARTNER_USER_EMAIL";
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

	if (!attempt.txHash && intent.txHash) save({ txHash: intent.txHash });
	if (!attempt.txHash) {
		assert.equal(intent.status, "PENDING", `Intent ${intent.intentId} is not payable`);
		try {
			await chain.pay(intent, save);
		} catch (error) {
			error.message += ` (intent ${intent.intentId}; if it can no longer be paid, wait for it to expire and rerun)`;
			throw error;
		}
		console.log(`Submitted intent ${intent.intentId} with purchase transaction ${attempt.txHash}`);
	}
	const confirmationBody = await chain.waitForPayment(attempt);
	if (!confirmationBody) {
		const { txHash } = attempt;
		save({ txHash: undefined });
		assert.fail(`The card purchase transaction ${txHash} failed`);
	}

	// Confirmation is idempotent for the same intent and transaction.
	const { orderId, statusUrl } = await session.confirmOrder(
		operation,
		intent.intentId,
		confirmationBody,
	);
	assert.ok(orderId, "Confirmation did not return an orderId");
	assert.ok(statusUrl, "Confirmation did not return a statusUrl");
	// Keep an empty checkpoint so a finished attempt cannot be imported again from the old file.
	writeCheckpoint(file, {});

	// Testnet orders are not fulfilled, so check that the order is accepted without waiting for it.
	const transactionStatus = transactionStatusOf(await session.getOrderStatus(orderId));
	assert.ok(transactionStatus, `Order ${orderId} has no transactionStatus`);
	assert.ok(
		!["FAILED", "CANCELED"].includes(transactionStatus),
		`The sandbox ${label} order ${orderId} is ${transactionStatus}`,
	);
	console.log(`Confirmed ${label} order ${orderId} with status ${transactionStatus}`);
}

/** First-card flow: /partner/v1/orders/create (docs.zebec.io partner-api/issuance). */
async function issueCard({ session, token, chain, config }) {
	await ensureCompleteProfile(session);

	const discovery = await session.listPrograms("create", config.sourceChain);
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

	const query = {
		programId: program.programId,
		sourceChain: sourceToken.chain,
		sourceTokenMint: sourceToken.sourceTokenMint,
		sourceAmount: config.sourceAmount,
		buyerAddress: chain.address,
	};
	await runOrder({
		session,
		token,
		chain,
		config,
		operation: "create",
		programId: program.programId,
		query,
		label: "card issuance",
	});
}

/** Reload flow: /partner/v1/orders/reload for an existing reloadable card. */
async function reloadCard({ session, token, chain, config, cards }) {
	const card = cards.find((candidate) => candidate.id === config.cardId);
	assert.ok(card, "PARTNER_CARD_ID does not belong to the signed-in sandbox customer");
	assert.equal(card.capabilities?.canReload, true, "The selected card is not reloadable");

	const discovery = await session.listPrograms("reload", config.sourceChain);
	const program = discovery?.programs?.find(
		(candidate) =>
			candidate.programId === card.programId && candidate.currencies.includes(card.currency),
	);
	assert.ok(program, "The card program and currency are not available on the selected chain");
	const sourceToken = directUsdcToken(program, chain);
	assert.ok(sourceToken, "Direct USDC reload is not available for this card and chain");
	const query = {
		cardId: card.id,
		programId: program.programId,
		sourceChain: sourceToken.chain,
		sourceTokenMint: sourceToken.sourceTokenMint,
		sourceAmount: config.sourceAmount,
		buyerAddress: chain.address,
	};
	await runOrder({
		session,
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
async function issueOrReload({ session, token, chain, config }) {
	const cardResponse = await session.listCards();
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
		await issueCard({ session, token, chain, config });
		return;
	}
	await reloadCard({ session, token, chain, config, cards });
}

module.exports = {
	signIn,
	env,
	issueOrReload,
	loadPartnerConfig,
	requiredEnv,
};
