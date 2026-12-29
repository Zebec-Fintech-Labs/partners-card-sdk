const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { ethers } = require("ethers");
const {
	ZebecCardEvmService,
	ZEBEC_CARD_ADDRESS,
	USDC_ADDRESS,
	ZebecCard__factory,
	ERC20__factory,
	fromPartnerSwapParams,
} = require("../dist");
const { intentIdBytes, signCardIntent } = require("./helpers/evmIntent");

describe("EVM unified card intents", () => {
	let chainId;
	let proxy;
	let usdc;
	const token = "0x1111111111111111111111111111111111111111";
	const executor = "0x2222222222222222222222222222222222222222";
	const buyer = ethers.Wallet.createRandom();
	const authority = ethers.Wallet.createRandom();
	const cardConnect = ZebecCard__factory.connect;
	const tokenConnect = ERC20__factory.connect;
	let calls, purchasedAt, signer, service;

	beforeEach(() => {
		chainId = 11155111;
		proxy = ZEBEC_CARD_ADDRESS[chainId];
		usdc = USDC_ADDRESS[chainId];
		calls = [];
		purchasedAt = 0n;
		signer = {
			getAddress: async () => buyer.address,
			provider: { getNetwork: async () => ({ chainId: BigInt(chainId) }) },
		};
		service = new ZebecCardEvmService(signer);
		ZebecCard__factory.connect = () => ({
			cardConfigV2: async () => ({
				usdcAddress: usdc,
				revenueVault: token,
				cardVault: token,
				feeSigner: authority.address,
				paused: false,
			}),
			cardIntentPurchases: async () => ({ amount: 0n, purchasedAt }),
			executeCardIntent: async (...args) => calls.push(["execute", ...args]),
		});
		ERC20__factory.connect = () => ({
			balanceOf: async () => 10n ** 22n,
			allowance: async () => 0n,
			approve: async (...args) => {
				calls.push(["approve", ...args]);
				return { wait: async () => {} };
			},
		});
	});
	afterEach(() => {
		ZebecCard__factory.connect = cardConnect;
		ERC20__factory.connect = tokenConnect;
	});

	async function purchase(swap) {
		const intentId = crypto.randomUUID();
		const validUntil = Math.floor(Date.now() / 1000) + 300;
		const amount = swap ? 10n ** 18n : 10000000n;
		const route = swap
			? fromPartnerSwapParams(
					{
						executor,
						routeData: "0xabcd",
						description: {
							srcToken: token,
							dstToken: usdc,
							srcReceiver: executor,
							dstReceiver: proxy,
							srcAmount: "1",
							minReturnAmount: "10",
							flags: "0",
						},
					},
					18,
					6,
				)
			: undefined;
		const signed = await signCardIntent({
			authority,
			chainId,
			proxy,
			intentId,
			buyer: buyer.address,
			usdc,
			amount,
			feeAmount: 10000,
			validUntil,
			route,
		});
		const auth = {
			scheme: "EVM_CARD_INTENT_EIP712",
			messageLayout: "CARD_INTENT_V1",
			paymentKind: swap ? "SWAP" : "DIRECT",
			intentId,
			chainId: String(chainId),
			contractAddress: proxy,
			userAddress: buyer.address,
			tokenAddress: swap ? token : usdc,
			usdcAddress: usdc,
			amountRaw: String(amount),
			minReturnAmountRaw: "10000000",
			feeAmountRaw: "10000",
			signatureData: { signature: signed.signature, validUntil: String(validUntil) },
		};
		return {
			intent: { status: "PENDING", intentId, feeAuthorization: auth },
			route,
			swapData: signed.swapData,
		};
	}

	for (const swap of [false, true])
		it("executes " + (swap ? "swap" : "direct") + " through the unified intent", async () => {
			const { route, ...input } = await purchase(swap);
			let resolved = 0;
			const cards = new ZebecCardEvmService(signer, {
				resolveSwapRoute: async (request) => {
					resolved++;
					assert.deepEqual(request, {
						intentId: input.intent.intentId,
						chainId,
						buyer: buyer.address,
						cardContract: proxy,
						sourceToken: token,
						settlementToken: usdc,
						amount: 10n ** 18n,
						minReturnAmount: 10000000n,
					});
					return route;
				},
			});
			await cards.purchaseCard(input);
			assert.equal(resolved, swap ? 1 : 0);
			assert.equal(calls[1][0], "execute");
		});

	it("does not require a profile, legacy config, nonce or admin read", async () => {
		await service.purchaseCard(await purchase(false));
		assert.equal(calls[1][0], "execute");
	});

	it("rejects an unavailable resolved route before approval", async () => {
		const { route, ...input } = await purchase(true);
		const cards = new ZebecCardEvmService(signer, { resolveSwapRoute: async () => undefined });
		await assert.rejects(cards.purchaseCard(input), /Swap route unavailable/);
		assert.deepEqual(calls, []);
	});

	it("does not approve wrapped tokens if the intent expires during wrapping", async () => {
		const input = await purchase(true);
		const card = ZebecCard__factory.connect();
		const paymentToken = ERC20__factory.connect();
		ZebecCard__factory.connect = () => ({ ...card, wEth: async () => token });
		ERC20__factory.connect = () => ({ ...paymentToken, balanceOf: async () => 0n });
		const now = Date.now;
		const expiresAt = Number(input.intent.feeAuthorization.signatureData.validUntil) * 1000;
		signer.sendTransaction = async () => {
			calls.push(["wrap"]);
			return {
				wait: async () => {
					Date.now = () => expiresAt;
				},
			};
		};
		try {
			await assert.rejects(service.purchaseCard({ ...input, wrapNative: true }), /expired/);
			assert.deepEqual(calls, [["wrap"]]);
		} finally {
			Date.now = now;
		}
	});
	function bscTestnet(runtime) {
		chainId = 97;
		proxy = ZEBEC_CARD_ADDRESS[97];
		usdc = USDC_ADDRESS[97];
		assert.equal(proxy, "0x53E1Ffb703298744670a7Fd341F90AC7949D7516");
		Object.assign(signer.provider, {
			getBlockNumber: async () => 123,
			getStorage: async () => ethers.zeroPadValue(token, 32),
			getCode: async () => runtime,
		});
	}
	it("blocks a BSC testnet implementation without the unified selector", async () => {
		bscTestnet("0x6000");
		await assert.rejects(service.purchaseCard(await purchase(false)), /unified card intent/);
		assert.deepEqual(calls, []);
	});
	for (const swap of [false, true])
		it(
			"accepts a BSC testnet proxy with the unified selector: " + (swap ? "swap" : "direct"),
			async () => {
				const selector =
					ZebecCard__factory.createInterface().getFunction("executeCardIntent").selector;
				bscTestnet(`0x63${selector.slice(2)}14`);
				await service.purchaseCard(await purchase(swap));
				assert.equal(calls[1][0], "execute");
			},
		);

	for (const swap of [false, true]) {
		it(
			"encodes the unified " + (swap ? "swap" : "direct") + " call with exact signed terms",
			async () => {
				const params = await purchase(swap);
				await service.purchaseCard(params);
				const auth = params.intent.feeAuthorization;
				assert.deepEqual(calls[0], ["approve", proxy, BigInt(auth.amountRaw), { chainId }]);
				const [method, callParams, signature, overrides] = calls[1];
				assert.equal(method, "execute");
				assert.deepEqual(callParams, {
					intentId: intentIdBytes(params.intent.intentId),
					paymentKind: swap ? 1 : 0,
					amount: swap ? 0n : BigInt(auth.amountRaw),
					swapData: params.swapData,
					feeAmount: 10000n,
					validUntil: BigInt(auth.signatureData.validUntil),
				});
				assert.equal(signature, auth.signatureData.signature);
				assert.deepEqual(overrides, { chainId, value: 0n });
				const abi = ZebecCard__factory.createInterface();
				const data = abi.encodeFunctionData("executeCardIntent", [callParams, signature]);
				assert.equal(data.slice(0, 10), abi.getFunction("executeCardIntent").selector);
			},
		);
	}

	for (const [name, alter] of [
		[
			"unsupported network",
			() => {
				signer.provider.getNetwork = async () => ({ chainId: 80002n });
			},
		],
		["expired authorization", (p) => (p.intent.feeAuthorization.signatureData.validUntil = "1")],
		["altered fee", (p) => (p.intent.feeAuthorization.feeAmountRaw = "10001")],
		["an already executed intent", () => (purchasedAt = 1n)],
		["wrong buyer", (p) => (p.intent.feeAuthorization.userAddress = token)],
		["wrong recipient contract", (p) => (p.route.description.dstReceiver = token)],
		["insufficient minimum output", (p) => (p.route.description.minReturnAmount -= 1n)],
		["wrong route amount", (p) => (p.route.description.amount += 1n)],
		["missing route", (p) => delete p.route],
		["a mismatched payment kind", (p) => (p.intent.feeAuthorization.paymentKind = "DIRECT")],
		[
			"an invalid UUID",
			(p) => {
				p.intent.intentId = "intent";
				p.intent.feeAuthorization.intentId = "intent";
			},
		],
		[
			"an invalid signature",
			(p) =>
				(p.intent.feeAuthorization.signatureData.signature = ethers.hexlify(new Uint8Array(65))),
		],
	])
		it("rejects " + name + " before wallet writes", async () => {
			const params = await purchase(true);
			alter(params);
			await assert.rejects(service.purchaseCard(params));
			assert.deepEqual(calls, []);
		});
});
