const crypto = require("node:crypto");
const { Program } = require("@coral-xyz/anchor");
const {
	AddressLookupTableAccount,
	ComputeBudgetProgram,
	PublicKey,
	SystemProgram,
	TransactionInstruction,
	TransactionMessage,
	VersionedTransaction,
} = require("@solana/web3.js");
const { ZEBEC_INSTANT_CARD_IDL } = require("../../dist/artifacts");

const CARD_PROGRAM_ID = new PublicKey(ZEBEC_INSTANT_CARD_IDL.address);
const CONFIG_PROGRAM_ID = new PublicKey("zCNFkvPNsC72zcFZQ6R2ogGpN8BPE124y4bAJhCD2QC");
const JUPITER_PROGRAM_ID = new PublicKey("JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4");
const { coder } = new Program(ZEBEC_INSTANT_CARD_IDL, {});

const u64 = (value) => {
	const buffer = Buffer.alloc(8);
	buffer.writeBigUInt64LE(BigInt(value));
	return buffer;
};
const intentBytes = (intentId) => Buffer.from(intentId.replaceAll("-", ""), "hex");
const blockhash = () => require("ethers").ethers.encodeBase58(crypto.randomBytes(32));

function derivePurchasePda(user, intentId) {
	return PublicKey.findProgramAddressSync(
		[Buffer.from("user_card_intent"), user.toBuffer(), intentBytes(intentId)],
		CARD_PROGRAM_ID,
	)[0];
}

function deriveConfigPda() {
	return PublicKey.findProgramAddressSync([Buffer.from("card_config_v2")], CONFIG_PROGRAM_ID)[0];
}

function authorize({
	user,
	intentId,
	data,
	paymentKind = 0,
	purchasePda = derivePurchasePda(user, intentId),
	fee = 120000,
	expiresIn = 300,
}) {
	const validUntil = Math.floor(Date.now() / 1000) + expiresIn;
	const message = Buffer.concat([
		Buffer.from([4, paymentKind]),
		Buffer.from(intentId.replaceAll("-", ""), "hex"),
		user.toBuffer(),
		crypto.createHash("sha256").update(data).digest(),
		u64(fee),
		purchasePda.toBuffer(),
		u64(validUntil),
	]);
	return {
		messageBase64: message.toString("base64"),
		signatureBase64: crypto.randomBytes(64).toString("base64"),
	};
}

const encodeConfig = (config) => coder.accounts.encode("cardConfigV2", config);
const accountInfo = (data, owner = CONFIG_PROGRAM_ID) => ({
	data,
	owner,
	executable: false,
	lamports: 1,
});

function lookupTableData(addresses) {
	const metadata = Buffer.alloc(56);
	metadata.writeUInt32LE(1, 0);
	metadata.writeBigUInt64LE(2n ** 64n - 1n, 4);
	return Buffer.concat([metadata, ...addresses.map((address) => address.toBuffer())]);
}

function createSwapTransaction(user) {
	const lookedUpAccount = require("@solana/web3.js").Keypair.generate().publicKey;
	const lookupKey = require("@solana/web3.js").Keypair.generate().publicKey;
	const lookupTable = new AddressLookupTableAccount({
		key: lookupKey,
		state: {
			deactivationSlot: 2n ** 64n - 1n,
			lastExtendedSlot: 0,
			lastExtendedSlotStartIndex: 0,
			addresses: [lookedUpAccount],
		},
	});
	const swapData = Buffer.from("jupiter-route");
	const setup = SystemProgram.transfer({
		fromPubkey: user,
		toPubkey: require("@solana/web3.js").Keypair.generate().publicKey,
		lamports: 1,
	});
	const cleanup = new TransactionInstruction({
		programId: SystemProgram.programId,
		keys: [{ pubkey: user, isSigner: true, isWritable: true }],
		data: Buffer.from([2]),
	});
	const swap = new TransactionInstruction({
		programId: JUPITER_PROGRAM_ID,
		keys: [
			{ pubkey: lookedUpAccount, isSigner: false, isWritable: true },
			{ pubkey: user, isSigner: true, isWritable: true },
		],
		data: swapData,
	});
	const message = new TransactionMessage({
		payerKey: user,
		recentBlockhash: blockhash(),
		instructions: [
			ComputeBudgetProgram.setComputeUnitLimit({ units: 400000 }),
			setup,
			swap,
			cleanup,
		],
	}).compileToV0Message([lookupTable]);
	return {
		serialized: Buffer.from(new VersionedTransaction(message).serialize()).toString("base64"),
		swapData,
		swapKeys: swap.keys,
		setup,
		cleanup,
		lookupTable,
		lookupAccountInfo: accountInfo(lookupTableData([lookedUpAccount]), lookupKey),
	};
}

function decompile(transaction, lookupTables = []) {
	return TransactionMessage.decompile(transaction.message, {
		addressLookupTableAccounts: lookupTables,
	}).instructions;
}

module.exports = {
	CARD_PROGRAM_ID,
	CONFIG_PROGRAM_ID,
	JUPITER_PROGRAM_ID,
	accountInfo,
	authorize,
	blockhash,
	coder,
	createSwapTransaction,
	decompile,
	deriveConfigPda,
	derivePurchasePda,
	encodeConfig,
	u64,
};
