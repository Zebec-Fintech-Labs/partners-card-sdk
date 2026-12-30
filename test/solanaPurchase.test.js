const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { AnchorProvider, Program } = require("@coral-xyz/anchor");
const { getAssociatedTokenAddressSync } = require("@solana/spl-token");
const { ComputeBudgetProgram, Ed25519Program, Keypair } = require("@solana/web3.js");
const { ethers } = require("ethers");
const { ZEBEC_INSTANT_CARD_IDL } = require("../dist/artifacts");
const { ZebecCardSolanaService } = require("../dist/solana-services");
const {
	CARD_PROGRAM_ID,
	JUPITER_PROGRAM_ID,
	authorize,
	blockhash,
	coder,
	createSwapTransaction,
	decompile,
	deriveConfigPda,
	u64,
} = require("./helpers/solanaIntent");

describe("Solana unified card intents", () => {
	const buyer = Keypair.generate();
	const usdc = Keypair.generate().publicKey;
	const sourceMint = Keypair.generate().publicKey;
	let broadcasts, config, currentSwap, intent, program, provider, sent, service;

	function directData(amount = 12000000) {
		return Buffer.concat([usdc.toBuffer(), u64(amount)]);
	}

	function useSwap() {
		currentSwap = createSwapTransaction(buyer.publicKey);
		intent.quote.payment.tokenAddress = sourceMint.toBase58();
		intent.quote.tokenAmountAtomic = "1000000000";
		intent.feeAuthorization = {
			scheme: "SOLANA_CARD_INTENT_ED25519",
			messageLayout: "CARD_INTENT_V1",
			intentId: intent.intentId,
			paymentKind: "SWAP",
			signatureData: authorize({
				user: buyer.publicKey,
				intentId: intent.intentId,
				data: currentSwap.swapData,
				paymentKind: 1,
			}),
			swapTransactionBase64: currentSwap.serialized,
			quoteResponse: {
				inputMint: sourceMint.toBase58(),
				outputMint: usdc.toBase58(),
				inAmount: "1000000000",
			},
		};
		return currentSwap;
	}

	beforeEach(() => {
		broadcasts = 0;
		currentSwap = undefined;
		sent = undefined;
		config = {
			usdcMint: usdc,
			revenueVault: Keypair.generate().publicKey,
			cardVault: Keypair.generate().publicKey,
			feeSigner: Keypair.generate().publicKey,
			paused: false,
		};
		const wallet = {
			publicKey: buyer.publicKey,
			signTransaction: async (transaction) => {
				transaction.sign([buyer]);
				return transaction;
			},
			signAllTransactions: async (transactions) => {
				for (const transaction of transactions) transaction.sign([buyer]);
				return transactions;
			},
		};
		const connection = {
			getLatestBlockhash: async () => ({ blockhash: blockhash(), lastValidBlockHeight: 100 }),
			getAccountInfo: async (address) => {
				if (currentSwap && address.equals(currentSwap.lookupTable.key))
					return currentSwap.lookupAccountInfo;
				throw new Error(`Unexpected account lookup: ${address}`);
			},
		};
		provider = new AnchorProvider(connection, wallet, { commitment: "confirmed" });
		program = new Program(ZEBEC_INSTANT_CARD_IDL, provider);
		program.account.cardConfigV2.fetch = async () => config;
		provider.sendAndConfirm = async (transaction) => {
			sent = await wallet.signTransaction(transaction);
			broadcasts++;
			return ethers.encodeBase58(sent.signatures[0]);
		};
		service = new ZebecCardSolanaService(provider, "devnet", program);
		intent = {
			intentId: crypto.randomUUID(),
			status: "PENDING",
			quote: {
				amount: { amount: 11.88, currencyCode: "USD" },
				payment: { chain: "SOLANA", network: "TESTNET", tokenAddress: usdc.toBase58() },
				tokenAmountAtomic: "12000000",
			},
		};
		intent.feeAuthorization = {
			scheme: "SOLANA_CARD_INTENT_ED25519",
			messageLayout: "CARD_INTENT_V1",
			intentId: intent.intentId,
			paymentKind: "DIRECT",
			signatureData: authorize({
				user: buyer.publicKey,
				intentId: intent.intentId,
				data: directData(),
			}),
		};
	});

	it("executes an API intent with the user's Solana wallet and returns its signature", async () => {
		const { executeCardIntent } = require("@zebec-network/partners-card-sdk");
		const { accountInfo, encodeConfig } = require("./helpers/solanaIntent");
		const data = await encodeConfig(config);
		provider.connection.getGenesisHash = async () => "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
		provider.connection.getAccountInfoAndContext = async () => ({
			context: { slot: 1 },
			value: accountInfo(data),
		});
		const original = AnchorProvider.prototype.sendAndConfirm;
		try {
			AnchorProvider.prototype.sendAndConfirm = provider.sendAndConfirm;
			intent.expiresAt = new Date(Date.now() + 60000).toISOString();
			intent.quote.payment.method = "fee-authorization";
			const result = await executeCardIntent({
				intent,
				chain: "solana",
				network: "devnet",
				connection: provider.connection,
				wallet: provider.wallet,
			});
			assert.equal(result.txHash, ethers.encodeBase58(sent.signatures[0]));
			assert.equal(broadcasts, 1);
		} finally {
			AnchorProvider.prototype.sendAndConfirm = original;
		}
	});

	it("accepts a mainnet quote on mainnet", async () => {
		service = new ZebecCardSolanaService(provider, "mainnet-beta", program);
		intent.quote.payment.network = "MAINNET";
		await service.executeIntent({ intent });
		assert.equal(broadcasts, 1);
	});

	it("executes a direct USDC intent with the signed terms", async () => {
		const result = await service.executeIntent({ intent });
		assert.equal(result.signature, ethers.encodeBase58(sent.signatures[0]));
		const instructions = decompile(sent);
		assert.equal(instructions.length, 2);
		assert.ok(instructions[0].programId.equals(Ed25519Program.programId));
		assert.ok(instructions[1].programId.equals(CARD_PROGRAM_ID));
		const decoded = coder.instruction.decode(instructions[1].data);
		assert.equal(decoded.name, "executeCardIntent");
		const params = decoded.data.params;
		assert.deepEqual(
			params.intentId,
			Array.from(Buffer.from(intent.intentId.replaceAll("-", ""), "hex")),
		);
		assert.deepEqual(params.paymentKind, { direct: {} });
		assert.equal(params.amount.toString(), "12000000");
		assert.equal(params.swapData.length, 0);
		assert.equal(params.feeAmount.toString(), "120000");
		assert.equal(
			params.validUntil.toString(),
			Buffer.from(intent.feeAuthorization.signatureData.messageBase64, "base64")
				.readBigInt64LE(122)
				.toString(),
		);
		const keys = instructions[1].keys;
		assert.ok(keys[0].pubkey.equals(buyer.publicKey));
		assert.ok(keys[1].pubkey.equals(buyer.publicKey));
		assert.ok(keys[2].pubkey.equals(usdc));
		assert.ok(keys[3].pubkey.equals(getAssociatedTokenAddressSync(usdc, buyer.publicKey)));
		assert.ok(keys[5].pubkey.equals(deriveConfigPda()));
		assert.ok(keys[6].pubkey.equals(config.cardVault));
		assert.ok(keys[7].pubkey.equals(getAssociatedTokenAddressSync(usdc, config.cardVault, true)));
		assert.ok(keys[8].pubkey.equals(config.revenueVault));
		assert.ok(
			keys[9].pubkey.equals(getAssociatedTokenAddressSync(usdc, config.revenueVault, true)),
		);
		assert.ok(keys[12].pubkey.equals(CARD_PROGRAM_ID));
	});

	it("executes a swap with Jupiter data, accounts and surrounding instructions", async () => {
		const swap = useSwap();
		service = new ZebecCardSolanaService(provider, "devnet", program, ({ before, after }) => {
			assert.equal(before.length, 2);
			assert.ok(before[1].data.equals(swap.setup.data));
			assert.ok(after[0].data.equals(swap.cleanup.data));
			return true;
		});
		await service.executeIntent({ intent });
		const instructions = decompile(sent, [swap.lookupTable]);
		assert.ok(instructions[0].programId.equals(ComputeBudgetProgram.programId));
		assert.ok(instructions[1].data.equals(swap.setup.data));
		assert.ok(instructions.at(-1).data.equals(swap.cleanup.data));
		assert.equal(
			instructions.filter((instruction) => instruction.programId.equals(CARD_PROGRAM_ID)).length,
			1,
		);
		assert.equal(
			instructions.filter((instruction) => instruction.programId.equals(JUPITER_PROGRAM_ID)).length,
			0,
		);
		assert.equal(
			instructions.filter((instruction) =>
				instruction.programId.equals(ComputeBudgetProgram.programId),
			).length,
			1,
		);
		const executeIndex = instructions.findIndex((instruction) =>
			instruction.programId.equals(CARD_PROGRAM_ID),
		);
		assert.ok(instructions[executeIndex - 1].programId.equals(Ed25519Program.programId));
		const execute = instructions[executeIndex];
		const params = coder.instruction.decode(execute.data).data.params;
		assert.deepEqual(params.paymentKind, { swap: {} });
		assert.equal(params.amount.toString(), "0");
		assert.ok(Buffer.from(params.swapData).equals(swap.swapData));
		assert.ok(execute.keys[12].pubkey.equals(JUPITER_PROGRAM_ID));
		assert.deepEqual(
			execute.keys.slice(14).map(({ pubkey, isSigner, isWritable }) => ({
				pubkey: pubkey.toBase58(),
				isSigner,
				isWritable,
			})),
			swap.swapKeys.map(({ pubkey, isSigner, isWritable }) => ({
				pubkey: pubkey.toBase58(),
				isSigner,
				isWritable,
			})),
		);
	});

	function changeSignedByte(offset, value) {
		const signed = intent.feeAuthorization.signatureData;
		const message = Buffer.from(signed.messageBase64, "base64");
		message[offset] = value ?? message[offset] ^ 1;
		signed.messageBase64 = message.toString("base64");
	}

	for (const [name, alter, error] of [
		["an unsupported signed layout version", () => changeSignedByte(0, 3), /layout/],
		["a different signed payment kind", () => changeSignedByte(1, 1), /payment token/],
		["a different signed UUID", () => changeSignedByte(2), /intent ID/],
		["an old scheme", () => (intent.feeAuthorization.scheme = "SOLANA_CARD_V2_ED25519"), /pending/],
		[
			"a counter-based layout",
			() => (intent.feeAuthorization.messageLayout = "CARD_V2"),
			/pending/,
		],
		["an unversioned authorization", () => delete intent.feeAuthorization.messageLayout, /pending/],
		["a non-pending intent", () => (intent.status = "COMPLETED"), /pending intent/],
		[
			"another intent's authorization",
			() => (intent.feeAuthorization.intentId = crypto.randomUUID()),
			/pending/,
		],
		["a missing quote", () => delete intent.quote, /accepted quote/],
		["unapproved swap setup and cleanup", useSwap, /Unapproved swap/],
		["a mainnet quote on devnet", () => (intent.quote.payment.network = "MAINNET"), /network/],
		[
			"a testnet quote on mainnet",
			() => (service = new ZebecCardSolanaService(provider, "mainnet-beta", program)),
			/network/,
		],
		["an unknown quote network", () => (intent.quote.payment.network = "DEVNET"), /network/],
		["a missing quote network", () => delete intent.quote.payment.network, /network/],
		["an EVM quote", () => (intent.quote.payment.chain = "ETHEREUM"), /network/],
		[
			"another wallet's authorization",
			() =>
				(intent.feeAuthorization.signatureData = authorize({
					user: sourceMint,
					intentId: intent.intentId,
					data: directData(),
				})),
			/connected wallet/,
		],
		[
			"an expired authorization",
			() =>
				(intent.feeAuthorization.signatureData = authorize({
					user: buyer.publicKey,
					intentId: intent.intentId,
					data: directData(),
					expiresIn: -1,
				})),
			/expired/,
		],
		[
			"an invalid UUID",
			() => {
				intent.intentId = "intent";
				intent.feeAuthorization.intentId = "intent";
			},
			/UUID/,
		],
		[
			"the wrong purchase PDA",
			() =>
				(intent.feeAuthorization.signatureData = authorize({
					user: buyer.publicKey,
					intentId: intent.intentId,
					data: directData(),
					purchasePda: sourceMint,
				})),
			/purchase account/,
		],
		["a paused config", () => (config.paused = true), /paused/],
		[
			"a mismatched payment kind",
			() => (intent.feeAuthorization.paymentKind = "SWAP"),
			/payment token/,
		],
		[
			"a swap transaction on a direct quote",
			() => (intent.feeAuthorization.swapTransactionBase64 = "eA=="),
			/direct USDC/,
		],
		[
			"an altered amount",
			() => (intent.quote.tokenAmountAtomic = "13000000"),
			/payment instruction/,
		],
		[
			"an excessive fee",
			() =>
				(intent.feeAuthorization.signatureData = authorize({
					user: buyer.publicKey,
					intentId: intent.intentId,
					data: directData(),
					fee: 12000000,
				})),
			/payment amount/,
		],
		[
			"an unknown message layout",
			() =>
				(intent.feeAuthorization.signatureData.messageBase64 =
					Buffer.alloc(136).toString("base64")),
			/layout/,
		],
		[
			"a swap without its transaction",
			() => {
				useSwap();
				delete intent.feeAuthorization.swapTransactionBase64;
			},
			/swap quote/,
		],
		[
			"a swap with another amount",
			() => {
				useSwap();
				intent.feeAuthorization.quoteResponse.inAmount = "2";
			},
			/Swap route/,
		],
		[
			"a swap with altered signed data",
			() => {
				useSwap();
				intent.feeAuthorization.signatureData = authorize({
					user: buyer.publicKey,
					intentId: intent.intentId,
					data: Buffer.from("another-route"),
					paymentKind: 1,
				});
			},
			/payment instruction/,
		],
		[
			"a swap paid by another wallet",
			() => {
				useSwap();
				intent.feeAuthorization.swapTransactionBase64 = createSwapTransaction(
					Keypair.generate().publicKey,
				).serialized;
			},
			/fee payer/,
		],
	])
		it("rejects " + name + " before wallet approval", async () => {
			alter();
			await assert.rejects(service.executeIntent({ intent }), error);
			assert.equal(broadcasts, 0);
		});
});
