# Zebec Partners Card SDK

| Import | Responsibility |
| --- | --- |
| `@zebec-network/partners-card-sdk/server` | Call Partner API v1 from your backend with `PartnerApi` and a delegated `PartnerSession`. |
| `@zebec-network/partners-card-sdk` | Run `executeCardIntent` with an authorized intent and the user's EVM or Solana wallet. |

Use either part independently. If your backend already calls the Partner API over HTTP, pass the returned intent to the wallet runner directly. Your application controls consent, storage, confirmation and status checks.

## Install the preview

Run `yarn install --frozen-lockfile` and `npm pack` in this checkout with Node.js 22. Install the resulting tarball in your application.

```sh
npm install /path/to/zebec-network-partners-card-sdk-2.0.0.tgz
```

## 1. Request a quote on your backend

Keep the partner key and secret on your server. Use your assigned HTTPS origin without a path. Call `api.sendOtp({ email })` and then `api.verifyOtp({ email, code })` to obtain the cardholder's delegated access token. Keep each token bound to the authenticated customer.

```ts
import { PartnerApi } from "@zebec-network/partners-card-sdk/server";

const api = new PartnerApi({
  origin: process.env.PARTNER_API_ORIGIN!,
  keyId: process.env.PARTNER_KEY_ID!,
  secret: process.env.PARTNER_SECRET!,
});

export async function requestQuote(
  accessToken: string,
  programId: string,
  sourceChain: string,
  sourceTokenMint: string,
  sourceAmount: string,
  buyerAddress: string,
  cardId?: string,
) {
  const session = api.withSession(accessToken);
  const input = { programId, sourceChain, sourceTokenMint, sourceAmount, buyerAddress };
  return cardId
    ? session.quoteOrder("reload", { ...input, cardId })
    : session.quoteOrder("create", input);
}
```

- Use `session.getProfile()` and `session.updateProfile(fields)` to complete the customer's profile for issuance.
- Choose a program and token from `session.listPrograms(operation, sourceChain)`. Pass the exact token amount as a decimal string, such as `"50"`. For a reload, choose an eligible card from `session.listCards()` and use its program ID.
- For direct Solana USDC Silver issuance in USD, you can supply `targetAmount` instead of `sourceAmount`. The quote returns `feeAmountAtomic` and `netAmountAtomic` as decimal strings in USDC base units.
- Use the API chain names `ETHEREUM`, `BINANCE`, `BASE` or `SOLANA` for the wallet runner. Availability depends on the partner and network.

## 2. Reserve the intent

Show the token debit, card credit, fees and currency. Have the user's wallet sign the exact `quote.signingMessage` after approval. Use the EVM message signature in hex or the Solana signature in base64.

```ts
import type { PartnerSession, PartnerOrderOperation } from "@zebec-network/partners-card-sdk/server";

export function reserve(
  session: PartnerSession,
  operation: PartnerOrderOperation,
  quoteId: string,
  signature: string,
) {
  return session.reserveOrder(operation, { quoteId, signature });
}
```

Store the operation and intent ID. Pass the entire response, including the quote and fee authorization, to the user's wallet application. Check that the response matches the accepted quote. The runner accepts `CARD_INTENT_V1` for EVM and Solana, plus `DIRECT_PAYMENT_V2` and `SWAP_AND_BUY_V2` for EVM. Deposit and checkout payments follow their own API instructions.

## 3. Execute the contract transaction with the user's wallet

The runner makes no Partner API requests. It requires no partner credentials. Both issuance and reload use the same method. The intent identifies the operation.

### EVM

```ts
import { executeCardIntent, type PartnerOrderIntent, type EvmSwapRoute } from "@zebec-network/partners-card-sdk";
import type { Signer } from "ethers";

export function payEvm(
  intent: PartnerOrderIntent,
  wallet: Signer,
  options: { baseSepoliaCardAddress?: string; v2EmailHash?: string; route?: EvmSwapRoute; wrapNative?: boolean } = {},
) {
  return executeCardIntent({ ...options, chain: "evm", intent, wallet });
}
```

