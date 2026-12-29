# Zebec Partners Card SDK

Issue a Silver or Carbon card, reload an existing Carbon card, and show the customer their card and transaction history. The SDK combines Partner API v1 with EVM and Solana wallet services.

**Start with `session.purchaseCard()` on your backend.** It requests a quote, collects the customer's signature through your app, reserves an intent, calls the wallet service and sends payment evidence to Zebec. The result gives you an order ID. Show the card as ready when the order reaches `SUCCESS`.

> This guide covers the **2.0.0 preview** in this repository. Build the preview from source below. The examples use TypeScript and Node.js 22. The 1.x package has a different API.

[Install](#install) · [First purchase](#first-purchase) · [ZebecCardClient](#create-and-reload-with-zebeccardclient) · [Sign in](#sign-in-and-complete-the-profile) · [Choose funding](#choose-a-card-and-funding-token) · [Buy or reload](#buy-or-reload-a-card) · [Browser wallet](#connect-a-browser-wallet) · [Solana](#pay-on-solana) · [Storage](#save-progress-before-moving-funds) · [Status](#track-fulfillment-and-display-cards) · [Recovery](#recover-an-interrupted-purchase) · [Checkout](#aleo-checkout) · [Sandbox](#test-in-the-sandbox)

## Choose where signing happens

| Your integration | What runs in the client | What runs on your backend |
| --- | --- | --- |
| [Customer connects an EVM wallet](#connect-a-browser-wallet) | Display terms, sign the quote, run the wallet SDK and return the purchase hash | Authenticate the customer, start the purchase, save progress, verify the receipt and track fulfillment |
| [Backend has an authorized EVM signer](#use-an-evm-signer-on-the-backend) | Collect customer consent and display progress | Run the purchase with an ethers signer connected to the selected network |
| [Solana wallet](#pay-on-solana) | Approve message and transaction signing if the customer holds the keys | Use the Solana companion SDK with a local or remote signing adapter |
| [Aleo USDCx checkout](#aleo-checkout) | Display deposit instructions and send the private transfer | Create a checkout and track the deposit and card funding |

Every integration needs a trusted backend. Keep the partner key, secret, one-time code verification and delegated access token there. The customer's wallet can stay entirely on their device. Never request a wallet seed phrase or private key from a customer.

```mermaid
sequenceDiagram
  actor User as Customer and wallet
  participant App as Partner app
  participant SDK as Server SDK
  participant API as Zebec Partner API
  participant Chain as Blockchain
  App->>SDK: session.purchaseCard(...)
  SDK->>API: Request quote
  API-->>SDK: Amounts, expiry and signingMessage
  SDK->>App: signQuote(quote)
  App->>User: Review and sign exact message
  User-->>App: Signature
  App-->>SDK: Wallet proof
  SDK->>App: journal.begin() once per request
  SDK->>API: Reserve signed quote
  API-->>SDK: Pending intent and fee authorization
  SDK->>App: journal.saveIntent()
  SDK->>App: Wallet service purchaseCard({ intent })
  App->>User: Authorize on-chain transaction
  User->>Chain: Submit payment
  Chain-->>App: EVM hash or finalized Solana signature
  App-->>SDK: Transaction or signature and counter
  SDK->>App: journal.savePayment()
  opt EVM
    SDK->>Chain: Wait for matching successful receipt
  end
  SDK->>API: Confirm original intent with evidence
  API-->>SDK: Order accepted
  SDK-->>App: orderId, statusUrl, intentId and payment
  App->>SDK: getOrderStatus(orderId)
  SDK->>API: Read fulfillment status
  API-->>SDK: transactionStatus and cardId when available
  SDK-->>App: Show result
```

## Install

Use the SDK checkout containing this README. Run these commands from its root with Node.js 22 and Yarn Classic installed.

```sh
yarn install --frozen-lockfile
npm pack
```

In your application, install the generated tarball. Replace the path with its actual location. Install the **same build** in the backend and any client that runs the wallet service.

```sh
npm install /path/to/zebec-network-partners-card-sdk-2.0.0.tgz ethers@^6
```

For TypeScript, use 5.4 or later, target ES2022 or newer and use module resolution that respects package exports, such as `Node16` or `Bundler`.

| Import from `@zebec-network/partners-card-sdk` | Use |
| --- | --- |
| `/server` | Node.js only. `PartnerApi`, `PartnerSession`, purchase orchestration, errors and types |
| Package root | `PartnerAuth`, `PartnerApiClient`, `ZebecCardClient`, payers and wallet services in Node.js |
| `/dist/services` | EVM wallet service for browser bundlers. Avoids loading the root's Node crypto utilities and Solana code |

Ask Zebec for your assigned sandbox HTTPS origin, partner key ID, secret and enabled programs, chains and operations. Issuance, reload and checkout can have different permissions. Set these variables on the server through your secret manager or local development environment.

```dotenv
PARTNER_API_ORIGIN=<assigned HTTPS origin>
PARTNER_KEY_ID=<partner key ID>
PARTNER_SECRET=<partner secret>
```

The variable names here belong to your application. Load them into `process.env` before importing the server module. Use the origin alone. The SDK adds `/partner/v1` and signs partner requests. Configure a trusted RPC for the corresponding network. Keep sandbox credentials, wallet funds, request records and RPCs separate from production.

## Create and reload with ZebecCardClient

Use `ZebecCardClient` when you want the SDK to discover the wallet network, manage unfinished orders in an `OrderStore` and resume confirmation after a restart. The [session API](#first-purchase) gives you separate journal callbacks and accepts your own wallet service. **Choose one flow per order.** Both flows request a quote, get approval, reserve an intent, pay and confirm. A second purchase call can create a second order.

### Sign in and choose a payer

Keep `PartnerAuth` on the server. Call `sendOtp(email)` first, then `verifyOtp(email, code)` when the customer supplies the code. If you already use [PartnerApi](#sign-in-and-complete-the-profile), reuse its delegated token. `PartnerApiClient` takes the assigned origin as `baseUrl` and accepts a token or a callback returning the current token for this customer.

**Server · `cardClient.ts`**

```ts
import {
  PartnerAuth, PartnerApiClient, ZebecCardClient, evmPayer,
  type PartnerAuthConfig, type OrderStore, type PartnerOrderQuote,
} from "@zebec-network/partners-card-sdk";
import type { Signer } from "ethers";

export function createLogin(config: PartnerAuthConfig) {
  return new PartnerAuth(config);
}

export function createEvmClient(
  baseUrl: string,
  accessToken: () => Promise<string>,
  signer: Signer,
  store: OrderStore,
) {
  return new ZebecCardClient({
    api: new PartnerApiClient({ baseUrl, accessToken }),
    payer: evmPayer(signer),
    store,
  });
}

export async function placeCardOrder(
  cards: ZebecCardClient,
  target: { programId: string } | { cardId: string },
  sourceToken: string,
  sourceAmount: string,
  review: (quote: PartnerOrderQuote) => Promise<boolean>,
) {
  const payment = {
    sourceToken, sourceAmount,
    async onQuote(quote: PartnerOrderQuote) {
      if (!(await review(quote))) throw new Error("Quote declined");
    },
  };
  return "cardId" in target
    ? cards.reloadCard({ ...payment, cardId: target.cardId })
    : cards.createCard({ ...payment, programId: target.programId });
}
```

1. For issuance, complete the profile with `api.getProfile()` and `api.updateProfile(fields)` on the delegated client. `ProfileIncompleteError` identifies missing fields. For reload, select a card with `capabilities.canReload` from `api.getCards()`.
2. Call `cards.getPrograms("create")` or `cards.getPrograms("reload")`. Match the reload program and currency. Use the selected token’s `sourceTokenMint` as `sourceToken` and a decimal string such as `"50"` as `sourceAmount`. For [EVM swaps](#evm-swaps-and-contract-calls), pass `{ resolveSwapRoute }` to `evmPayer` as the second argument.
3. Call `placeCardOrder` once. Display the quote before approving. Save the returned order, then call `await cards.waitForOrder(order)` to wait for issuer fulfillment. If polling times out, resume polling the saved order.

### Use a Solana payer

After [installing the companion SDK](#pay-on-solana), supply the tracked wallet to `createAnchorProvider` so the client can record the signature before broadcast. Pass this payer in place of `evmPayer(signer)` above.

**Server · `solanaPayer.ts`**

```ts
import { solanaPayer, type SolanaPayerWallet } from "@zebec-network/partners-card-sdk";
import { createAnchorProvider, ZebecCardV2Service } from "@zebec-network/zebec-card-v2-sdk";
import type { Connection, PublicKey } from "@solana/web3.js";

export function createSolanaPayer(
  connection: Connection,
  wallet: SolanaPayerWallet<PublicKey>,
  network: "devnet" | "mainnet-beta",
) {
  return solanaPayer({
    connection, wallet,
    createCardService: tracked => ZebecCardV2Service.create(
      createAnchorProvider(connection, tracked, { commitment: "confirmed" }),
      network,
    ),
  });
}
```

### Recover interrupted orders

Supply a durable `OrderStore` with `get`, `set`, `delete` and `list` scoped to one environment, partner and cardholder. The default `MemoryOrderStore` loses its contents on restart. Serialize requests across tabs and processes because the client locks only within one instance.

Call `cards.resumePending()` at startup. It can confirm a submitted payment without requesting another wallet transaction. Save each confirmed order. For an unpaid attempt, repeat the same request only after checking the original wallet. A replacement transaction can be recovered with `cards.resume(attemptId, { txHash })`. Include the original `purchaseCounter` for Solana if missing.

| Error | Action |
| --- | --- |
| `PaymentPendingConfirmationError` | Keep the transaction and use `cards.resume(attemptId)` to finish confirmation. |
| `PaymentOutcomeUnknownError` | Check the wallet and chain. Supply the recovered payment to `resume`. Only use `cards.discard(attemptId)` if nothing was sent. |
| `PaymentFailedError` | Verify the failure before repeating the request. |
| `UnfinishedOrderError` | Resume the open order or wait for an unpaid reservation to expire. |
| `CardOrderFailedError` | Contact Zebec with the paid order ID. |

## First purchase

Here is the full SDK call for direct EVM USDC issuance. Use a [signed-in session](#sign-in-and-complete-the-profile) with a complete profile, a connected signer, and a USDC token from the [selected program](#choose-a-card-and-funding-token). Supply your own approval UI and a [durable journal](#save-progress-before-moving-funds) for this request. The example assumes the customer chose to spend 100 USDC.

**Server · `quickstart.ts`**

```ts
import type { Signer } from "ethers";
import { ZebecCardEvmService } from "@zebec-network/partners-card-sdk";
import type {
  PartnerFundingToken, PartnerQuote, PartnerSession, PurchaseJournal,
} from "@zebec-network/partners-card-sdk/server";

export async function buyFirstCard(
  session: PartnerSession,
  signer: Signer,
  programId: string,
  token: PartnerFundingToken,
  review: (quote: PartnerQuote) => Promise<boolean>,
  journal: PurchaseJournal,
) {
  const service = new ZebecCardEvmService(signer, {
    getProfile: () => session.getProfile(),
  });
  return session.purchaseCard({
    operation: "create",
    query: {
      programId,
      sourceChain: token.chain,
      sourceTokenMint: token.sourceTokenMint,
      sourceAmount: "100.00",
      buyerAddress: await signer.getAddress(),
    },
    signQuote: async quote => {
      if (!(await review(quote))) throw new Error("Customer declined the quote");
      return signer.signMessage(quote.signingMessage);
    },
    wallet: { kind: "evm", service },
    journal,
  });
}
```

Save the returned `orderId`, `intentId`, `payment` and `statusUrl`. [Track the order](#track-fulfillment-and-display-cards) with `session.getOrderStatus(orderId)`. The reusable examples below expand this same call to support reloads and client wallets. Choose one implementation per request.

## Sign in and complete the profile

The following snippets are application code. The file names are suggestions. Your app supplies authenticated HTTP handlers, storage, wallet access and the UI that asks the customer to review a quote.

**Server · `auth.ts`**

```ts
import { PartnerApi, type PartnerProfileInput, type PartnerSession } from "@zebec-network/partners-card-sdk/server";

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

export const api = new PartnerApi({
  origin: required("PARTNER_API_ORIGIN"),
  keyId: required("PARTNER_KEY_ID"),
  secret: required("PARTNER_SECRET"),
  timeoutMs: 30_000,
});

export async function requestCode(email: string) {
  const { maskedEmail, expiresIn } = await api.sendOtp({ email });
  return { maskedEmail, expiresIn };
}

export async function verifyCode(email: string, code: string) {
  // Consume this result on the server. Keep the access token out of the HTTP response.
  const auth = await api.verifyOtp({ email, code });
  return { auth, session: api.withSession(auth.accessToken) };
}

export async function completeProfile(session: PartnerSession, fields: PartnerProfileInput) {
  const current = await session.getProfile();
  if (current.isComplete) return current;
  if (current.isLocked) throw new Error("Contact support about the locked profile");
  return session.updateProfile(fields);
}
```

1. Call `requestCode(email)` and keep the pending email bound to the user's login attempt. Show the delivery hint. Pass the code as a string to preserve leading zeroes.
2. Call `verifyCode` with that email and the submitted code. Verification handles both registration and sign-in. Store `auth.userId`, `auth.accessToken` and its expiry from `auth.expiresIn` (seconds) in the customer's server-side session. `auth.isNewUser` indicates a new user. An optional `api.getRegistrationStatus(email)` returns `{ registered }`.
3. On later requests, reconstruct `api.withSession(storedToken)` for the authenticated customer. Before expiry, call `session.refreshToken()`, replace the stored token and expiry, then create a fresh session. Refresh does not mutate the old session.
4. Before issuance, read `session.getProfile()`. Collect only `missingFields`, pass validated values to `completeProfile` and check `isComplete` again. If a profile is locked and incomplete, stop and contact support.

## Choose a card and funding token

Use `session.listPrograms(operation, sourceChain)` to populate the UI. For example, use `"ETHEREUM"` for a configured Sepolia sandbox or `"SOLANA"` for Solana. Display the returned program names, currencies and accepted tokens. If the list is empty, let the customer change the chain or check program eligibility.

**Server · `selection.ts`**

```ts
import type { PartnerSession } from "@zebec-network/partners-card-sdk/server";

export async function selectFunding(
  session: PartnerSession,
  selection: { chain: string; programId: string; mint: string; amount: string },
  buyerAddress: string,
  cardId?: string,
) {
  const operation = cardId === undefined ? "create" : "reload";
  const { programs } = await session.listPrograms(operation, selection.chain);
  const program = programs.find(p => p.programId === selection.programId);
  const token = program?.acceptedTokens.find(t =>
    t.chain === selection.chain && t.sourceTokenMint === selection.mint
  );
  if (!program || !token) throw new Error("Select an eligible program and token");

  const amount = selection.amount;
  if (!/^\d+(\.\d+)?$/.test(amount) || !/[1-9]/.test(amount) ||
      (amount.split(".")[1]?.length ?? 0) > token.decimals) {
    throw new Error("Enter a positive amount within the token precision");
  }

  if (cardId !== undefined) {
    const card = (await session.listCards()).cards.find(c => c.id === cardId);
    if (!card?.capabilities?.canReload || card.programId !== program.programId ||
        !program.currencies.includes(card.currency)) {
      throw new Error("This card cannot be reloaded with the selected program");
    }
  }

  const query = {
    buyerAddress,
    programId: program.programId,
    sourceChain: token.chain,
    sourceTokenMint: token.sourceTokenMint,
    sourceAmount: amount,
  };
  return cardId === undefined
    ? { operation: "create" as const, query }
    : { operation: "reload" as const, query: { ...query, cardId } };
}
```

- **Issue** a Silver or Carbon card by omitting `cardId`. **Reload** by passing the selected Carbon card's `id`. Use the same operation through confirmation and recovery.
- `sourceAmount: "100.00"` spends 100 units of the input token. The card load depends on fees and conversion. Validate a positive decimal string against the token's `decimals`. Use the mint or contract from discovery, even when two tokens share a symbol.
- For eligible direct Solana USDC purchases of a US Silver card in USD, the create query also accepts `targetAmount` for an exact card load. Replace `sourceAmount` with `targetAmount` in the create query for that case. Never send both.
- Check the connected account, chain, available token balance and native gas balance before reserving. An unpaid intent can block a new reservation.

## Buy or reload a card

The same server method handles both operations. The wallet adapter supplies the funding address, quote signature and payment service. The journal saves the evidence needed to recover the request. Use a stable request ID scoped to the partner and customer.

**Server · `purchase.ts`**

```ts
import type {
  PartnerPurchase, PartnerSession, PurchaseJournal,
} from "@zebec-network/partners-card-sdk/server";
import { selectFunding } from "./selection";

export type FundingWallet = Pick<PartnerPurchase, "wallet" | "signQuote"> & {
  buyerAddress: string;
};

export async function purchase(
  session: PartnerSession,
  selection: Parameters<typeof selectFunding>[1],
  fundingWallet: FundingWallet,
  journal: PurchaseJournal,
  cardId?: string,
) {
  const { buyerAddress, wallet, signQuote } = fundingWallet;
  const order = await selectFunding(session, selection, buyerAddress, cardId);
  return session.purchaseCard({ ...order, wallet, signQuote, journal });
}
```

Your `signQuote` callback should show the selected card, funding token and network, debit (`tokenAmountAtomic` in the source token's base units), fee (`feeAmount` and `feeCurrency`), card load (`amount.amount` and `amount.currencyCode`) and `expiresAt`. Format amounts with token decimals and integer arithmetic. If the customer declines, throw before signing. Sign the exact `signingMessage` with the funding wallet. A quote signature authorizes reservation. The wallet separately authorizes spending on the blockchain.

### Use an EVM signer on the backend

Use this path when your application has an authorized, provider-connected ethers v6 signer. The example uses direct USDC. For other accepted EVM tokens, supply a [swap route resolver](#evm-swaps-and-contract-calls).

**Server · `evm.ts`**

```ts
import type { Signer } from "ethers";
import { ZebecCardEvmService, type EvmCardServiceOptions } from "@zebec-network/partners-card-sdk";
import type { PartnerQuote, PartnerSession } from "@zebec-network/partners-card-sdk/server";
import type { FundingWallet } from "./purchase";

export async function evmWallet(
  session: PartnerSession,
  signer: Signer,
  review: (quote: PartnerQuote) => Promise<boolean>,
  resolveSwapRoute?: EvmCardServiceOptions["resolveSwapRoute"],
): Promise<FundingWallet> {
  if (!signer.provider) throw new Error("Connect a provider first");
  const service = new ZebecCardEvmService(signer, {
    getProfile: () => session.getProfile(),
    resolveSwapRoute,
  });
  return {
    buyerAddress: await signer.getAddress(),
    wallet: { kind: "evm", service },
    signQuote: async quote => {
      if (!(await review(quote))) throw new Error("Customer declined the quote");
      return signer.signMessage(quote.signingMessage);
    },
  };
}
```

**Server · `order.ts`** shows how to handle a new request. This example uses the [storage adapter below](#save-progress-before-moving-funds). Your handler supplies the authenticated session, validated selection, signer and approval UI. For example, a selection for 100 USDC uses `{ chain: token.chain, programId: program.programId, mint: token.sourceTokenMint, amount: "100.00" }` with the customer's chosen USDC token.

```ts
import { evmWallet } from "./evm";
import { purchase } from "./purchase";
import type { openJournal } from "./journal";
import type { PartnerSession } from "@zebec-network/partners-card-sdk/server";
import type { Signer } from "ethers";

export async function orderWithSigner(
  session: PartnerSession,
  signer: Signer,
  selection: Parameters<typeof purchase>[1],
  review: Parameters<typeof evmWallet>[2],
  store: ReturnType<typeof openJournal>,
  cardId?: string,
) {
  if (store.read()) throw new Error("Resume the existing request");
  const wallet = await evmWallet(session, signer, review);
  const result = await purchase(session, selection, wallet, store.journal, cardId);
  store.saveOrder(result.intentId, result.orderId);
  return { orderId: result.orderId };
}
```

### Connect a browser wallet

Use the same `purchase()` function with two authenticated messages between your backend and your app. You implement the message transport, for example a WebSocket or a persisted request/response queue. The SDK does not open a socket or render wallet UI.

| Backend requests | Browser returns |
| --- | --- |
| Review the exact quote for the current request | The connected account's message signature, or cancellation |
| Pay the reserved intent after the server saves its ID | The **purchase** transaction hash immediately after submission |

Bind each message to the logged-in customer, request ID, expected account, chain and step. Authenticate both directions. Reject stale or repeated payment commands and changed accounts. Never resend a pay command automatically after a disconnect. Persist the wallet's submitted hash locally until the backend acknowledges it.

**Client · `browser.ts`** runs in an EVM browser bundle. Pass the wallet's EIP-1193 provider. The `review` and `remember` functions belong to your app. Provide the verified email from the authenticated user's profile through the same private channel. The code imports only types from `/server`, which TypeScript removes from the browser bundle. The SDK hashes it for the contract.

```ts
import { BrowserProvider, type Eip1193Provider } from "ethers";
import { ZebecCardEvmService, type EvmCardPurchase } from "@zebec-network/partners-card-sdk/dist/services";
import type { PartnerQuote } from "@zebec-network/partners-card-sdk/server";

export async function connectWallet(
  injected: Eip1193Provider,
  expectedChainId: bigint,
  review: (quote: PartnerQuote) => Promise<boolean>,
  remember: (intentId: string, hash: string) => Promise<void>,
) {
  const provider = new BrowserProvider(injected);
  await provider.send("eth_requestAccounts", []);
  const signer = await provider.getSigner();
  const buyerAddress = await signer.getAddress();

  async function checkWallet() {
    const current = await provider.getSigner();
    if ((await provider.getNetwork()).chainId !== expectedChainId ||
        (await current.getAddress()) !== buyerAddress) {
      throw new Error("Wallet account or network changed");
    }
  }

  return {
    buyerAddress,
    async signQuote(quote: PartnerQuote) {
      if (!(await review(quote))) throw new Error("Customer declined the quote");
      await checkWallet();
      return signer.signMessage(quote.signingMessage);
    },
    async pay(intent: EvmCardPurchase["intent"], email: string) {
      await checkWallet();
      const service = new ZebecCardEvmService(signer, {
        getProfile: async () => ({ email }),
      });
      const tx = await service.purchaseCard({ intent });
      await remember(intent.intentId, tx.hash);
      return tx.hash;
    },
  };
}
```

**Server · `bridge.ts`** adapts those two messages to the purchase call. Supply a trusted RPC provider configured for the selected chain. The browser returns a serializable hash. The backend obtains its own receipt and Zebec validates the payment against the original intent.

```ts
import { isHexString, type Provider } from "ethers";
import type { EvmCardPurchase } from "@zebec-network/partners-card-sdk";
import type { PartnerQuote, PartnerSession } from "@zebec-network/partners-card-sdk/server";
import type { FundingWallet } from "./purchase";

type WalletChannel = {
  buyerAddress: string;
  signQuote(quote: PartnerQuote): Promise<string>;
  pay(intent: EvmCardPurchase["intent"], email: string): Promise<string>;
};

export function browserWallet(
  session: PartnerSession,
  channel: WalletChannel,
  rpc: Provider,
): FundingWallet {
  return {
    buyerAddress: channel.buyerAddress,
    signQuote: quote => channel.signQuote(quote),
    wallet: {
      kind: "evm",
      service: {
        async purchaseCard({ intent }) {
          const { email } = await session.getProfile();
          const hash = await channel.pay(intent, email);
          if (!isHexString(hash, 32)) throw new Error("Invalid transaction hash");
          return { hash, wait: () => rpc.waitForTransaction(hash, 1, 120_000) };
        },
      },
    },
  };
}
```

In `order.ts`, replace the call to `evmWallet` with `browserWallet(session, channel, rpc)`. The backend passes the returned adapter into `purchase`. A timeout waiting for the receipt leaves a payment to investigate. [Resume from the saved hash](#recover-an-interrupted-purchase).

**If your client uses separate HTTP requests**, you can split the same workflow across handlers. Keep the quote, proof, intent and payment in your backend storage. Use this path instead of starting another `session.purchaseCard()` for the same request.

| Step | Server method | What to check |
| --- | --- | --- |
| Request terms | `session.quoteOrder(operation, query)` | Program, card, source token, chain, amount, supported method and expiry |
| Reserve after wallet consent | `session.reserveOrder(operation, { quoteId, signature })` | Save proof first. Check the returned intent against the accepted quote, buyer and authorization |
| Execute payment | `service.purchaseCard({ intent })` in the wallet | Check `isEvmOrderIntent` or `isSolanaOrderIntent` on the backend first. These helpers narrow the type. Also check expiry, ownership, and that no prior payment exists |
| Confirm once verified | `session.confirmOrder(operation, intentId, payment)` | Use the evidence [described below](#save-progress-before-moving-funds) for this intent |
| Check fulfillment | `session.getOrderStatus(orderId)` | Use the order ID from confirmation |

For a recovered intent that omits its quote, attach only the original saved quote for that reservation. Payment methods other than EVM or Solana `fee-authorization` require their own execution flow. For example, a deposit quote may specify a receiving address and a mandatory tag. Never send a deposit to an address inferred from a contract example.

### EVM swaps and contract calls

The SDK uses the signed authorization to select the contract method. The program ID comes from `cardProgram` or `quote.programId`. When both are present they must match. A `silver` segment identifies a non-reloadable card and a `carbon` segment identifies a reloadable card.

- **Direct USDC** calls `buyCardDirectV2`. The route resolver is skipped.
- **Swap** calls `swapAndBuyV2`. Configure `resolveSwapRoute` on the wallet service. Return an executable `EvmSwapRoute` from your trusted routing source. The request includes the buyer, proxy, chain, source and settlement tokens, exact input and minimum output. Use base units. For compatible human-readable 1inch data, call `fromPartnerSwapParams(params, sourceDecimals, settlementDecimals)`.
- For an existing executable route, pass `wallet.options.route` on the EVM purchase. Use `wrapNative: true` only for a wrapped-native source when the customer authorizes wrapping the shortfall. `swapValueWei` defaults to `0n`. If using the browser bridge, configure the resolver on the client service or explicitly relay approved route options with a codec for bigint values.

The wallet SDK verifies the connected network, proxy, buyer, settlement token, current nonce, admin signature, validity and limits. A low allowance may trigger an ERC-20 approval before the purchase. A wrap or approval hash cannot confirm a card order.

For partner EVM payments, use Ethereum (ETH, `ETHEREUM`, chain 1), Binance (BNB Smart Chain, `BINANCE`, chain 56) or Base (`BASE`, chain 8453). The SDK also recognizes Sepolia (11155111) and BSC Testnet (97). Discovery and deployed contracts determine availability. On chain 97 the SDK checks for both v2 methods before wallet writes. Use another enabled network if the proxy upgrade is pending.

### Pay on Solana

Install the companion SDK in the Node.js application that prepares and submits the transaction.

```sh
npm install @zebec-network/zebec-card-v2-sdk@3.0.3 @solana/web3.js@^1.98.2
npm install --save-dev @types/bn.js
```

Use a provider wallet with `publicKey`, `signTransaction` and `signAllTransactions`. For a user-controlled wallet, forward the signing requests to the authenticated client and return the signed transactions to the provider. Keep transaction construction on the server to avoid bundling the Node crypto and Buffer dependencies in this preview. The separate `signMessage` function returns the wallet's raw signature bytes.

**Server · `solana.ts`**

```ts
import { Connection } from "@solana/web3.js";
import { createAnchorProvider, ZebecCardV2Service, type AnchorWallet } from "@zebec-network/zebec-card-v2-sdk";
import { ZebecCardSolanaService } from "@zebec-network/partners-card-sdk";
import type { PartnerQuote, PartnerSession } from "@zebec-network/partners-card-sdk/server";
import type { FundingWallet } from "./purchase";

export function solanaWallet(
  session: PartnerSession,
  connection: Connection,
  network: "devnet" | "mainnet-beta",
  wallet: AnchorWallet,
  review: (quote: PartnerQuote) => Promise<boolean>,
  signMessage: (message: Uint8Array) => Promise<Uint8Array>,
): FundingWallet {
  const provider = createAnchorProvider(connection, wallet, { commitment: "confirmed" });
  const cards = ZebecCardV2Service.create(provider, network);
  const service = new ZebecCardSolanaService(cards, {
    getProfile: () => session.getProfile(),
  });
  return {
    buyerAddress: wallet.publicKey.toBase58(),
    wallet: { kind: "solana", service },
    signQuote: async quote => {
      if (!(await review(quote))) throw new Error("Customer declined the quote");
      const bytes = new TextEncoder().encode(quote.signingMessage);
      return Buffer.from(await signMessage(bytes)).toString("base64");
    },
  };
}
```

Pass `solanaWallet(session, connection, network, wallet, review, signMessage)` to `purchase` as the funding wallet and set `selection.chain` to `"SOLANA"`. Select `devnet` for a testnet quote and `mainnet-beta` for mainnet. The companion SDK checks the RPC URL, so the devnet endpoint must contain `devnet`.

The wallet service checks the wallet, network, settlement mint, expiry and shared purchase counter. It builds `buySilverCardV2` for Silver or `buyCarbonCardV2` for Carbon. For Jupiter swaps, preserve the backend-supplied transaction bytes and matching quote. The authorization binds the swap instruction.

**Capture the signature in your wallet's signing callback before returning the signed transaction.** Save it with the current intent, blockhash and authorized `nextCardCounter`. The service returns only after finalization, so an interruption may happen before the journal receives the result. Check that signature on-chain before sending another transaction. Another buyer can advance the shared counter. Never edit the counter in an existing authorization.

## Save progress before moving funds

Provide a `PurchaseJournal` from your backend. Generate one request ID for a customer's purchase attempt and reuse it on retries. Check for an existing record **before** calling the SDK to avoid asking the customer to sign again. The SDK calls `begin` after quote consent, so the storage layer must also handle concurrent submissions atomically.

| Method | Required behavior |
| --- | --- |
| `begin({ operation, quote, proof })` | Commit a new record once. Return `true` for the first insert and `false` for a duplicate. Throw on storage errors |
| `saveIntent(intentId)` | Persist the ID before the wallet can pay. Keep the accepted quote and proof |
| `savePayment(intentId, payment)` | Persist `{ txHash }` before waiting on EVM. On Solana persist `{ txHash: signature, purchaseCounter }` after finalization |

<details>
<summary>Example server implementation with file-backed SQLite</summary>

**Server · `journal.ts`** uses the experimental `node:sqlite` API available in Node.js 22.22.3. Use a private persistent database. For multiple server instances, use a shared transactional database with an equivalent uniqueness constraint. Restrict access to records containing signatures and personal data.

```ts
import { DatabaseSync } from "node:sqlite";
import type { PurchaseJournal } from "@zebec-network/partners-card-sdk/server";

export function openJournal(
  db: DatabaseSync,
  scope: { partner: string; userId: string; requestId: string },
) {
  const key = JSON.stringify([scope.partner, scope.userId, scope.requestId]);
  db.exec(`CREATE TABLE IF NOT EXISTS purchases (
    id TEXT PRIMARY KEY, signed_request TEXT NOT NULL,
    intent_id TEXT, payment TEXT, order_id TEXT
  )`);
  const requireWrite = (changes: number | bigint) => {
    if (Number(changes) !== 1) throw new Error("Unexpected purchase state");
  };
  const journal: PurchaseJournal = {
    async begin(entry) {
      const result = db.prepare(`INSERT INTO purchases (id, signed_request)
        VALUES (?, ?) ON CONFLICT(id) DO NOTHING`).run(key, JSON.stringify(entry));
      return Number(result.changes) === 1;
    },
    async saveIntent(intentId) {
      requireWrite(db.prepare(`UPDATE purchases SET intent_id = ?
        WHERE id = ? AND intent_id IS NULL`).run(intentId, key).changes);
    },
    async savePayment(intentId, payment) {
      requireWrite(db.prepare(`UPDATE purchases SET payment = ?
        WHERE id = ? AND intent_id = ? AND payment IS NULL`)
        .run(JSON.stringify(payment), key, intentId).changes);
    },
  };
  return {
    journal,
    read: () => db.prepare("SELECT * FROM purchases WHERE id = ?").get(key),
    saveOrder(intentId: string, orderId: string) {
      requireWrite(db.prepare(`UPDATE purchases SET order_id = ?
        WHERE id = ? AND intent_id = ? AND (order_id IS NULL OR order_id = ?)`)
        .run(orderId, key, intentId, orderId).changes);
    },
  };
}
```

Open the database once with `new DatabaseSync("/private/persistent/path/purchases.db")` using a path you control. Use an environment-specific partner identifier for the scope. Keep secrets out of the key. Use `openJournal(db, scope)` per request. If `read()` returns a row, follow the recovery table. Otherwise pass `journal` to the purchase and call `saveOrder(result.intentId, result.orderId)` on success.

</details>

## Track fulfillment and display cards

A payment receipt proves blockchain execution. The confirmation response means Zebec accepted the order for processing. Only `transactionStatus === "SUCCESS"` indicates successful card issuance or reload.

**Server · `status.ts`** performs a bounded check. Run it in a worker, or schedule each read separately. Keep the order ID if the poll window ends.

```ts
import { setTimeout as delay } from "node:timers/promises";
import type { PartnerSession } from "@zebec-network/partners-card-sdk/server";

export async function trackOrder(session: PartnerSession, orderId: string) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const status = await session.getOrderStatus(orderId);
    switch (status.transactionStatus) {
      case "SUCCESS":
        return {
          status,
          card: status.cardId ? await session.getCard(status.cardId) : undefined,
        };
      case "FAILED":
      case "CANCELED":
      case "REFUNDED":
        return { status };
    }
    if (attempt < 5) await delay(Math.min(2_000 * 2 ** attempt, 30_000));
  }
  return { pending: true, orderId };
}
```

Keep `PENDING`, `PROCESSING` and `VALIDATED` orders in progress. Resume polling with backoff if the worker returns `pending`. Handle new or unknown states conservatively. Display only the card data required by the current screen.

- `session.listCards()` returns a `cards` array for selecting Carbon cards. Inspect `capabilities.canReload` and respect stale balance indicators.
- `session.getCard(cardId)` returns the selected card summary, including available balance.
- `session.listCardTransactions(cardId, { page: 1, take: 20 })` returns `items` and `itemCount`. The optional `term` supports `allTime`, `currentMonth`, `lastSixMonths` and `lastYear`.

## Recover an interrupted purchase

Look up the original request using the **same partner, customer and environment**. The absence of a saved hash alone does not prove a payment was never broadcast.

| Last known state | Next action |
| --- | --- |
| Quote expired before signing | Request a fresh quote and show the new terms for consent |
| Signed proof saved, reservation response missing | Retry `session.reserveOrder(operation, proof)` with the stored quote ID and signature. Save the recovered intent ID |
| Intent saved, wallet outcome unknown | Call `session.getIntent(operation, intentId)`. If it contains an order ID, resume polling. Otherwise check the original wallet, chain and any saved signatures. Avoid a second payment |
| EVM hash saved | Fetch its receipt on the original network. Require the matching purchase hash and `status === 1`. Investigate replacements, failures and timeouts before continuing |
| Solana signature saved | Verify finalization with no transaction error, then use the original signature and purchase counter |
| Payment verified, confirmation response missing | Read the intent first. If there is no order ID, retry `session.confirmOrder(operation, intentId, payment)` with the same evidence |
| Order ID saved | Resume `session.getOrderStatus(orderId)`. Never start another purchase to refresh status |

**Handle errors by stage.** `PaymentSaveError` exposes `intentId` and `payment` if storing submitted evidence failed. Securely preserve them before reconciling. Timeouts, wallet rejections and RPC errors can occur independently of HTTP responses.

For non-success HTTP responses, catch `PartnerApiError` from `/server`. Use `status` and `correlationId` for diagnostics. Inspect `payload` privately. Never log access tokens, OTPs, wallet proofs, full profiles or raw error bodies.

| HTTP status | Suggested handling |
| --- | --- |
| 400 or 422 | Check the selected program, amounts, profile, wallet and request fields |
| 401 or 403 | Check session expiry, assigned origin, credentials and operation permissions. Reauthenticate if needed |
| 409 | Investigate the existing intent or order for the customer. Never pay a conflicting intent using a new quote |
| 429 | Respect `retryAfter` and back off |
| 5xx or network timeout | Retry reads with backoff. Reconcile any write using its original IDs and evidence first |

## Aleo checkout

When enabled, Carbon checkout lets the customer fund a card with a private USDCx deposit. It has its own payment lifecycle. Use the customer's delegated session and a UUID saved once per checkout.

**Server · `checkout.ts`**

```ts
import type { PartnerSession } from "@zebec-network/partners-card-sdk/server";

export function startCheckout(
  session: PartnerSession,
  requestId: string,
  target: { programId: string } | { cardId: string },
) {
  return "cardId" in target
    ? session.reloadCheckout({ requestId, cardId: target.cardId })
    : session.createCheckout({ requestId, programId: target.programId });
}
```

Save `orderId` and `operation` (`"create"` or `"reload"`). Retry creation with the same UUID and target. Poll `session.getCheckout(operation, orderId)`.

1. **`awaiting_payment`** — Show the returned `network`, `tokenProgram`, `depositAddress` and `paymentExpiresAt`. Allow payment only while the address is present and the window is open.
2. **`payment_received`** — Zebec detected the deposit. If `fundingReviewRequired` is true, route it for review. For manual approval, call `api.quoteCheckout(operation, orderId)`, review the returned card amount, currency and expiry, then call `api.approveCheckout(operation, orderId, quoteId)` with the approved quote ID. Automatic approval integrations can continue polling.
3. **`card_funded`** — Show the funded card using the returned `cardId`. Track `fulfillmentStatus` for processing or failure details.

For a verified late deposit, `api.reconcileCheckout(operation, orderId, transactionId)` records evidence for review. Keep these partner-signed operations on the server. Checkout does not call `session.confirmOrder()`.

## Test in the sandbox

From the SDK checkout, run `npm test` to build the SDK and run offline tests. Test approval cancellation, duplicate submissions, interrupted receipt waiting, lost confirmation responses and switching between two customers in your application.

The optional live scripts below exercise `ZebecCardClient`. **They spend testnet funds and create real sandbox orders.** Use dedicated test wallets and a private, uncommitted `.env` in the SDK checkout. Use the three [server settings](#install) above plus the following values.

| Setting | Value |
| --- | --- |
| `PARTNER_USER_EMAIL`, `SOURCE_AMOUNT` | Sandbox cardholder and positive decimal USDC amount. Enter the OTP when prompted. For automation, use a valid `PARTNER_ACCESS_TOKEN` or the email with `PARTNER_OTP_CODE` |
| `PARTNER_PROGRAM_ID` | Optional eligible program for first issuance |
| `PARTNER_CARD_ID` | Required by the scripts to reload an existing Carbon card when the customer already has cards |
| `EVM_RPC_URL`, `EVM_PRIVATE_KEY` | Dedicated test wallet with gas and direct USDC. `EVM_CHAIN_ID` defaults to Sepolia (`11155111`). `PARTNER_SOURCE_CHAIN` overrides the API chain name |
| `SOLANA_PRIVATE_KEY`, `SOLANA_RPC_URL` | Devnet key in base58 or JSON byte-array format with SOL and the program's devnet USDC. RPC URL is optional |

Choose **one** script for your network.

```sh
npm run test:e2e:evm
```

```sh
npm run test:e2e:solana
```

For a run started with the individual session methods, use `npm run test:e2e:session:evm` or `npm run test:e2e:session:solana`. Always resume with the original script family. Each family tracks its own payments.

The scripts save local progress under `test/.partner-orders.local/`. Preserve these private records when resuming an interrupted run. They check order acceptance. Sandbox issuer fulfillment may remain pending, so use a fresh test customer for another first issuance.

## Migrate from 1.x

| Previous integration | Preview equivalent |
| --- | --- |
| EVM API-key constructor and `purchaseCardWithUsdc` | Use `PartnerApi` on the server and `new ZebecCardEvmService(signer, { getProfile })` for payment |
| Solana constructor with `partnerApiAdapter` | Use `new ZebecCardSolanaService(cardService, { getProfile })` and the companion SDK |
| Application-managed quotes, payments and confirmations | Use `session.purchaseCard()` for supported EVM and Solana orders. Keep `service.purchaseCard({ intent })` only for the wallet step |

See the [server methods](src/partner-api.ts), [request and response types](src/partner-api-types.ts), [purchase implementation](src/purchase.ts) and [recovery tests](test/purchase.test.js) for the exact interfaces and examples.
