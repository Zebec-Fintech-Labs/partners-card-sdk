const assert = require("node:assert/strict");
const { Connection, Keypair } = require("@solana/web3.js");
const { Wallet } = require("@coral-xyz/anchor");
const { ethers } = require("ethers");
const { requiredEnv, runSandbox } = require("./helpers/sandbox");
/** Accepts a base58 secret key (wallet export) or a JSON byte array (solana-keygen file content). */
function parseKeypair(value) {
	const secret = value.trim().startsWith("[")
		? Uint8Array.from(JSON.parse(value))
		: ethers.getBytes(ethers.toBeHex(ethers.decodeBase58(value.trim()), 64));
	return Keypair.fromSecretKey(secret);
}

describe("Solana sandbox", () => {
	it("executes an existing Devnet intent and confirms its signature", async () => {
		const connection = new Connection(
			process.env.SOLANA_RPC_URL || "https://api.devnet.solana.com",
			"confirmed",
		);
		assert.equal(await connection.getGenesisHash(), "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG");
		const wallet = new Wallet(parseKeypair(requiredEnv("SOLANA_PRIVATE_KEY")));
		await runSandbox({ chain: "solana", wallet, connection, network: "devnet" });
	});
});
