# Zebec Partners Card SDK

Version 2 pays pending Silver or Carbon order intents using backend-signed authorizations. EVM direct and swap payments use `executeCardIntent`; Solana uses the matching `execute_card_intent` instruction. Both flows commit to the intent UUID, payment details, fee, and expiry.

## Install

```sh
npm install @zebec-network/partners-card-sdk@^2 ethers@^6
```

## Create a card

`ZebecCardClient` runs the whole purchase through the Partner API and the card contract: quote, wallet approval, reservation, payment and confirmation. It supports Silver and Carbon cards on EVM chains and Solana.

Sign the cardholder in from your server. `PartnerAuth` holds your partner secret, so never use it in a browser.

```ts
import { PartnerAuth } from "@zebec-network/partners-card-sdk";

const auth = new PartnerAuth({ baseUrl, keyId, secret });
await auth.sendOtp(email);
const { accessToken } = await auth.verifyOtp(email, code);
```

Then create the client where the wallet is, using only the cardholder's access token:

```ts
import { evmPayer, PartnerApiClient, ZebecCardClient } from "@zebec-network/partners-card-sdk";

const cards = new ZebecCardClient({
	api: new PartnerApiClient({ baseUrl, accessToken }),
	payer: evmPayer(signer),
	store, // durable OrderStore, see "Recover interrupted orders"
});

const programs = await cards.getPrograms();
const order = await cards.createCard({
	programId: programs[0].programId,
	sourceToken: programs[0].acceptedTokens[0].sourceTokenMint,
	sourceAmount: "50",
	onQuote: (quote) => showPrice(quote), // optional; throw to cancel
});
await cards.waitForOrder(order); // resolves once the card is issued
```

Use `cards.reloadCard({ cardId, sourceToken, sourceAmount })` to add funds to an existing Carbon card. Creating a card requires a complete cardholder profile. Otherwise `createCard` rejects with `ProfileIncompleteError`, which lists the missing fields. Supply them with `api.updateProfile(fields)`.

