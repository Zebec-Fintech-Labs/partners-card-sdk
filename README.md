# Zebec Partners Card SDK

Version 2 pays a pending Silver or Carbon order intent using its backend-signed EVM fee authorization. Direct USDC purchases call `buyCardDirectV2`. Purchases that convert another token to USDC call `swapAndBuyV2`. Both calls include the signed fee and expiry.

## Install

```sh
npm install @zebec-network/partners-card-sdk@^2 ethers@^6
```

## Purchase and confirm

Use your authenticated Partner API client and your assigned API origin. Choose the `create` or `reload` operation for the customer's order.

1. Get the program and token from `GET /partner/v1/orders/{operation}/programs`. Request the quote from `GET /partner/v1/orders/{operation}/quote`.
2. Have the funding wallet sign the quote's signing message. Submit the proof to `POST /partner/v1/orders/{operation}` and retain the returned intent ID.
3. For a fee-authorized EVM payment, pass the pending intent, including its `cardProgram`, to the SDK. The signer must be connected to the quoted chain. Partner credentials stay in your API client.

```ts
import { ZebecCardEvmService } from "@zebec-network/partners-card-sdk";

// Scope this client to the cardholder session that created the intent.
const cards = new ZebecCardEvmService(signer, {
	getProfile: () => partnerApi.getProfile(), // GET /partner/v1/profile (profile:read)
	resolveSwapRoute: request => routingService.getExecutableRoute(request),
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

Use the same purchase call for direct and swap payments. Both create and reload intents must include `cardProgram` as the stable program ID string (for example, `"cardProgram": "carbon-intl"`). The SDK derives the v2 contract argument from the lowercase, hyphen-separated program ID. A `carbon` segment selects `reloadable`; a `silver` segment selects `non_reloadable`. The segment can appear anywhere in the ID. IDs with both types or neither type are rejected before wallet approval. Deploy the Partner API response change before using this version. The SDK hashes the email from the delegated profile using the contract’s SHA-256 encoding. You can reuse the existing authenticated profile response in the getProfile callback. The SDK verifies the signed message layout and automatically selects the contract method. A direct USDC authorization skips the route resolver. A swap authorization invokes it with the intent ID, chain, buyer, card proxy, token addresses, exact input and minimum USDC output in base units.

In the example, `routingService` is your application's trusted route source. Its resolver returns an executable `EvmSwapRoute`. If your service supplies human-readable 1inch parameters, use `fromPartnerSwapParams(rawQuote.swapParams, sourceDecimals, settlementDecimals)` inside the resolver. The SDK validates the returned route before requesting approval. For an integration that already has an executable route, the optional `route` argument reuses it.

Pass `wrapNative: true` for an authorized wrapped-native source if the wallet should wrap the missing token balance. If your route requires additional native currency, supply the agreed amount in wei as `swapValueWei`. It defaults to zero. Persist and confirm the swap transaction using the same steps as a direct purchase.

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

## Migration from 1.x

Replace the EVM API-key constructor and `purchaseCardWithUsdc` with the signer and cardholder-scoped options shown above, then call `purchaseCard` with the current Partner API intent. The SDK reads the network from the wallet and verifies the fee signature against the proxy's current admin and buyer nonce before approval. It returns the submitted ethers transaction so the application can retain the hash immediately. Move legacy quote, order lookup, and submission calls into your authenticated Partner API client.

Solana users can construct `new ZebecCardSolanaService(cardService, partnerApiAdapter, options)` with a companion Solana card service and an application implementation of `SolanaPartnerApi`. The adapter supplies quote, program lookup, purchase submission and order lookup.
