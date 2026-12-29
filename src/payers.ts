import { AnchorProvider } from "@coral-xyz/anchor";
import { Connection, Transaction, VersionedTransaction } from "@solana/web3.js";
import { ethers } from "ethers";

import { SupportedEvmChain, parseSupportedChain } from "./chains.js";
import { PartnerIntent } from "./partner-api-client.js";
import { EvmCardPurchase, EvmCardServiceOptions, ZebecCardEvmService } from "./services.js";
import {
	AnchorWallet,
	type ApproveSwapInstructions,
	SolanaCardPurchase,
	SolanaNetwork,
	ZebecCardSolanaService,
} from "./solana-services.js";

export interface SubmittedPayment {
	txHash: string;
	/** Legacy Solana purchase index. Unified intents confirm with only the transaction hash. */
	purchaseCounter?: number;
	/** Solana blockhash, used to tell a dropped transaction from a slow one. */
	blockhash?: string;
}

export interface PayerAccount {
	/** Chain and network, for example `eip155:1`. */
	id: string;
	address: string;
	/** Partner API chain name used for program discovery. */
	sourceChain: string;
}

/** Records payment progress so an interrupted order is never paid twice. */
export interface PaymentRecorder {
	/** Called before a wallet request whose transaction hash is only known afterwards. */
	starting(): Promise<void>;
	/** Called when that request certainly sent nothing. */
	notSent(): Promise<void>;
	submitted(payment: SubmittedPayment): Promise<void>;
}

/** Wallet and chain operations used by `ZebecCardClient`. */
export interface CardPayer {
	getAccount(): Promise<PayerAccount>;
	isSameToken(a: string, b: string): boolean;
	/** Signs the quote's message in the encoding the Partner API expects. */
	signMessage(message: string): Promise<string>;
	/** Rejects only if no transaction was submitted, or if its outcome was left as `starting`. */
	pay(intent: PartnerIntent, recorder: PaymentRecorder): Promise<SubmittedPayment>;
	/** Rejects when the outcome is still undecided. */
	waitForPayment(payment: SubmittedPayment): Promise<"confirmed" | "failed">;
}

const EVM_SOURCE_CHAINS: Record<SupportedEvmChain, string> = {
	[SupportedEvmChain.Mainnet]: "ETHEREUM",
	[SupportedEvmChain.Sepolia]: "ETHEREUM",
	[SupportedEvmChain.Base]: "BASE",
	[SupportedEvmChain.Bsc]: "BINANCE",
	[SupportedEvmChain.BscTestnet]: "BINANCE",
	[SupportedEvmChain.Polygon]: "POLYGON",
};

export interface EvmPayerOptions {
	/** Supplies the executable route when paying with a token other than USDC. */
	resolveSwapRoute?: EvmCardServiceOptions["resolveSwapRoute"];
	/** Wrap missing wrapped-native balance from native currency. */
	wrapNative?: boolean;
	/** Overrides the Partner API chain name derived from the wallet's chain ID. */
	sourceChain?: string;
	/** Block confirmations to wait for. Defaults to 1. */
	confirmations?: number;
	/** How long to wait for the payment. Defaults to 5 minutes. */
	timeoutMs?: number;
}

// ethers errors raised before broadcast, or when the node refused the transaction.
const UNSENT_CODES = ["ACTION_REJECTED", "INSUFFICIENT_FUNDS", "CALL_EXCEPTION"] as const;

/** Reports the card contract call to the recorder. Approvals and wraps pass through. */
function trackCardCall(signer: ethers.Signer, contract: string, recorder: PaymentRecorder) {
	const sendTransaction: ethers.Signer["sendTransaction"] = async (transaction) => {
		if (
			typeof transaction.to !== "string" ||
			transaction.to.toLowerCase() !== contract.toLowerCase()
		)
			return signer.sendTransaction(transaction);
		await recorder.starting();
		try {
			return await signer.sendTransaction(transaction);
		} catch (error) {
			if (UNSENT_CODES.some((code) => ethers.isError(error, code))) await recorder.notSent();
			throw error;
		}
	};
	return new Proxy(signer, {
		get(target, property) {
			if (property === "sendTransaction") return sendTransaction;
			const value = Reflect.get(target, property, target);
			// Wallet methods use private fields, which are unavailable on a proxy.
			return typeof value === "function" ? value.bind(target) : value;
		},
	});
}

