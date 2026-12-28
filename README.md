# Zebec Partners Card SDK

Use one package to register customers, manage their cardholder profile, issue Silver or Carbon cards, and reload existing Carbon cards. The `/server` entry point wraps Partner API v1. The package root provides EVM and Solana wallet payment services.

## Install

```sh
# In the SDK checkout on this preview branch
yarn install --frozen-lockfile
npm pack
# In your application, install the generated tarball
npm install /path/to/zebec-network-partners-card-sdk-2.0.0.tgz ethers@^6
```

## Register or sign in a customer

Use the assigned HTTPS Partner API origin and keep the partner key, secret, and delegated tokens on your server. The server entry point uses Node.js 22 or later.

```ts
import { PartnerApi } from "@zebec-network/partners-card-sdk/server";

const api = new PartnerApi({
	origin: process.env.PARTNER_API_ORIGIN!,
	keyId: process.env.PARTNER_KEY_ID!,
	secret: process.env.PARTNER_SECRET!,
});

const { maskedEmail } = await api.sendOtp({ email }); // Show the delivery hint to the customer.

// After the customer enters the emailed code, pass it as a string.
const { accessToken, expiresIn, userId, isNewUser } = await api.verifyOtp({ email, code });
const session = api.withSession(accessToken);
const profile = await session.getProfile();
```

Associate the token and expiry with that customer's server-side session. An optional `api.getRegistrationStatus(email)` checks whether the customer is already linked to your integration. Before the token expires, call `session.refreshToken()` and use its replacement token with `api.withSession()`. If a service already has a delegated token, it can construct `new PartnerSession({ origin, accessToken })` directly.

For issuance, collect the fields in `profile.missingFields` and save them with `session.updateProfile(fields)`. Continue once `isComplete` is true. The API locks edits once the issuer assigns a digital proxy.

## Buy a card with one call

After sign-in and profile setup, call `session.listPrograms("create", sourceChain)`. Let the customer pick a `program` and a `token` from its `acceptedTokens`. Use the selected token's chain and mint exactly as returned. For a direct EVM USDC purchase, use the same connected signer for quote consent and payment.

```ts
import { ZebecCardEvmService } from "@zebec-network/partners-card-sdk";

const walletCards = new ZebecCardEvmService(signer, {
	getProfile: () => session.getProfile(),
});
const buyerAddress = await signer.getAddress();
const result = await session.purchaseCard({
	operation: "create",
	query: {
		programId: program.programId,
		sourceChain: token.chain,
		sourceTokenMint: token.sourceTokenMint,
		sourceAmount: "100.00",
		buyerAddress,
	},
	signQuote: async (quote) => {
		await showQuoteAndWaitForApproval(quote);
		return signer.signMessage(quote.signingMessage);
	},
	wallet: { kind: "evm", service: walletCards },
	journal,
});

// Confirmation was accepted. Track issuer fulfillment separately.
const status = await session.getOrderStatus(result.orderId);
```

The server SDK gets the quote, calls your `signQuote` callback, reserves the signed quote, checks the intent, runs the wallet service and submits the payment evidence. Show the debit, fees and card load before signing. The wallet asks for the on-chain payment separately and may need a token approval. For browser wallets, relay signing and payment requests through your application. Keep the delegated session on the server. An EVM adapter must return the submitted hash and a `wait()` function that reads the receipt from the chain.

- For a Carbon reload, use `operation: "reload"` and add the existing `cardId` to `query`. Select the program and token using `listPrograms("reload", sourceChain)`.
- For Solana, pass `wallet: { kind: "solana", service: solanaCards }` with a configured `ZebecCardSolanaService`. Return the base64 signature of the exact UTF-8 quote message from `signQuote`. For EVM swaps, configure the route resolver described below.
- Use this method for EVM and Solana fee authorizations. Other payment methods use the individual API calls below. Checkout has its own deposit flow.
- The result includes `intentId`, `payment`, `orderId` and `statusUrl`. Persist the order ID and poll with backoff until a terminal status. Only report fulfillment on `SUCCESS`.

### Save progress and recover a purchase

Supply a `PurchaseJournal` from your backend. Scope it to the partner, cardholder and a stable purchase request ID reused across retries. Keep the records private. Each method returns a promise and must finish the durable write before resolving.

| Method | What your application saves |
| --- | --- |
| `begin({ operation, quote, proof })` | Atomically insert the signed request once. Return `true` only on first insert. Return `false` for duplicates to stop before reservation and payment. |
| `saveIntent(intentId)` | Attach the reserved intent ID before the wallet can send funds. |
| `savePayment(intentId, payment)` | Store the EVM hash before receipt waiting, or the finalized Solana signature as `txHash` plus `purchaseCounter`. |

If a request stops, look up its saved state before taking further action. If reservation timed out, recover with `session.reserveOrder(operation, proof)` using the original proof. With an intent ID, read `session.getIntent(operation, intentId)`. Resume polling if it contains an order ID. If a payment may have been sent, check the wallet and chain even if no hash was saved. Never automatically send a second payment. On a failed evidence write, `PaymentSaveError` carries `intentId` and `payment` for recovery. After verifying the original payment, retry `session.confirmOrder(operation, intentId, payment)` with the same evidence.