To pay with a token other than USDC on EVM, pass `evmPayer(signer, { resolveSwapRoute })`. See [Swap purchases](#swap-purchases). Solana swap routes come from the Partner API.

### Pay from Solana

Pass the Solana network and a wallet that supports both transaction and message signing. The SDK uses its bundled Anchor IDL and saves the transaction signature before broadcast.

```ts
import { solanaPayer } from "@zebec-network/partners-card-sdk";

const payer = solanaPayer({
	connection,
	network: "mainnet-beta",
	wallet, // publicKey, signTransaction and signMessage
});
```

### Recover interrupted orders

The client saves each unfinished order in its `store`. The default `MemoryOrderStore` is lost on restart, so implement `OrderStore` (`get`, `set`, `delete`, `list`) with durable storage in production and scope it to one cardholder. Call `cards.resumePending()` at startup. It confirms orders that were already paid and never requests a payment. Repeating an interrupted `createCard` or `reloadCard` request continues the same order.

| Error                             | Meaning                                                  | What to do                                                                                               |
| --------------------------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `PaymentPendingConfirmationError` | Paid, but not confirmed yet                              | Do not pay again. Call `resume(attemptId)` or `resumePending()`                                          |
| `PaymentOutcomeUnknownError`      | The wallet may have sent a payment, but returned no hash | Check the wallet, then call `resume(attemptId, { txHash })`, or `discard(attemptId)` if nothing was sent |
| `PaymentFailedError`              | The transaction failed or never landed                   | Repeat the request                                                                                       |
| `UnfinishedOrderError`            | Another order is still open or in progress               | Resume it, or wait for it to expire                                                                      |
| `CardOrderFailedError`            | The paid order was not fulfilled                         | Contact support with the order ID                                                                        |

If the wallet replaces an EVM transaction, for example to speed it up, pass the new hash to `resume`. The client blocks overlapping calls within one instance. It does not lock across tabs or processes that share a store.

## Pay an existing intent

The lower-level services below pay an intent that your own Partner API client manages.

### Purchase and confirm

Use your authenticated Partner API client and your assigned API origin. Choose the `create` or `reload` operation for the customer's order.

1. Get the program and token from `GET /partner/v1/orders/{operation}/programs`. Request the quote from `GET /partner/v1/orders/{operation}/quote`.
2. Have the funding wallet sign the quote's signing message. Submit the proof to `POST /partner/v1/orders/{operation}` and retain the returned intent ID.
3. For a fee-authorized EVM payment, pass the pending intent to the SDK. The signer must be connected to the quoted chain. Partner credentials stay in your API client.

```ts
import { ZebecCardEvmService } from "@zebec-network/partners-card-sdk";

// Scope this client to the cardholder session that created the intent.
const cards = new ZebecCardEvmService(signer, {
	resolveSwapRoute: (request) => routingService.getExecutableRoute(request),
});
const tx = await cards.purchaseCard({ intent });

// These are application callbacks. Save the hash before waiting for a receipt.
await payments.save(intent.intentId, tx.hash);
const receipt = await tx.wait();
if (!receipt || receipt.status !== 1) throw new Error("Payment has no successful receipt");
const order = await partnerApi.confirm(operation, intent.intentId, { txHash: receipt.hash });
```

The confirmation endpoint is `POST /partner/v1/orders/{operation}/{intentId}/confirm`. Poll the returned `statusUrl` for fulfillment. If waiting or confirmation fails, reconcile the saved transaction and resume confirmation for the same intent. A successful receipt records the payment. The order status records issuance or reload.

### Swap purchases

Use the same purchase call for direct and swap payments. The SDK reads `cardConfigV2`, checks the configured fee signer and replay record, and verifies the EIP-712 `CardIntent` with layout version 1. A direct USDC authorization skips the route resolver and signs the USDC address and gross amount. A swap authorization invokes the resolver with the intent ID, chain, buyer, card proxy, token addresses, exact input and minimum USDC output in base units. The returned executor, description and route data are encoded into the signed `swapData`. Unified EVM intents do not use the legacy card type, profile email, admin, nonce, or card-config purchase limits.

In the example, `routingService` is your application's trusted route source. Its resolver returns an executable `EvmSwapRoute`. If your service supplies human-readable 1inch parameters, use `fromPartnerSwapParams(rawQuote.swapParams, sourceDecimals, settlementDecimals)` inside the resolver. The SDK validates the returned route before requesting approval. For an integration that already has an executable route, the optional `route` argument reuses it.

Pass `wrapNative: true` for an authorized wrapped-native source if the wallet should wrap the missing token balance. If your route requires additional native currency, supply the agreed amount in wei as `swapValueWei`. It defaults to zero. Persist and confirm the swap transaction using the same steps as a direct purchase.

## Solana purchases

`ZebecCardSolanaService` pays a pending Solana intent through the bundled Anchor IDL and its `execute_card_intent` instruction.

```ts
import { AnchorProvider } from "@coral-xyz/anchor";
import { ZebecCardSolanaService } from "@zebec-network/partners-card-sdk";

const provider = new AnchorProvider(connection, wallet, { commitment: "confirmed" });
const cards = new ZebecCardSolanaService(provider, "mainnet-beta");
const { signature } = await cards.purchaseCard({ intent });
const order = await partnerApi.confirm(operation, intent.intentId, { txHash: signature });
```

The intent must include its accepted `quote`. If a recovered intent omits it, merge in the quote you saved. The SDK checks the wallet, network, expiry, signed intent purchase PDA and payment instruction. It derives the config, purchase and token accounts, and places the ED25519 verification immediately before `executeCardIntent`. Direct payments use the quoted USDC amount. Swap payments use the Jupiter instruction and address lookup tables from the backend's transaction.

`purchaseCard` resolves after the transaction is finalized. If it rejects after the wallet has signed, the payment may still have landed. Save the signature inside your wallet's `signTransaction` callback, before returning the signed transaction, and check it on-chain before paying again. Unified Solana intents are confirmed with only the transaction signature; no purchase counter is needed.

## EVM deployments

Unified EVM purchases require a proxy that exposes `executeCardIntent` and has `cardConfigV2` configured. The SDK reads the current config and purchase record before wallet writes. On BSC Testnet it also checks the proxy's current implementation for the unified selector, because the signing backend's registry address previously hosted an older implementation.

## Live sandbox tests

`npm run test:e2e:evm` and `npm run test:e2e:solana` spend testnet funds to issue a first card, or to reload `PARTNER_CARD_ID` if the customer already has cards. Both read the partner credentials and `SOURCE_AMOUNT` from `.env`. The Solana test also needs `SOLANA_PRIVATE_KEY` (base58 or a JSON byte array) for a wallet holding devnet SOL and the card program's devnet USDC. `SOLANA_RPC_URL` is optional and must be a devnet URL. The tests pass once the Partner API confirms the payment and accepts the order. They do not wait for fulfillment, which does not happen on testnet. If a run is interrupted before confirmation, rerunning it resumes the saved intent. A confirmed Carbon issuance stays open for that customer, so use another `PARTNER_USER_EMAIL` to issue again.

## Migration from 1.x

Replace the EVM API-key constructor and `purchaseCardWithUsdc` with the signer and options shown above, then call `purchaseCard` with the current Partner API intent. The SDK reads the network from the wallet and verifies the `CardIntent` signature against the proxy's configured fee signer before approval. It returns the submitted ethers transaction so the application can retain the hash immediately. Move legacy quote, order lookup, and submission calls into your authenticated Partner API client. Profile callbacks, card program types, and buyer nonces are not used by unified intents.

On Solana, construct `ZebecCardSolanaService` with an Anchor provider and network. `purchaseCard` takes `{ intent }` and pays the backend-signed authorization through `execute_card_intent`. It does not submit the order: confirm the intent with its transaction signature through your Partner API client. The `SolanaPartnerApi` adapter, companion card service, profile callback and purchase counter are not used.