/** Pays card orders with an ethers signer connected to a supported EVM chain. */
export function evmPayer(signer: ethers.Signer, options: EvmPayerOptions = {}): CardPayer {
	const requireProvider = () => {
		if (!signer.provider) throw new Error("A connected wallet is required");
		return signer.provider;
	};
	return {
		async getAccount() {
			const network = await requireProvider().getNetwork();
			const chainId = parseSupportedChain(Number(network.chainId));
			return {
				id: `eip155:${chainId}`,
				address: ethers.getAddress(await signer.getAddress()),
				sourceChain: options.sourceChain ?? EVM_SOURCE_CHAINS[chainId],
			};
		},
		isSameToken: (a, b) => a.toLowerCase() === b.toLowerCase(),
		signMessage: (message) => signer.signMessage(message),
		async pay(intent, recorder) {
			const purchase = intent as EvmCardPurchase["intent"];
			const contract = purchase.feeAuthorization?.contractAddress ?? "";
			const service = new ZebecCardEvmService(trackCardCall(signer, contract, recorder), {
				resolveSwapRoute: options.resolveSwapRoute,
			});
			const transaction = await service.purchaseCard({
				intent: purchase,
				wrapNative: options.wrapNative,
			});
			const payment = { txHash: transaction.hash };
			// Already broadcast: a storage failure must not hide the hash, so carry on to confirmation.
			await recorder.submitted(payment).catch(() => undefined);
			return payment;
		},
		async waitForPayment({ txHash }) {
			const receipt = await requireProvider().waitForTransaction(
				txHash,
				options.confirmations ?? 1,
				options.timeoutMs ?? 5 * 60_000,
			);
			if (!receipt) throw new Error(`Transaction ${txHash} was not found`);
			return receipt.status === 1 ? "confirmed" : "failed";
		},
	};
}

/** The wallet methods used here, as exposed by Solana wallet adapters. */
export interface SolanaPayerWallet extends AnchorWallet {
	signMessage(message: Uint8Array): Promise<Uint8Array>;
}

export interface SolanaPayerOptions {
	wallet: SolanaPayerWallet;
	connection: Connection;
	network: SolanaNetwork;
	approveSwapInstructions?: ApproveSwapInstructions;
	/** How long to wait for finalization. Defaults to 5 minutes. */
	timeoutMs?: number;
	/** Delay between status checks. Defaults to 3 seconds. */
	pollIntervalMs?: number;
}

/** Pays card orders with a Solana wallet and the bundled Zebec Instant Card IDL. */
export function solanaPayer({
	wallet,
	connection,
	network,
	approveSwapInstructions,
	timeoutMs = 5 * 60_000,
	pollIntervalMs = 3000,
}: SolanaPayerOptions): CardPayer {
	const address = wallet.publicKey.toBase58();
	let onSigned: ((transaction: unknown) => Promise<void>) | undefined;
	const signTransaction = async <T extends Transaction | VersionedTransaction>(
		transaction: T,
	): Promise<T> => {
		const signed = await wallet.signTransaction(transaction);
		await onSigned?.(signed);
		return signed;
	};
	const trackedWallet: AnchorWallet = {
		publicKey: wallet.publicKey,
		signTransaction,
		async signAllTransactions(transactions) {
			const signed = [];
			for (const transaction of transactions) signed.push(await signTransaction(transaction));
			return signed;
		},
	};
	const provider = new AnchorProvider(connection, trackedWallet, {
		commitment: "confirmed",
	});
	const solanaService = new ZebecCardSolanaService(
		provider,
		network,
		undefined,
		approveSwapInstructions,
	);

	return {
		async getAccount() {
			return { id: `solana:${network}`, address, sourceChain: "SOLANA" };
		},
		isSameToken: (a, b) => a === b,
		async signMessage(message) {
			const signature = await wallet.signMessage(new TextEncoder().encode(message));
			return ethers.encodeBase64(signature);
		},
		async pay(intent, recorder) {
			if (onSigned) throw new Error("Another payment is in progress on this wallet");
			const purchase = intent as SolanaCardPurchase["intent"];
			let payment: SubmittedPayment | undefined;
			// Saved before broadcast: if saving fails, the signed transaction is never sent.
			onSigned = async (transaction) => {
				const { signatures, message } = transaction as {
					signatures: Uint8Array[];
					message: { recentBlockhash: string };
				};
				const signature = signatures[0];
				if (signature?.length !== 64 || signature.every((byte) => byte === 0))
					throw new Error("The wallet did not sign the card payment");
				const signed = {
					txHash: ethers.encodeBase58(signature),
					blockhash: message.recentBlockhash,
				};
				await recorder.submitted(signed);
				payment = signed;
			};
			try {
				await solanaService.purchaseCard({ intent: purchase });
			} catch (error) {
				// Once signed, only the chain can tell whether the payment landed.
				if (!payment) throw error;
			} finally {
				onSigned = undefined;
			}
			if (!payment) throw new Error("The Solana provider must use its wallet to sign transactions");
			return payment;
		},
		async waitForPayment({ txHash, blockhash }) {
			const deadline = Date.now() + timeoutMs;
			for (;;) {
				// Read validity first: if the blockhash is dead, a later empty status is conclusive.
				const live = blockhash
					? (await connection.isBlockhashValid(blockhash, { commitment: "finalized" })).value
					: true;
				const { value } = await connection.getSignatureStatuses([txHash], {
					searchTransactionHistory: true,
				});
				const status = value[0];
				if (status?.confirmationStatus === "finalized") return status.err ? "failed" : "confirmed";
				if (!status && !live) return "failed";
				if (Date.now() >= deadline) throw new Error(`Timed out waiting for transaction ${txHash}`);
				await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
			}
		},
	};
}