## Individual API calls for custom flows

Choose an eligible program and funding token for the wallet's chain. The example uses the exact amount the customer wants to spend. For a reload, pass the existing Carbon card's `cardId` to `quoteOrder("reload", ...)` and use `"reload"` through reservation and confirmation. Use `session.listCards()` to find reload targets and inspect `capabilities.canReload`.

```ts
const operation = "create";
const { programs } = await session.listPrograms(operation, sourceChain);
// Let the customer choose an eligible program and token from programs.
const quote = await session.quoteOrder(operation, {
	programId: selectedProgram.programId,
	sourceChain,
	sourceTokenMint: selectedToken.sourceTokenMint,
	sourceAmount: "100.00",
	buyerAddress,
});

// Show the debit and card load, then ask the funding wallet to sign the exact message.
const signature = await fundingWallet.signMessage(quote.signingMessage);
const intent = await session.reserveOrder(operation, { quoteId: quote.quoteId, signature });
```

Persist the accepted quote and intent ID. If the reservation response is interrupted, retry with the original quote ID and signature. See `quote.payment` for instructions. For deposit rails, submit the transfer using those instructions and pass its confirmed transaction evidence to `session.confirmOrder()`.

## Pay and confirm on EVM

```ts
import { ZebecCardEvmService } from "@zebec-network/partners-card-sdk";
import { isEvmOrderIntent } from "@zebec-network/partners-card-sdk/server";

if (!isEvmOrderIntent(intent)) throw new Error("Expected a payable EVM intent");

const walletCards = new ZebecCardEvmService(signer, {
	getProfile: () => session.getProfile(),
	resolveSwapRoute: (request) => routingService.getExecutableRoute(request),
});
const tx = await walletCards.purchaseCard({ intent });

// Save the submitted hash against the intent before waiting for a receipt.
await payments.save(intent.intentId, tx.hash);
const receipt = await tx.wait();
if (!receipt || receipt.status !== 1) throw new Error("Payment has no successful receipt");
const { orderId } = await session.confirmOrder(operation, intent.intentId, { txHash: receipt.hash });
const status = await session.getOrderStatus(orderId);
```

Poll `getOrderStatus(orderId)` until fulfillment reaches a terminal state. On `SUCCESS`, use the returned `cardId` to read the card with `session.getCard(cardId)`. For activity, call `session.listCardTransactions(cardId, { page, take })`. If receipt waiting or confirmation is interrupted, check the saved transaction and `session.getIntent(operation, intentId)` before resuming confirmation with the same evidence. A successful receipt records payment. Order status records issuer fulfillment.

### Swap purchases

Use the same purchase call for direct and swap payments. Both create and reload intents must include the stable program ID string (for example, `carbon-intl`) as `cardProgram` or `quote.programId`. If both are present, they must match. Direct USDC payments call `buyCardDirectV2`; swap payments call `swapAndBuyV2`. The SDK derives the v2 contract argument from the lowercase, hyphen-separated program ID. A `carbon` segment selects `reloadable`; a `silver` segment selects `non_reloadable`. The segment can appear anywhere in the ID. IDs with both types or neither type are rejected before wallet approval. The SDK hashes the email from the delegated profile using the contract’s SHA-256 encoding. Use the same cardholder session for the `getProfile` callback and the intent. The SDK verifies the signed message layout and automatically selects the contract method. A direct USDC authorization skips the route resolver. A swap authorization invokes it with the intent ID, chain, buyer, card proxy, token addresses, exact input and minimum USDC output in base units.

In the example, `routingService` is your application's trusted route source. Its resolver returns an executable `EvmSwapRoute`. If your service supplies human-readable 1inch parameters, use `fromPartnerSwapParams(rawQuote.swapParams, sourceDecimals, settlementDecimals)` inside the resolver. The SDK validates the returned route before requesting approval. For an integration that already has an executable route, the optional `route` argument reuses it.

Pass `wrapNative: true` for an authorized wrapped-native source if the wallet should wrap the missing token balance. If your route requires additional native currency, supply the agreed amount in wei as `swapValueWei`. It defaults to zero. Persist and confirm the swap transaction using the same steps as a direct purchase.

## Solana purchases

`ZebecCardSolanaService` pays a pending Solana intent with the companion `@zebec-network/zebec-card-v2-sdk` (3.0.3 or later).

```ts
import { ZebecCardSolanaService } from "@zebec-network/partners-card-sdk";
import { isSolanaOrderIntent } from "@zebec-network/partners-card-sdk/server";
import { createAnchorProvider, ZebecCardV2Service } from "@zebec-network/zebec-card-v2-sdk";

if (!isSolanaOrderIntent(intent)) throw new Error("Expected a payable Solana intent");

const provider = createAnchorProvider(connection, wallet, { commitment: "confirmed" });
const cards = new ZebecCardSolanaService(ZebecCardV2Service.create(provider, "mainnet-beta"), {
	getProfile: () => session.getProfile(),
});
const { signature, purchaseCounter } = await cards.purchaseCard({ intent });
const { orderId } = await session.confirmOrder(operation, intent.intentId, {
	txHash: signature,
	purchaseCounter,
});
```

