const assert = require("node:assert/strict");
const { ethers } = require("ethers");
const { TESTNET_CHAINIDS } = require("../dist/chains");
const { requiredEnv, runSandbox } = require("./helpers/sandbox");
describe("EVM sandbox", () => {
	it("executes an existing testnet intent and confirms its hash", async () => {
		const provider = new ethers.JsonRpcProvider(requiredEnv("EVM_RPC_URL"));
		try {
			const chainId = Number((await provider.getNetwork()).chainId);
			assert.ok(TESTNET_CHAINIDS.includes(chainId));
			const wallet = new ethers.Wallet(requiredEnv("EVM_PRIVATE_KEY"), provider);
			await runSandbox(
				{
					chain: "evm",
					wallet,
					baseSepoliaCardAddress:
						chainId === 84532 ? requiredEnv("BASE_SEPOLIA_CARD_ADDRESS") : undefined,
				},
				async (hash) => {
					const receipt = await provider.waitForTransaction(hash, 1, 300000);
					assert.equal(receipt?.status, 1);
				},
			);
		} finally {
			provider.destroy();
		}
	});
});
