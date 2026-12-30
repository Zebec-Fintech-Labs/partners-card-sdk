import { TESTNET_CHAINIDS } from "./chains.js";
import type { Signer } from "ethers";
import { AnchorProvider } from "@coral-xyz/anchor";
import type { Connection } from "@solana/web3.js";
import {
	ZebecCardEvmService,
	type EvmCardPurchase,
	type EvmCardServiceOptions,
} from "./services.js";
import {
	ZebecCardSolanaService,
	type AnchorWallet,
	type ApproveSwapInstructions,
	type SolanaNetwork,
} from "./solana-services.js";
import type { PartnerOrderIntent } from "./partner-api-types.js";

export type { PartnerOrderIntent } from "./partner-api-types.js";
export type { EvmSwapRoute } from "./services.js";
export type { AnchorWallet } from "./solana-services.js";

export type CardTransaction = { intent: PartnerOrderIntent } & (
	| ({ chain: "evm"; wallet: Signer } & EvmCardServiceOptions & Omit<EvmCardPurchase, "intent">)
	| {
			chain: "solana";
			wallet: AnchorWallet;
			connection: Connection;
			network: SolanaNetwork;
			approveSwapInstructions?: ApproveSwapInstructions;
	  }
);

/** Execute a reserved purchase or reload with the user's wallet. No Partner API calls. */
export async function executeCardIntent(input: CardTransaction): Promise<{ txHash: string }> {
	const { intent } = input;
	const auth = intent.feeAuthorization;
	if (
		intent.status !== "PENDING" ||
		intent.orderId ||
		intent.txHash ||
		!(Date.parse(intent.expiresAt) > Date.now()) ||
		!auth ||
		auth.intentId !== intent.intentId
	)
		throw new Error("Expected an unpaid, unexpired card intent");
	const quote = intent.quote;
	if (quote && quote.payment?.method !== "fee-authorization")
		throw new Error("This quote does not authorize a card contract payment");
	if (
		input.chain === "evm" &&
		(auth.scheme === "EVM_CARD_INTENT_EIP712" || auth.scheme === "EVM_CARD_V2_EIP712")
	) {
		const chainId = Number(auth.chainId);
		const network = TESTNET_CHAINIDS.includes(chainId) ? "TESTNET" : "MAINNET";
		const sourceChain: Record<number, string> = {
			1: "ETHEREUM",
			11155111: "ETHEREUM",
			8453: "BASE",
			84532: "BASE",
			56: "BINANCE",
			97: "BINANCE",
			137: "POLYGON",
		};
		if (
			quote &&
			(quote.payment?.chain !== sourceChain[chainId] ||
				quote.payment.network !== network ||
				quote.tokenAmountAtomic !== auth.amountRaw ||
				(quote.payment.tokenAddress === "native"
					? !input.wrapNative
					: quote.payment.tokenAddress.toLowerCase() !== auth.tokenAddress.toLowerCase()))
		)
			throw new Error("Payment differs from the quoted token or amount");
		const service = new ZebecCardEvmService(input.wallet, {
			baseSepoliaCardAddress: input.baseSepoliaCardAddress,
			resolveSwapRoute: input.resolveSwapRoute,
		});
		const tx = await service.executeIntent({
			intent: { ...intent, feeAuthorization: auth },
			route: input.route,
			v2EmailHash: input.v2EmailHash,
			wrapNative: input.wrapNative,
			swapValueWei: input.swapValueWei,
		});
		return { txHash: tx.hash };
	}
	if (input.chain === "solana" && auth.scheme === "SOLANA_CARD_V2_ED25519")
		throw new Error("Use a CARD_V2 Solana wallet and confirm with purchaseCounter");
	if (input.chain === "solana" && auth.scheme === "SOLANA_CARD_INTENT_ED25519") {
		if (!quote?.payment || !quote.payment.tokenAddress)
			throw new Error("Missing Solana payment quote");
		if (input.network !== "devnet" && input.network !== "mainnet-beta")
			throw new Error("Unsupported Solana network");
		const genesis = await input.connection.getGenesisHash();
		if (
			genesis !==
			(input.network === "devnet"
				? "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG"
				: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d")
		)
			throw new Error("Solana RPC network mismatch");
		const provider = new AnchorProvider(input.connection, input.wallet, {
			commitment: "confirmed",
		});
		const service = new ZebecCardSolanaService(
			provider,
			input.network,
			undefined,
			input.approveSwapInstructions,
		);
		const { signature } = await service.executeIntent({
			intent: { ...intent, quote: { ...quote, payment: quote.payment }, feeAuthorization: auth },
		});
		return { txHash: signature };
	}
	throw new Error("Wallet chain does not match the card authorization");
}