Use a connected ethers v6 signer. The wallet may request an ERC-20 approval before `executeCardIntent`. The returned `txHash` identifies the submitted card transaction. Save it immediately, then verify a successful receipt on the selected network before confirmation.

If the scheme is `EVM_CARD_V2_EIP712`, pass `v2EmailHash` from the authenticated backend. Compute it with Node's `createHash("sha256").update((await session.getProfile()).email, "utf8").digest("hex")` using `createHash` from `node:crypto`. The hash is public on chain. The SDK derives the contract card type from the quoted Silver or Carbon program and checks the contract admin signature and buyer nonce.

V2 signatures cover the tokens, input amount, fee, expiry and nonce. They omit the route, minimum output and intent ID. Use a trusted route provider, verify the minimum against the original reservation and keep the reservation bound to the authenticated customer.

For Base Sepolia, supply an independently verified `baseSepoliaCardAddress` and pay with direct USDC. For supported EVM swaps, supply `route` or `resolveSwapRoute` with the authorized route in base units. Enable `wrapNative` only with the user's consent.

### Solana

```ts
import { executeCardIntent, type AnchorWallet, type PartnerOrderIntent } from "@zebec-network/partners-card-sdk";
import type { Connection } from "@solana/web3.js";

export function paySolana(
  intent: PartnerOrderIntent,
  wallet: AnchorWallet,
  connection: Connection,
  network: "devnet" | "mainnet-beta",
) {
  return executeCardIntent({ chain: "solana", intent, wallet, connection, network });
}
```

For `SOLANA_CARD_INTENT_ED25519`, use Devnet for sandbox intents. The runner submits `execute_card_intent` and returns the finalized Solana signature as `txHash`. Jupiter swaps with additional setup or cleanup instructions require explicit review through `approveSwapInstructions`.

## 4. Confirm on your backend

Use the saved operation and intent ID for the authenticated customer. Pass only the card transaction hash for payments made through this runner.

```ts
import type { PartnerSession, PartnerOrderOperation } from "@zebec-network/partners-card-sdk/server";

export function confirm(
  session: PartnerSession,
  operation: PartnerOrderOperation,
  intentId: string,
  txHash: string,
) {
  return session.confirmOrder(operation, intentId, { txHash });
}
```

For an existing `SOLANA_CARD_V2_ED25519` reservation, use a compatible legacy wallet to pay. Save its finalized signature and the original authorization together. To confirm this payment through the server SDK, include the counter even when it is zero. Omit it for unified intents.

```ts
import type { PartnerSession, PartnerSolanaV2Authorization } from "@zebec-network/partners-card-sdk/server";

export function confirmLegacySolana(
  session: PartnerSession,
  operation: "create" | "reload",
  auth: PartnerSolanaV2Authorization,
  txHash: string,
) {
  const purchaseCounter = Number(auth.nextCardCounter);
  if (!/^\d+$/.test(auth.nextCardCounter) || !Number.isSafeInteger(purchaseCounter))
    throw new Error("Invalid Solana purchase counter");
  return session.confirmOrder(operation, auth.intentId, { txHash, purchaseCounter });
}
```

Persist the returned order ID and check `session.getOrderStatus(orderId)`. Show completion when `transactionStatus` is `SUCCESS`. If submission is uncertain, check the wallet, chain and `session.getIntent(operation, intentId)` before retrying. If only confirmation failed, resubmit the same hash. Never pay again to retry confirmation.

## Other API calls

The wrapper also exposes token refresh, card details and history, plus checkout creation, lookup, quoting, approval and reconciliation. Each method makes one API request.

## Testing

`npm test` builds the package and runs offline tests. The optional `test:e2e:evm` and `test:e2e:solana` scripts spend test funds on an existing reservation. Set `PARTNER_API_ORIGIN`, `PARTNER_ACCESS_TOKEN`, `PARTNER_OPERATION` (`create` or `reload`), `PARTNER_INTENT_ID` and `EXPECTED_AMOUNT_ATOMIC`. Use a dedicated sandbox wallet and the corresponding RPC settings in the integration test. Never commit secrets.
