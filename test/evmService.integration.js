const assert = require("node:assert/strict");
const { ethers } = require("ethers");
const { TESTNET_CHAINIDS, USDC_ADDRESS, evmPayer } = require("../dist");
const { env, issueOrReload, loadPartnerConfig, requiredEnv } = require("./helpers/cardClientOrders");

function loadConfig() {
	const chainId = Number(env("EVM_CHAIN_ID", "CHAIN_ID") || 11155111);
	assert.ok(
		TESTNET_CHAINIDS.includes(chainId),
		"Live EVM tests only run on sandbox testnets; set EVM_CHAIN_ID to 11155111 or 97",
	);
	return {
		...loadPartnerConfig(),
		chainId,
		sourceChain: env("PARTNER_SOURCE_CHAIN"),
		rpcUrl: requiredEnv("EVM_RPC_URL", "RPC_URL"),
		privateKey: requiredEnv("EVM_PRIVATE_KEY", "PRIVATE_KEY"),
	};
}

describe("EVM live sandbox integration", () => {
	it("issues a first card, or reloads an existing Carbon card, through the Partner API and ZebecCardClient", async () => {
		const config = loadConfig();
		const provider = new ethers.JsonRpcProvider(config.rpcUrl, config.chainId, {
			staticNetwork: true,
		});
		try {
			const wallet = new ethers.Wallet(config.privateKey, provider);
			// staticNetwork skips detection, so ask the RPC itself.
			assert.equal(
				BigInt(await provider.send("eth_chainId", [])),
				BigInt(config.chainId),
				"RPC chain does not match EVM_CHAIN_ID",
			);
			await issueOrReload({
				config,
				payer: evmPayer(wallet, { sourceChain: config.sourceChain }),
				usdc: USDC_ADDRESS[config.chainId],
			});
		} finally {
			provider.destroy();
		}
	});
});
