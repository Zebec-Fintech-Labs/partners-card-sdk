const assert = require("node:assert/strict");
const { ethers } = require("ethers");
const { TESTNET_CHAINIDS, USDC_ADDRESS, ZebecCardEvmService } = require("../dist");
const {
	PartnerApi,
	env,
	issueOrReload,
	loadPartnerConfig,
	requiredEnv,
} = require("./helpers/partnerOrders");

function loadConfig() {
	const chainId = Number(env("EVM_CHAIN_ID", "CHAIN_ID") || 11155111);
	assert.ok(
		TESTNET_CHAINIDS.includes(chainId),
		"Live EVM tests only run on sandbox testnets; set EVM_CHAIN_ID to 11155111 or 97",
	);
	return {
		...loadPartnerConfig(),
		/** Optional: resume a pending intent from a run that predates the local attempt file. */
		intentId: env("PARTNER_INTENT_ID") || "",
		chainId,
		sourceChain: env("PARTNER_SOURCE_CHAIN") || (chainId === 97 ? "BSC" : "ETHEREUM"),
		rpcUrl: requiredEnv("EVM_RPC_URL", "RPC_URL"),
		privateKey: requiredEnv("EVM_PRIVATE_KEY", "PRIVATE_KEY"),
	};
}

function evmChain({ api, token, wallet, config }) {
	return {
		id: config.chainId,
		address: wallet.address,
		isUsdc: (mint) =>
			ethers.isAddress(mint) &&
			ethers.getAddress(mint) === ethers.getAddress(USDC_ADDRESS[config.chainId]),
		signMessage: (message) => wallet.signMessage(message),
		async pay(intent, save) {
			assert.equal(intent.feeAuthorization?.messageLayout, "DIRECT_PAYMENT_V2");
			assert.equal(Number(intent.feeAuthorization?.chainId), config.chainId);
			const service = new ZebecCardEvmService(wallet, {
				getProfile: () => api.request("/partner/v1/profile", { token }),
			});
			const transaction = await service.purchaseCard({ intent });
			save({ txHash: transaction.hash });
		},
		async waitForPayment({ txHash }) {
			const receipt = await wallet.provider.waitForTransaction(txHash, 1, 5 * 60 * 1000);
			assert.ok(receipt, `Purchase transaction ${txHash} was not found`);
			return receipt.status === 1 ? { txHash: receipt.hash } : undefined;
		},
	};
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
			// staticNetwork skips detection, so ask the RPC itself.
			assert.equal(
				BigInt(await provider.send("eth_chainId", [])),
				BigInt(config.chainId),
				"RPC chain does not match EVM_CHAIN_ID",
			);
			const chain = evmChain({ api, token, wallet, config });
			await issueOrReload({ api, token, chain, config });
		} finally {
			provider.destroy();
		}
	});
});
