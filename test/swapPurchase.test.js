const assert = require("node:assert/strict");
const { ethers } = require("ethers");
const {
	ZebecCardEvmService,
	ZEBEC_CARD_ADDRESS,
	USDC_ADDRESS,
	ZebecCard__factory,
	ERC20__factory,
	fromPartnerSwapParams,
} = require("../dist");

describe("EVM signed card purchases", () => {
	let chainId;
	let proxy;
	let usdc;
	const token = "0x1111111111111111111111111111111111111111";
	const executor = "0x2222222222222222222222222222222222222222";
	const buyer = ethers.Wallet.createRandom();
	const authority = ethers.Wallet.createRandom();
	const cardConnect = ZebecCard__factory.connect;
	const tokenConnect = ERC20__factory.connect;
	const getProfile = async () => ({ email: "CardHolder@example.org" });
	let calls, signer, service;
	beforeEach(() => {
		chainId = 11155111;
		proxy = ZEBEC_CARD_ADDRESS[chainId];
		usdc = USDC_ADDRESS[chainId];
		calls = [];
		signer = {
			getAddress: async () => buyer.address,
			provider: { getNetwork: async () => ({ chainId: BigInt(chainId) }) },
		};
		service = new ZebecCardEvmService(signer, { getProfile, getProfile });
		ZebecCard__factory.connect = () => ({
			cardConfig: async () => ({ usdcAddress: usdc, minCardAmount: 1n, maxCardAmount: 10n ** 22n }),
			nonces: async () => 0n,
			admin: async () => authority.address,
			buyCardDirectV2: async (...args) => calls.push(["direct", ...args]),
			swapAndBuyV2: async (...args) => calls.push(["swap", ...args]),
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
		const auth = {
			scheme: "EVM_CARD_V2_EIP712",
			messageLayout: swap ? "SWAP_AND_BUY_V2" : "DIRECT_PAYMENT_V2",
			intentId: "intent",
			chainId: String(chainId),
			contractAddress: proxy,
			userAddress: buyer.address,
			tokenAddress: swap ? token : usdc,
			usdcAddress: usdc,
			amountRaw: String(amount),
			minReturnAmountRaw: "10000000",
			feeAmountRaw: "10000",
			nonce: "0",
			signatureData: { signature, validUntil: String(validUntil) },
		};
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
		return {
			intent: {
				status: "PENDING",
				intentId: "intent",
				cardProgram: "new-region-carbon",
				feeAuthorization: auth,
			},
			route,
		};
	}

	for (const swap of [false, true])
		it(
			"automatically selects " + (swap ? "swap" : "direct") + " from the signed intent",
			async () => {
				const { route, ...input } = await purchase(swap);
				let resolved = 0;
				const cards = new ZebecCardEvmService(signer, {
					getProfile,
					resolveSwapRoute: async (request) => {
						resolved++;
						assert.deepEqual(request, {
							intentId: "intent",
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
				assert.equal(calls[1][0], swap ? "swap" : "direct");
			},
		);
	it("rejects an unavailable resolved route before approval", async () => {
		const { route, ...input } = await purchase(true);
		const cards = new ZebecCardEvmService(signer, {
			getProfile,
			resolveSwapRoute: async () => undefined,
		});
		await assert.rejects(cards.purchaseCard(input), /Swap route unavailable/);
		assert.deepEqual(calls, []);
	});
	for (const swap of [false, true])
		it("uses the selected Silver issuance program for " + (swap ? "swap" : "direct"), async () => {
			const input = await purchase(swap);
			input.intent.cardProgram = "new-silver-program";
			await service.purchaseCard(input);
			assert.equal(calls[1].at(-4), "non_reloadable");
		});
	it("rejects a missing profile email before approval", async () => {
		const cards = new ZebecCardEvmService(signer, { getProfile: async () => ({}) });
		await assert.rejects(cards.purchaseCard(await purchase(false)), /cardholder email/);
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
	it("blocks the current BSC testnet implementation before wallet writes", async () => {
		bscTestnet("0x6000");
		await assert.rejects(service.purchaseCard(await purchase(false)), /awaiting the expiring v2/);
		assert.deepEqual(calls, []);
	});
	for (const swap of [false, true])
		it(
			"accepts a BSC testnet proxy upgraded to both selectors: " + (swap ? "swap" : "direct"),
			async () => {
				bscTestnet("0x63decbb73d146359dbfe4114");
				await service.purchaseCard(await purchase(swap));
				assert.equal(calls[1][0], swap ? "swap" : "direct");
			},
		);
	for (const swap of [false, true]) {
		it(
			"encodes the deployed " + (swap ? "swap" : "direct") + " selector with exact signed terms",
			async () => {
				const params = await purchase(swap);
				await service.purchaseCard(params);
				const auth = params.intent.feeAuthorization;
				assert.deepEqual(calls[0], ["approve", proxy, BigInt(auth.amountRaw), { chainId }]);
				const [method, ...args] = calls[1];
				args.pop();
				assert.equal(method, swap ? "swap" : "direct");
				const abi = ZebecCard__factory.createInterface();
				const data = abi.encodeFunctionData(swap ? "swapAndBuyV2" : "buyCardDirectV2", args);
				assert.equal(data.slice(0, 10), swap ? "0x59dbfe41" : "0xdecbb73d");
				assert.deepEqual(args.slice(-5), [
					10000n,
					BigInt(auth.signatureData.validUntil),
					"reloadable",
					ethers.sha256(ethers.toUtf8Bytes("CardHolder@example.org")).slice(2),
					auth.signatureData.signature,
				]);
			},
		);
	}
	for (const [programId, type] of [
		["carbon-intl", "reloadable"],
		["silver-regional-na", "non_reloadable"],
	])
		it(`uses the quote's ${programId} program when cardProgram is absent`, async () => {
			const params = await purchase(false);
			delete params.intent.cardProgram;
			params.intent.quote = { programId };
			await service.purchaseCard(params);
			const call = calls.find(([method]) => method === "direct");
			assert.ok(call.includes(type));
		});
	for (const [name, alter] of [
		[
			"unsupported network",
			() => {
				signer.provider.getNetwork = async () => ({ chainId: 80002n });
			},
		],
		["expired authorization", (p) => (p.intent.feeAuthorization.signatureData.validUntil = "1")],
		["altered fee", (p) => (p.intent.feeAuthorization.feeAmountRaw = "10001")],
		["stale nonce", (p) => (p.intent.feeAuthorization.nonce = "1")],
		["wrong buyer", (p) => (p.intent.feeAuthorization.userAddress = token)],
		["wrong recipient contract", (p) => (p.route.description.dstReceiver = token)],
		["insufficient minimum output", (p) => (p.route.description.minReturnAmount -= 1n)],
		["wrong route amount", (p) => (p.route.description.amount += 1n)],
		["missing program", (p) => delete p.intent.cardProgram],
		["conflicting quote program", (p) => (p.intent.quote = { programId: "silver-regional-na" })],
		[
			"untyped quote program",
			(p) => {
				delete p.intent.cardProgram;
				p.intent.quote = { programId: "regional-new" };
			},
		],
		["empty program id", (p) => (p.intent.cardProgram = "")],
		["untyped program", (p) => (p.intent.cardProgram = "regional-new")],
		["ambiguous program", (p) => (p.intent.cardProgram = "silver-carbon")],
		["partial type match", (p) => (p.intent.cardProgram = "silverware")],
		[
			"old object response",
			(p) => (p.intent.cardProgram = { programId: "carbon-intl", type: "carbon" }),
		],
		["missing route", (p) => delete p.route],
	])
		it("rejects " + name + " before wallet writes", async () => {
			const params = await purchase(true);
			alter(params);
			await assert.rejects(service.purchaseCard(params));
			assert.deepEqual(calls, []);
		});
});
