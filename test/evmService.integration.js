const assert = require("node:assert/strict");
const { createHash, createHmac, randomUUID } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { createInterface } = require("node:readline/promises");
const { setTimeout: delay } = require("node:timers/promises");
require("dotenv").config({ quiet: true });
const { ethers } = require("ethers");
const { TESTNET_CHAINIDS, USDC_ADDRESS, ZebecCardEvmService } = require("../dist");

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

function loadConfig() {
	const baseUrl = new URL(
		requiredEnv("PARTNER_API_ORIGIN", "BACKEND_API_BASE_URL", "API_BASE_URL"),
	);
	assert.equal(baseUrl.protocol, "https:", "Partner API must use HTTPS");
	assert.ok(
		baseUrl.pathname === "/" && !baseUrl.search && !baseUrl.hash,
		"PARTNER_API_ORIGIN must be the assigned API origin without a path",
	);
	const chainId = Number(env("EVM_CHAIN_ID", "CHAIN_ID") || 11155111);
	assert.ok(
		TESTNET_CHAINIDS.includes(chainId),
		"Live EVM tests only run on sandbox testnets; set EVM_CHAIN_ID to 11155111 or 97",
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
		/** Optional: resume a pending intent from a run that predates the local attempt file. */
		intentId: env("PARTNER_INTENT_ID") || "",
		chainId,
		sourceChain: env("PARTNER_SOURCE_CHAIN") || (chainId === 97 ? "BSC" : "ETHEREUM"),
		sourceAmount,
		rpcUrl: requiredEnv("EVM_RPC_URL", "RPC_URL"),
		privateKey: requiredEnv("EVM_PRIVATE_KEY", "PRIVATE_KEY"),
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

function directUsdcToken(program, chainId) {
	const settlementToken = ethers.getAddress(USDC_ADDRESS[chainId]);
	return program.acceptedTokens?.find(
		(candidate) =>
			ethers.isAddress(candidate.sourceTokenMint) &&
			ethers.getAddress(candidate.sourceTokenMint) === settlementToken,
	);
}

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
const ATTEMPTS_FILE = path.join(__dirname, ".partner-orders.local.json");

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

/**
 * Quote → sign → reserve → pay → confirm → poll for /partner/v1/orders/{create|reload}, resuming a
 * saved attempt for the same customer wallet, program and card when one exists.
 */
async function runOrder({
	api,
	token,
	wallet,
	config,
	operation,
	programId,
	cardId,
	query,
	label,
}) {
	const root = `/partner/v1/orders/${operation}`;
	const key = [
		config.baseUrl,
		config.chainId,
		wallet.address,
		operation,
		programId,
		cardId || "new",
	].join("|");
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
		}
	}

	if (!intent) {
		const quote = await api.request(`${root}/quote?${query}`, { token });
		assert.equal(quote?.programId, programId, "Quote targets a different program");
		if (cardId) assert.equal(quote?.cardId, cardId, "Quote targets a different card");
		assert.equal(quote?.payment?.method, "fee-authorization");
		assert.ok(quote?.quoteId, "Quote is missing quoteId");
		assert.equal(typeof quote?.signingMessage, "string", "Quote is missing signingMessage");

		const signature = await wallet.signMessage(quote.signingMessage);
		save({ quoteId: quote.quoteId, signature });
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
						`. An earlier run reserved this ${operation} intent without saving its ID. ` +
						"Set PARTNER_INTENT_ID to that intent ID to resume it, or wait for the intent to expire and rerun.";
				throw error;
			}
			console.log(`Resuming already pending ${operation} intent ${existingId}`);
			intent = await readIntent(existingId);
		}
		assert.ok(intent?.intentId, "Reservation did not return an intentId");
		save({ intentId: intent.intentId, quoteId: undefined, signature: undefined });
		console.log(`Reserved ${operation} intent ${intent.intentId}`);
	}
	if (intent.cardProgram)
		assert.equal(intent.cardProgram, programId, "Intent targets a different program");

	let { orderId, statusUrl } = attempt;
	orderId ||= intent.orderId;
	statusUrl ||= intent.statusUrl;
	if (!statusUrl) {
		let txHash = attempt.txHash || intent.txHash;
		if (!txHash && orderId)
			throw new Error(
				`Intent ${intent.intentId} already has order ${orderId} but no transaction hash to recover its status URL`,
			);
		if (!txHash) {
			assert.equal(intent.status, "PENDING", `Intent ${intent.intentId} is not payable`);
			assert.equal(intent.feeAuthorization?.messageLayout, "DIRECT_PAYMENT_V2");
			assert.equal(Number(intent.feeAuthorization?.chainId), config.chainId);
			const service = new ZebecCardEvmService(wallet, {
				getProfile: () => api.request("/partner/v1/profile", { token }),
			});
			let transaction;
			try {
				console.log("Intent:", intent);
				transaction = await service.purchaseCard({ intent });
			} catch (error) {
				error.message += ` (intent ${intent.intentId}; if it can no longer be paid, wait for it to expire and rerun)`;
				throw error;
			}
			txHash = transaction.hash;
			save({ txHash });
			console.log(`Submitted intent ${intent.intentId} with purchase transaction ${txHash}`);
		}
		const receipt = await wallet.provider.waitForTransaction(txHash, 1, 5 * 60 * 1000);
		assert.ok(receipt, `Purchase transaction ${txHash} was not found`);
		if (receipt.status !== 1) {
			save({ txHash: undefined });
			assert.fail(`The card purchase transaction ${txHash} reverted`);
		}

		// Confirmation is idempotent for the same intent and transaction.
		const confirmation = await api.request(
			`${root}/${encodeURIComponent(intent.intentId)}/confirm`,
			{
				method: "POST",
				token,
				body: JSON.stringify({ txHash: receipt.hash }),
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
		transactionStatus =
			status?.transactionStatus ||
			status?.order?.transactionStatus ||
			status?.data?.transactionStatus;
		if (transactionStatus === "SUCCESS") return status;
		assert.notEqual(transactionStatus, "FAILED", `The sandbox ${label} failed`);
		assert.notEqual(transactionStatus, "CANCELED", `The sandbox ${label} was canceled`);
		await delay(5000);
	}
	assert.fail(`Timed out waiting for order ${orderId}; last status: ${transactionStatus}`);
}

/** First-card flow: /partner/v1/orders/create (docs.zebec.io partner-api/issuance). */
async function issueCard({ api, token, wallet, config }) {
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
		: programs.find((candidate) => directUsdcToken(candidate, config.chainId));
	assert.ok(
		program,
		config.programId
			? `PARTNER_PROGRAM_ID ${config.programId} is not issuable to this customer on ${config.sourceChain}`
			: "No issuable program accepts direct USDC on the selected chain",
	);
	const sourceToken = directUsdcToken(program, config.chainId);
	assert.ok(sourceToken, `Direct USDC issuance is not available for ${program.programId}`);
	console.log(`Issuing a new ${program.programId} card`);

	const query = new URLSearchParams({
		programId: program.programId,
		sourceChain: sourceToken.chain,
		sourceTokenMint: sourceToken.sourceTokenMint,
		sourceAmount: config.sourceAmount,
		buyerAddress: wallet.address,
	});
	const status = await runOrder({
		api,
		token,
		wallet,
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
async function reloadCard({ api, token, wallet, config, cards }) {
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
	const sourceToken = directUsdcToken(program, config.chainId);
	assert.ok(sourceToken, "Direct USDC reload is not available for this card and chain");
	const query = new URLSearchParams({
		cardId: card.id,
		programId: program.programId,
		sourceChain: sourceToken.chain,
		sourceTokenMint: sourceToken.sourceTokenMint,
		sourceAmount: config.sourceAmount,
		buyerAddress: wallet.address,
	});
	await runOrder({
		api,
		token,
		wallet,
		config,
		operation: "reload",
		programId: program.programId,
		cardId: card.id,
		query,
		label: "reload",
	});
}

describe("EVM live sandbox integration", () => {
	it("issues a first card, or reloads an existing Carbon card, through the Partner API and ZebecCardEvmService", async () => {
		const config = loadConfig();
		const api = new PartnerApi(config);
		const token = await api.signIn();
		const provider = new ethers.JsonRpcProvider(config.rpcUrl, config.chainId, {
			staticNetwork: true,
		});
		try {
			const wallet = new ethers.Wallet(config.privateKey, provider);
			const network = await provider.getNetwork();
			assert.equal(
				network.chainId,
				BigInt(config.chainId),
				"RPC chain does not match EVM_CHAIN_ID",
			);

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
				await issueCard({ api, token, wallet, config });
				return;
			}
			await reloadCard({ api, token, wallet, config, cards });
		} finally {
			provider.destroy();
		}
	});
});
