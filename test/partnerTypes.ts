// Compile against the built package as a partner would.
import type {
	PartnerOrderIntent,
	PartnerSession,
	PartnerQuote,
} from "@zebec-network/partners-card-sdk/server";

declare const session: PartnerSession, intent: PartnerOrderIntent, quote: PartnerQuote;
const auth = intent.feeAuthorization;
if (auth?.scheme === "EVM_CARD_V2_EIP712") {
	BigInt(auth.nonce);
	const layout: "DIRECT_PAYMENT_V2" | "SWAP_AND_BUY_V2" = auth.messageLayout;
	void layout;
}
if (auth?.scheme === "SOLANA_CARD_V2_ED25519") {
	const purchaseCounter = Number(auth.nextCardCounter);
	if (Number.isSafeInteger(purchaseCounter))
		session.confirmOrder("reload", intent.intentId, { txHash: "signature", purchaseCounter });
}
if (quote.netAmountAtomic && quote.feeAmountAtomic) {
	const total: bigint = BigInt(quote.netAmountAtomic) + BigInt(quote.feeAmountAtomic);
	void total;
}
