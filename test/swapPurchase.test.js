const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { ethers } = require("ethers");
const { ZebecCardEvmService } = require("../dist/services");
const { ZEBEC_CARD_ADDRESS, USDC_ADDRESS } = require("../dist/constants");
const { ZebecCard__factory, ERC20__factory } = require("../dist/artifacts");
const { fromPartnerSwapParams } = require("../dist/services");
const { executeCardIntent } = require("@zebec-network/partners-card-sdk");
const { intentIdBytes, signCardIntent } = require("./helpers/evmIntent");

describe("EVM card intents", () => {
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
			executeCardIntent: async (...args) => {
				calls.push(["execute", ...args]);
				return { hash: ethers.id("card") };
			},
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

	async function v2Purchase(swap) {
		chainId = 1;
		proxy = ZEBEC_CARD_ADDRESS[chainId];
		usdc = USDC_ADDRESS[chainId];
		const { intent, route } = await purchase(swap);
		const auth = intent.feeAuthorization;
		const validUntil = Math.floor(Date.now() / 1000) + 300;
		const fields = swap
			? [
					["user", "address"],
					["srcToken", "address"],
					["srcAmount", "uint256"],
					["dstToken", "address"],
				]
			: [
					["user", "address"],
					["token", "address"],
					["amount", "uint256"],
				];
		fields.push(["feeAmount", "uint256"], ["validUntil", "uint256"], ["nonce", "uint256"]);
		const types = {
			[swap ? "SwapAndBuyV2" : "DirectPaymentV2"]: fields.map(([name, type]) => ({ name, type })),
		};
		const amount = swap ? 10n ** 18n : 10000000n;
		const signature = await authority.signTypedData(
			{ name: "ZebecCard", version: "2", chainId, verifyingContract: proxy },
			types,
			{
				user: buyer.address,
				token: usdc,
				srcToken: token,
				srcAmount: amount,
				dstToken: usdc,
				amount,
				feeAmount: 10000,
				validUntil,
				nonce: 0,
			},
		);
		Object.assign(auth, {
			scheme: "EVM_CARD_V2_EIP712",
			messageLayout: swap ? "SWAP_AND_BUY_V2" : "DIRECT_PAYMENT_V2",
			nonce: "0",
			signerAddress: authority.address,
			feeQuoteId: crypto.randomUUID(),
			amount: swap ? "1" : "10",
			signatureData: { signature, validUntil: String(validUntil), feeAmount: "0.01" },
		});
		delete auth.paymentKind;
		if (!swap) delete auth.minReturnAmountRaw;
		intent.expiresAt = new Date(validUntil * 1000).toISOString();
		intent.quote = {
			programId: swap ? "carbon-regional-na" : "silver-regional-na",
			tokenAmountAtomic: auth.amountRaw,
			payment: {
				chain: "ETHEREUM",
				network: "MAINNET",
				method: "fee-authorization",
				tokenAddress: auth.tokenAddress,
				requiresSwap: swap,
			},
		};
		const record =
			(method) =>
			async (...args) => {
				calls.push([method, ...args]);
				return { hash: ethers.id(method) };
			};
		ZebecCard__factory.connect = () => ({
			cardConfig: async () => ({ usdcAddress: usdc }),
			admin: async () => authority.address,
			nonces: async () => 0n,
			wEth: async () => token,
			buyCardDirectV2: record("buyCardDirectV2"),
			swapAndBuyV2: record("swapAndBuyV2"),
		});
		return {
			chain: "evm",
			wallet: signer,
			intent,
			route,
			v2EmailHash: crypto.createHash("sha256").update("holder@example.org").digest("hex"),
		};
	}

	for (const swap of [false, true]) {
		const method = swap ? "swapAndBuyV2" : "buyCardDirectV2";
		it("submits verified Partner V2 terms through " + method, async () => {
			const input = await v2Purchase(swap);
			const { route, v2EmailHash } = input;
			const auth = input.intent.feeAuthorization;
			assert.deepEqual(await executeCardIntent(input), { txHash: ethers.id(method) });
			const args = [
				...(swap ? [route.executor, route.description, route.routeData] : [BigInt(auth.amountRaw)]),
				10000n,
				BigInt(auth.signatureData.validUntil),
				swap ? "reloadable" : "non_reloadable",
				v2EmailHash,
				auth.signatureData.signature,
			];
			assert.deepEqual(
				calls.map((c) => c[0]),
				["approve", method],
			);
			assert.deepEqual(calls[1].slice(1, -1), args);
			ZebecCard__factory.createInterface().encodeFunctionData(method, args);
		});
	}
	it("checks the wrapped native token for a native V2 quote", async () => {
		const input = await v2Purchase(true);
		input.intent.quote.payment.tokenAddress = "native";
		await assert.rejects(executeCardIntent(input), /differs/);
		assert.deepEqual(calls, []);
		await executeCardIntent({ ...input, wrapNative: true });
		assert.equal(calls[1][0], "swapAndBuyV2");
	});
	for (const [name, change, reason] of [
		["a stale nonce", (p) => (p.intent.feeAuthorization.nonce = "1"), /nonce/],
		["an altered fee", (p) => (p.intent.feeAuthorization.feeAmountRaw = "2"), /signature/],
		[
			"a mismatched layout",
			(p) => (p.intent.feeAuthorization.messageLayout = "DIRECT_PAYMENT_V2"),
			/layout/,
		],
		["a missing profile hash", (p) => delete p.v2EmailHash, /email hash/],
		["a different program", (p) => (p.intent.cardProgram = "silver-regional-na"), /program/],
		["a low minimum", (p) => (p.route.description.minReturnAmount = 9999999n), /minimum/],
		["a wrong receiver", (p) => (p.route.description.dstReceiver = token), /receivers/],
	]) {
		it("rejects V2 with " + name + " before approval", async () => {
			const input = await v2Purchase(true);
			change(input);
			await assert.rejects(executeCardIntent(input), reason);
			assert.deepEqual(calls, []);
		});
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
			await cards.executeIntent(input);
			assert.equal(resolved, swap ? 1 : 0);
			assert.equal(calls[1][0], "execute");
		});

	it("does not require a profile, legacy config, nonce or admin read", async () => {
		await service.executeIntent(await purchase(false));
		assert.equal(calls[1][0], "execute");
	});

	it("rejects an unavailable resolved route before approval", async () => {
		const { route, ...input } = await purchase(true);
		const cards = new ZebecCardEvmService(signer, { resolveSwapRoute: async () => undefined });
		await assert.rejects(cards.executeIntent(input), /Swap route unavailable/);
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
			await assert.rejects(service.executeIntent({ ...input, wrapNative: true }), /expired/);
			assert.deepEqual(calls, [["wrap"]]);
		} finally {
			Date.now = now;
		}
	});
	it("pays on Base Sepolia only through the partner's pinned proxy", async () => {
		chainId = 84532;
		usdc = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
		proxy = executor;
		const order = await purchase(false);
		assert.equal(USDC_ADDRESS[chainId], usdc);
		await assert.rejects(service.executeIntent(order), /Base Sepolia/);
		await assert.rejects(
			new ZebecCardEvmService(signer, { baseSepoliaCardAddress: token }).executeIntent(order),
			/proxy/,
		);
		assert.deepEqual(calls, []);
		order.intent.expiresAt = new Date(Date.now() + 60000).toISOString();
		order.intent.quote = {
			tokenAmountAtomic: order.intent.feeAuthorization.amountRaw,
			payment: {
				method: "fee-authorization",
				chain: "BASE",
				network: "TESTNET",
				tokenAddress: usdc,
			},
		};
		await executeCardIntent({
			chain: "evm",
			wallet: signer,
			intent: order.intent,
			baseSepoliaCardAddress: proxy,
		});
		assert.deepEqual(calls[0], [
			"approve",
			proxy,
			BigInt(order.intent.feeAuthorization.amountRaw),
			{ chainId },
		]);
		assert.equal(calls[1][0], "execute");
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
		await assert.rejects(service.executeIntent(await purchase(false)), /unified card intent/);
		assert.deepEqual(calls, []);
	});
	for (const swap of [false, true])
		it(
			"accepts a BSC testnet proxy with the unified selector: " + (swap ? "swap" : "direct"),
			async () => {
				const selector =
					ZebecCard__factory.createInterface().getFunction("executeCardIntent").selector;
				bscTestnet(`0x63${selector.slice(2)}14`);
				await service.executeIntent(await purchase(swap));
				assert.equal(calls[1][0], "execute");
			},
		);

	for (const swap of [false, true]) {
		it(
			"encodes the unified " + (swap ? "swap" : "direct") + " call with exact signed terms",
			async () => {
				const params = await purchase(swap);
				await service.executeIntent(params);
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

	it("submits only the wallet transaction and returns the card hash", async () => {
		const { intent } = await purchase(false);
		intent.expiresAt = new Date(Date.now() + 60000).toISOString();
		intent.quote = {
			tokenAmountAtomic: intent.feeAuthorization.amountRaw,
			payment: {
				chain: "ETHEREUM",
				network: "TESTNET",
				method: "fee-authorization",
				tokenAddress: usdc,
			},
		};
		const input = { chain: "evm", wallet: signer, intent };
		await assert.rejects(
			executeCardIntent({
				...input,
				intent: { ...intent, quote: { ...intent.quote, tokenAmountAtomic: "1" } },
			}),
			/differs/,
		);
		for (const patch of [
			{ txHash: "paid" },
			{ orderId: "done" },
			{ expiresAt: "invalid" },
			{ status: "COMPLETED" },
		]) {
			await assert.rejects(
				executeCardIntent({ ...input, intent: { ...intent, ...patch } }),
				/unpaid/,
			);
		}
		await assert.rejects(executeCardIntent({ ...input, chain: "solana" }), /Wallet chain/);
		assert.deepEqual(calls, []);
		assert.deepEqual(await executeCardIntent(input), { txHash: ethers.id("card") });
		assert.deepEqual(
			calls.map((x) => x[0]),
			["approve", "execute"],
		);
	});

	for (const [name, alter] of [
		["an old scheme", (p) => (p.intent.feeAuthorization.scheme = "EVM_CARD_V2_EIP712")],
		["a counter-era layout", (p) => (p.intent.feeAuthorization.messageLayout = "SWAP_AND_BUY_V2")],
		["an unversioned authorization", (p) => delete p.intent.feeAuthorization.messageLayout],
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
			await assert.rejects(service.executeIntent(params));
			assert.deepEqual(calls, []);
		});
});
