const assert = require("node:assert/strict");
const { createPrivateKey, sign } = require("node:crypto");
const { Connection, Keypair, PublicKey } = require("@solana/web3.js");
const { createAnchorProvider, ZebecCardV2Service } = require("@zebec-network/zebec-card-v2-sdk");
const { ethers } = require("ethers");
const { solanaPayer } = require("../dist");
const { env, issueOrReload, loadPartnerConfig, requiredEnv } = require("./helpers/cardClientOrders");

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
		/** The companion SDK recognizes devnet by the RPC URL, so it must contain "devnet". */
		rpcUrl: env("SOLANA_RPC_URL") || "https://api.devnet.solana.com",
		privateKey: requiredEnv("SOLANA_PRIVATE_KEY"),
	};
}

async function solanaWallet({ keypair, connection, config }) {
	const address = keypair.publicKey.toBase58();
	const signingKey = createPrivateKey({
		key: Buffer.concat([PKCS8_ED25519_PREFIX, keypair.secretKey.subarray(0, 32)]),
		format: "der",
		type: "pkcs8",
	});
	let cardService;
	const payer = solanaPayer({
		connection,
		wallet: {
			publicKey: keypair.publicKey,
			signTransaction: async (transaction) => {
				transaction.sign([keypair]);
				return transaction;
			},
			signMessage: async (message) => sign(null, message, signingKey),
		},
		createCardService: (wallet) =>
			(cardService = ZebecCardV2Service.create(
				createAnchorProvider(connection, wallet, { commitment: "confirmed" }),
				"devnet",
			)),
	});
	const usdc = new PublicKey((await cardService.getCardConfigInfo()).usdcMint).toBase58();
	return {
		payer,
		usdc,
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
	};
}

describe("Solana live sandbox integration", () => {
	it("issues a first card, or reloads an existing Carbon card, through the Partner API and ZebecCardClient", async () => {
		const config = loadConfig();
		const keypair = parseKeypair(config.privateKey);
		const connection = new Connection(config.rpcUrl, "confirmed");
		assert.equal(
			await connection.getGenesisHash(),
			DEVNET_GENESIS_HASH,
			"Live Solana tests only run on devnet",
		);
		await issueOrReload({ config, ...(await solanaWallet({ keypair, connection, config })) });
	});
});
