# Zebec Partners Card SDK

| Import | Responsibility |
| --- | --- |
| `@zebec-network/partners-card-sdk/server` | Call Partner API v1 from your backend with `PartnerApi` and a delegated `PartnerSession`. |
| `@zebec-network/partners-card-sdk` | Run `executeCardIntent` with an authorized intent and the user's EVM or Solana wallet. |

Use either part independently. If your backend already calls the Partner API over HTTP, pass the returned intent to the wallet runner directly. Your application controls consent, storage, confirmation and status checks.

## Purchase and reload sequence

Use `create` for a new Silver or Carbon card. For `reload`, include the selected Carbon card’s `cardId` in the quote. This flow starts after email verification and covers EVM and Solana contract payments.

```mermaid
sequenceDiagram
    participant B as Partner backend
    participant A as Partner API
    participant W as Wallet app
    participant R as SDK wallet runner
    participant C as Blockchain
    B->>A: Discover programs and request a create or reload quote
    A-->>B: Debit, fee, card credit, expiry and signing message
    B->>W: Show terms and request consent
    W-->>B: Signature over the exact signing message
    B->>A: Reserve with quote ID and signature
    A-->>B: Pending intent with CARD_INTENT_V1 authorization
    B->>B: Save operation and intent ID
    B->>W: Send full intent for comparison with approved quote
    W->>R: executeCardIntent with the connected wallet
    R->>W: Request transaction approval
    W->>C: Submit signed card transaction
    alt EVM
        C-->>R: Submitted transaction hash
        R-->>W: txHash
        W-->>B: Save hash immediately
        B->>C: Verify successful card transaction receipt
    else Solana
        C-->>R: Finalized signature
        R-->>W: txHash
        W-->>B: Save finalized signature
    end
    B->>A: Confirm original intent with txHash
    A-->>B: Order ID and status URL
    loop Until the order reaches a terminal state
        B->>A: Get order status
        A-->>B: transactionStatus
    end
```

Only `SUCCESS` confirms fulfillment. If confirmation times out, recover the original intent and retry confirmation with the same `txHash`. Never repeat a payment to retry confirmation.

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
- Discover supported tokens with `listPrograms`. Unified test deployments cover direct USDC on Ethereum Sepolia and Base Sepolia, and Solana Devnet. Availability depends on the partner and network.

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

Store the operation and intent ID. Pass the entire response, including the quote and fee authorization, to the user's wallet application. Check that the response matches the accepted quote. Only use the runner for contract payments with `CARD_INTENT_V1` authorization. Deposit and checkout payments follow their own API instructions.

## 3. Execute the contract transaction with the user's wallet

The runner requires `CARD_INTENT_V1` and never falls back to a previous contract method. The runner makes no Partner API requests. It requires no partner credentials. Both issuance and reload use the same method. The intent identifies the operation.

### EVM

```ts
import { executeCardIntent, type PartnerOrderIntent } from "@zebec-network/partners-card-sdk";
import type { Signer } from "ethers";

export function payEvm(intent: PartnerOrderIntent, wallet: Signer, baseSepoliaCardAddress?: string) {
  return executeCardIntent({ chain: "evm", intent, wallet, baseSepoliaCardAddress });
}
```

Use a connected ethers v6 signer. The wallet may request an ERC-20 approval before `executeCardIntent`. The returned `txHash` identifies the submitted card transaction. Save it immediately, then verify a successful receipt on the selected network before confirmation.

Both Sepolia networks accept direct USDC only. For Base Sepolia, supply an independently verified `baseSepoliaCardAddress`. Use the token address from program discovery.

### Solana

```ts
import { executeCardIntent, type AnchorWallet, type PartnerOrderIntent } from "@zebec-network/partners-card-sdk";
import type { Connection } from "@solana/web3.js";

export function paySolana(
  intent: PartnerOrderIntent,
  wallet: AnchorWallet,
  connection: Connection,
  network: "devnet",
) {
  return executeCardIntent({ chain: "solana", intent, wallet, connection, network });
}
```

Use Devnet for sandbox intents. The runner submits `execute_card_intent` and returns the finalized Solana signature as `txHash`. Jupiter swaps with additional setup or cleanup instructions require explicit review through `approveSwapInstructions`.

## 4. Confirm on your backend

Use the saved operation and intent ID for the authenticated customer. Pass only the card transaction hash for these contract payments.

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

Persist the returned order ID and check `session.getOrderStatus(orderId)`. Show completion when `transactionStatus` is `SUCCESS`. If submission is uncertain, check the wallet, chain and `session.getIntent(operation, intentId)` before retrying. If only confirmation failed, resubmit the same hash. Never pay again to retry confirmation.

## Other API calls

The wrapper also exposes token refresh, card details and history, plus checkout creation, lookup, quoting, approval and reconciliation. Each method makes one API request.

## Testing

`npm test` builds the package and runs offline tests. The optional `test:e2e:evm` and `test:e2e:solana` scripts spend test funds on an existing reservation. Set `PARTNER_API_ORIGIN`, `PARTNER_ACCESS_TOKEN`, `PARTNER_OPERATION` (`create` or `reload`), `PARTNER_INTENT_ID` and `EXPECTED_AMOUNT_ATOMIC`. Use a dedicated sandbox wallet and the corresponding RPC settings in the integration test. Never commit secrets.
