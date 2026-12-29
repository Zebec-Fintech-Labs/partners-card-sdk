const assert = require("node:assert/strict");
const { createPrivateKey, sign } = require("node:crypto");
const { setTimeout: delay } = require("node:timers/promises");
const { Connection, Keypair, PublicKey } = require("@solana/web3.js");
const { AnchorProvider } = require("@coral-xyz/anchor");
const { ethers } = require("ethers");
const { ZebecCardSolanaService } = require("../dist");
const {
	signIn,
	env,
	issueOrReload,
	loadPartnerConfig,
	requiredEnv,
} = require("./helpers/partnerOrders");

const DEVNET_GENESIS_HASH = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const PKCS8_ED25519_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

/** Accepts a base58 secret key (wallet export) or a JSON byte array (solana-keygen file content). */
function parseKeypair(value) {
	const secret = value.trim().startsWith("[")
		? Uint8Array.from(JSON.parse(value))
		: ethers.getBytes(ethers.toBeHex(ethers.decodeBase58(value.trim()), 64));
	return Keypair.fromSecretKey(secret);
}

function loadConfig() {
	return {
		...loadPartnerConfig(),
		/** Optional: resume a pending intent from a run that predates the local attempt file. */
		intentId: env("SOLANA_PARTNER_INTENT_ID") || "",
		sourceChain: "SOLANA",
		rpcUrl: env("SOLANA_RPC_URL") || "https://api.devnet.solana.com",
		privateKey: requiredEnv("SOLANA_PRIVATE_KEY"),
	};
}

/** Settles a signed transaction as "finalized", "failed", or "dropped" once it can no longer land. */
async function settle(connection, signature, blockhash) {
	const deadline = Date.now() + 5 * 60 * 1000;
	while (Date.now() < deadline) {
		// Read validity first: if the blockhash is dead, a later empty status is conclusive.
		const live = blockhash
			? (await connection.isBlockhashValid(blockhash, { commitment: "finalized" })).value
			: true;
		const { value } = await connection.getSignatureStatuses([signature], {
			searchTransactionHistory: true,
		});
		const status = value[0];
		if (status?.confirmationStatus === "finalized") return status.err ? "failed" : "finalized";
		if (!status && !live) return "dropped";
		await delay(3000);
	}
	throw new Error(`Timed out waiting for transaction ${signature}; rerun to resume it`);
}

async function solanaChain({ keypair, connection, config }) {
	const address = keypair.publicKey.toBase58();
	const signingKey = createPrivateKey({
		key: Buffer.concat([PKCS8_ED25519_PREFIX, keypair.secretKey.subarray(0, 32)]),
		format: "der",
		type: "pkcs8",
	});
	let onSigned = () => {};
	const signTransaction = async (transaction) => {
		transaction.sign([keypair]);
		onSigned(transaction);
		return transaction;
	};
	const provider = new AnchorProvider(
		connection,
		{
			publicKey: keypair.publicKey,
			signTransaction,
			signAllTransactions: (transactions) => Promise.all(transactions.map(signTransaction)),
		},
		{ commitment: "confirmed" },
	);
	const service = new ZebecCardSolanaService(provider, "devnet");
	const [configPda] = PublicKey.findProgramAddressSync(
		[Buffer.from("card_config_v2")],
		new PublicKey("zCNFkvPNsC72zcFZQ6R2ogGpN8BPE124y4bAJhCD2QC"),
	);
	const { usdcMint } = await service.program.account.cardConfigV2.fetch(configPda);
	const usdc = usdcMint.toBase58();

	return {
		id: "solana-devnet",
		address,
		isUsdc: (mint) => mint === usdc,
		signMessage: async (message) =>
			sign(null, Buffer.from(message, "utf8"), signingKey).toString("base64"),
		/** Checked before reserving, since an unpayable intent blocks new ones until it expires. */
		async assertFunded() {
			const [lamports, accounts] = await Promise.all([
				connection.getBalance(keypair.publicKey),
				connection.getParsedTokenAccountsByOwner(keypair.publicKey, {
					mint: new PublicKey(usdc),
				}),
			]);
			const balance = accounts.value.reduce(
				(sum, { account }) => sum + BigInt(account.data.parsed.info.tokenAmount.amount),
				0n,
			);
			assert.ok(lamports > 0, `Fund ${address} with devnet SOL for transaction fees`);
			assert.ok(
				balance >= ethers.parseUnits(config.sourceAmount, 6),
				`Fund ${address} with ${config.sourceAmount} devnet USDC (mint ${usdc}); it has ${ethers.formatUnits(balance, 6)}`,
			);
		},
		async pay(intent, save) {
			let signedHash;
			// Save the signature before broadcast: purchaseCard can reject after the payment landed.
			onSigned = (transaction) => {
				signedHash = ethers.encodeBase58(transaction.signatures[0]);
				save({
					txHash: signedHash,
					blockhash: transaction.message.recentBlockhash,
				});
			};
			try {
				const result = await service.purchaseCard({ intent });
				assert.equal(result.signature, signedHash, "Returned signature was not the signed one");
			} catch (error) {
				if (!signedHash || error.code === "ERR_ASSERTION") throw error;
				console.log(`Checking transaction ${signedHash} on-chain after: ${error.message}`);
			} finally {
				onSigned = () => {};
			}
		},
		async waitForPayment({ txHash, blockhash, purchaseCounter }) {
			const outcome = await settle(connection, txHash, blockhash);
			console.log(`Transaction ${txHash} is ${outcome}`);
			if (outcome !== "finalized") return undefined;
			return { txHash, ...(purchaseCounter !== undefined && { purchaseCounter }) };
		},
	};
}

describe("Solana live sandbox integration", () => {
	it("issues a first card, or reloads an existing Carbon card, through the Partner API and ZebecCardSolanaService", async () => {
		const config = loadConfig();
		const keypair = parseKeypair(config.privateKey);
		const connection = new Connection(config.rpcUrl, "confirmed");
		assert.equal(
			await connection.getGenesisHash(),
			DEVNET_GENESIS_HASH,
			"Live Solana tests only run on devnet",
		);
		const { session, token } = await signIn(config);
		const chain = await solanaChain({ keypair, connection, config });
		await issueOrReload({ session, token, chain, config });
	});
});