The intent must include its accepted `quote`. If a recovered intent omits it, merge in the quote you saved. The SDK checks the wallet, network, expiry and purchase counter. For a direct USDC payment it also checks that the signed amount matches the quote. For a swap it passes on the Jupiter transaction supplied in the authorization, because the signature covers those exact bytes.

`purchaseCard` resolves after the transaction is finalized. If it rejects after the wallet has signed, the payment may still have landed. Save the signature inside your wallet's `signTransaction` callback, before returning the signed transaction, and check it on-chain before paying again. The purchase counter is shared by all buyers, so another purchase can make an authorization stale. The SDK rejects a stale counter before asking the wallet to sign.

## Aleo card checkout

Where checkout is enabled, call `session.createCheckout({ requestId, programId })` to fund a new Carbon card, or `session.reloadCheckout({ requestId, cardId })` to reload one. Generate a UUID once per checkout and let retries reuse it. Show the customer the returned deposit instructions and use `session.getCheckout(operation, orderId)` to check for `card_funded`.

For integrations using manual approval, the partner client exposes `api.quoteCheckout()` and `api.approveCheckout()`. Use `api.reconcileCheckout()` to record a verified late payment for review.

## API errors

`PartnerApiError` exposes the HTTP `status`, `correlationId`, `retryAfter` header, and parsed `payload` when available. Use the status and correlation ID for logs, and inspect the payload when handling validation or order conflicts. Each SDK call sends a single request with a configurable timeout. Respect `retryAfter` on rate limits and preserve quote IDs, checkout request IDs, intent IDs, and original payment evidence when retrying.

## EVM deployments

The configured proxy implementation dispatchers were checked on December 9, 2026. The two selectors are `0xdecbb73d` (direct) and `0x59dbfe41` (swap). All five supported proxies reported EIP-712 domain `ZebecCard`, version `2`, the expected chain and verifying contract, and a configured signing admin.

| Chain | Chain ID | Block checked | Direct and swap |
|---|---:|---:|---|
| Ethereum | 1 | 26592671 | Both |
| Base | 8453 | 68147213 | Both |
| BNB Smart Chain | 56 | 138339745 | Both |
| Polygon | 137 | 98742875 | Both |
| Sepolia | 11155111 | 12302228 | Both |
| BSC Testnet | 97 | 147470917 | Awaiting proxy upgrade |
| Polygon Amoy | 80002 | 54996992 | Neither |

### BSC Testnet

Chain 97 uses the signing backend’s registry address `0x53E1Ffb703298744670a7Fd341F90AC7949D7516`. Its implementation at the checked block was `0xbf2f8e15d3c9ce823364f68bb55264ef688e56ca`. The former partner SDK address `0x9061E6eB59890D33C94B9f517c3dba30621fAB2f` also lacked both v2 selectors at block 147470680. On chain 97 the SDK reads the current implementation before wallet writes. Purchases become available when the backend-aligned proxy exposes the expiring v2 methods and the signing backend supplies a valid intent authorization.

## Live sandbox tests

`npm run test:e2e:evm` and `npm run test:e2e:solana` spend testnet funds to issue a first card, or to reload `PARTNER_CARD_ID` if the customer already has cards. Both read the partner credentials and `SOURCE_AMOUNT` from `.env`. The Solana test also needs `SOLANA_PRIVATE_KEY` (base58 or a JSON byte array) for a wallet holding devnet SOL and the card program's devnet USDC. `SOLANA_RPC_URL` is optional and must be a devnet URL. The tests pass once the Partner API confirms the payment and accepts the order. They do not wait for fulfillment, which does not happen on testnet. If a run is interrupted before confirmation, rerunning it resumes the saved intent. A confirmed Carbon issuance stays open for that customer, so use another `PARTNER_USER_EMAIL` to issue again.

## Migration from 1.x

Replace the EVM API-key constructor and `purchaseCardWithUsdc` with the signer and cardholder-scoped options shown above, then call `purchaseCard` with the current Partner API intent. The SDK reads the network from the wallet and verifies the fee signature against the proxy's current admin and buyer nonce before approval. It returns the submitted ethers transaction so the application can retain the hash immediately. Use the SDK’s `/server` entry point for Partner API quotes, intent reservation, confirmation, and order status.

On Solana, replace `new ZebecCardSolanaService(cardService, partnerApiAdapter, options)` with `new ZebecCardSolanaService(cardService, { getProfile })`. `purchaseCard` now takes `{ intent }` and pays the backend-signed authorization. Confirm the intent with `session.confirmOrder()` using the returned signature and purchase counter. The `SolanaPartnerApi` adapter and the quote, program and order lookup methods are removed. The companion SDK must be version 3.0.3 or later.
