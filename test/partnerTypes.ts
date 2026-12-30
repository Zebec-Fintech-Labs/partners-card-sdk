// Compile against the built package as a partner would.
import type {
	PartnerOrderIntent,
	PartnerSession,
	PartnerQuote,
} from "@zebec-network/partners-card-sdk/server";

declare const session: PartnerSession, intent: PartnerOrderIntent, quote: PartnerQuote;
const auth = intent.feeAuthorization;
if (auth?.scheme === "EVM_CARD_INTENT_EIP712" || auth?.scheme === "SOLANA_CARD_INTENT_ED25519") {
	const layout: "CARD_INTENT_V1" = auth.messageLayout;
	void layout;
	session.confirmOrder("reload", intent.intentId, { txHash: "signature" });
}
if (quote.netAmountAtomic && quote.feeAmountAtomic) {
	const total: bigint = BigInt(quote.netAmountAtomic) + BigInt(quote.feeAmountAtomic);
	void total;
}
