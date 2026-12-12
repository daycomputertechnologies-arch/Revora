# REVORA Frontend Wiring — Design

Date: 2026-12-12
Status: Proposed
Owner: REVORA

## Intent

The REVORA protocol and off-chain lifecycle code exist, but the browser UI is still a static mock. The MVP needs a wallet-connected application that builds, signs, submits and confirms real agreements on a Cardano test network.

The frontend must demonstrate the full lifecycle:

1. Connect a CIP-30 wallet.
2. Create an agreement.
3. Fund the agreement.
4. Distribute to selected participants.
5. Claim as a participant.
6. Cancel before the claim window.
7. Sweep after expiry.

It must also show agreement state, transaction hashes, confirmation status and chain verification links.

## Goals

- Reuse the existing browser-safe exports from `off-chain/src/revora.ts`.
- Keep transaction construction, signing, submission and confirmation distinct.
- Show transaction status accurately before reporting success.
- Use integer lovelace and basis points in the UI.
- Support a local Yaci devnet and, when configured, a public test network.
- Keep the existing dark visual direction.
- Keep the frontend independently buildable with Vite.

## Non-goals

- No protocol changes.
- No token marketplace or investment features.
- No wallet seed phrase handling.
- No server-side custody or private key storage.
- No production deployment, analytics or backend.
- No redesign of the on-chain validator.

## Constraints

- The frontend must not import `off-chain/src/node.ts` because it uses `node:fs`.
- `frontend/` must not become a source dependency of `off-chain/`.
- The shared interface remains `blueprint/plutus.json` and the root `.env` seam.
- The Vite dev server must not use port `5173`; the Yaci viewer already uses it. Use `5180`.
- Mainnet writes are disabled; the MVP targets devnet and public testnets.
- Allocation totals must equal `10_000` basis points.
- Creation requires a reserve of at least `2_000_000` lovelace until initial deposits are supported.

## Approaches Considered

### 1. Vite + vanilla TypeScript (chosen)

Add a small Vite application under `frontend/`. It imports the browser-safe REVORA bindings directly from `../off-chain/src/revora.ts`, builds transactions with the connected wallet and a chain provider, and renders the lifecycle with plain DOM code.

Trade-offs:

- Smallest useful toolchain.
- Fast dev server and simple production bundle.
- No React or framework overhead.
- Manual DOM updates, acceptable for one screen.

### 2. Next.js application

A React/Next.js app with routes and server components.

Trade-offs:

- More structure and a familiar component model.
- Adds a server layer the MVP does not need.
- More dependencies, build time and moving parts.
- Higher risk of accidentally exposing provider keys server-side or client-side.

### 3. Static HTML plus esbuild bundle

Keep the static page and add an esbuild step that bundles the off-chain code into one browser script.

Trade-offs:

- Minimal runtime.
- Awkward module boundaries and development loop.
- Vite already supplies the same bundle plus a dev server and TypeScript handling.

## Chosen Design

### Application shape

`frontend/` becomes a standalone Vite app:

```
frontend/
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── .env.example
└── src/
    ├── main.ts
    ├── styles.css
    ├── config.ts
    ├── chain.ts
    ├── agreement-store.ts
    ├── format.ts
    └── ...
```

`npm --prefix frontend run dev` starts the app on port `5180`. `npm --prefix frontend run build` emits a browser bundle. The app has no Node-only imports.

### Chain connection

Configuration comes from Vite environment variables. Vite uses the repository root as its `envDir`, so the frontend reads the shared `.env` seam directly and degrades when keys are blank:

- `INDEXER_URL` and optional `YACI_ADMIN_URL`: local Yaci devnet. This is the default demo path.
- `BLOCKFROST_PROJECT_ID` and `CARDANO_NETWORK` (`preview` or `preprod`): public test network fallback.

Vite exposes those keys with `envPrefix: ["VITE_", "INDEXER_URL", "YACI_ADMIN_URL", "BLOCKFROST_PROJECT_ID", "CARDANO_NETWORK"]`.

If a local devnet is configured, the app uses `YaciProvider`. Otherwise it uses `BlockfrostProvider`. The selected network is resolved to a Mesh `NetworkInput`:

- Public networks use their name.
- A local devnet uses `customNetwork` with genesis slot length, epoch length, system start and network magic read from the indexer.

The browser-safe network resolution helper lives in frontend code or in a new browser-safe off-chain module. It must not import `off-chain/src/node.ts`.

No mnemonic or private key is read or stored. The CIP-30 wallet supplies addresses and signatures.

### Demo timing

The protocol enforces a 30-day minimum claim window, so the UI must not imply that real-time waiting is required for every demo step.

- Main demo agreement: `claimStart = now + 120 seconds`, `claimExpiry = claimStart + 30 days`. The creator creates and funds it immediately, waits until `claimStart`, then distributes and claims.
- Sweep demo: create a second agreement with `claimStart = now - 31 days` and `claimExpiry = now - 1 day`, reserve only, no funding. It is already expired, so any wallet can sweep it immediately.
- Cancel demo: create an agreement with `claimStart` far enough in the future, then cancel before it.

No off-chain clock injection or devnet time control is required. The validator only requires the claim window length to be at least 30 days; it does not require `claimStart` to be in the future at creation.


### Wallet connection

- List available CIP-30 wallets from `window.cardano`.
- Connect with `BrowserWallet.enable(name)`.
- Display the wallet name, change address and network id.
- Derive payment and stake key hashes from the change address with `deserializeAddress`.
- Disable all write actions when the network is mainnet.
- Disconnect by clearing local UI state only.

### Agreement identification and persistence

An agreement is identified by its one-shot seed UTxO and the fixed asset name. Creation returns `{ built, seedUtxo, scripts }`.

The frontend stores created agreement descriptors in `localStorage`:

```ts
type SavedAgreement = {
  seed: { txHash: string; outputIndex: number };
  policyId: string;
  address: string;
  label?: string;
  createdAt: number;
  terminal?: { action: "cancelled" | "swept"; txHash: string; at: number };
};
```

Users can also add an agreement manually by entering `txHash#outputIndex`.

On load and after every confirmed transaction, the app calls `contract.findAgreementUtxos(seed)` and decodes the inline datum. If the list is empty and `terminal` is set, the app shows the terminal action and transaction link. If it is empty with no terminal record, it shows a generic closed/not-found state. The state panel shows:

- phase
- creator address
- claim start and expiry
- deposited lovelace
- reserve lovelace
- participant payment and stake hashes
- allocation basis points
- paid and outstanding lovelace
- NFT policy id, asset name and unit

### Create flow

Form fields:

- participants: Cardano address input per row, converted to payment and stake key hashes
- allocation basis points per row
- claim start: minutes from now
- claim duration: days, minimum 30
- reserve: ADA amount, minimum 2 ADA
- optional metadata hash

Client-side validation reuses or mirrors `validateAgreementInput`. The creator key hashes come from the connected wallet. The app calls `contract.createAgreementWithSeed(wallet, input)`, then `contract.submit(built, { wallet, waitForConfirmation: true })`.

After confirmation, the app saves the seed and agreement details locally and refreshes the state.

### Fund flow

- Creator-only in the UI.
- Before the amount input, show the claim window dates and the claim-expiry forfeiture rule.
- Require an explicit acknowledgment checkbox before the fund button becomes enabled.
- Amount input in ADA.
- Calls `contract.fundAgreement(wallet, seed, agreementUtxo, lovelace)`.
- Signs, submits and waits for confirmation.

### Distribute flow

- Creator-only in the UI.
- Lists participants with unpaid outstanding balances.
- Checkboxes choose a batch.
- Calls `contract.distributeAgreement(wallet, seed, agreementUtxo, indices)`.
- Signs, submits and waits for confirmation.

### Claim flow

- The connected wallet must match one participant payment key hash.
- The app finds the participant index from the decoded state.
- Calls `contract.claimAgreement(wallet, seed, agreementUtxo, index)`.
- Signs, submits and waits for confirmation.

### Cancel flow

- Creator-only.
- Enabled only while the agreement is active and the local clock is before `claimStart`.
- Calls `contract.cancelAgreement(wallet, seed, agreementUtxo)`.

### Sweep flow

- Enabled only after `claimExpiry`.
- Permissionless, so any connected wallet may submit.
- Calls `contract.sweepAgreement(wallet, seed, agreementUtxo)`.

### Submission and confirmation

All write actions go through one UI helper that uses the public `BuiltTx` methods directly, so the UI can expose each phase:

```ts
async function runAction(label, build) {
  setStatus("building");
  const built = await build();
  setStatus("awaiting-signature", built.txHash);
  try {
    await built.sign({ signers: wallet });
    setStatus("submitted", built.txHash);
    const inclusion = await built.awaitInclusion({ timeoutMs, pollMs });
    setStatus("confirmed", built.txHash, inclusion);
  } catch (error) {
    const normalized = toRevoraSubmitError(error, built.txHash);
    setStatus("failed", built.txHash, normalized);
  }
}
```

`submitAgreementTx` remains available for non-UI callers. The UI does not call it because it collapses signing, submission and confirmation into one status.

The UI displays:

- action name
- current phase: building, awaiting-signature, submitted, confirmed, failed
- transaction hash
- explorer link when the network has a public explorer
- normalized `RevoraSubmitError.code` and message on failure

A payment is never reported as completed before `confirmed === true`.


### Error handling

- Wallet not installed or rejected: show a clear message and remain disconnected.
- Wrong network or mainnet: disable writes.
- Missing provider config: show setup instructions.
- Missing agreement: show lookup help.
- Expired or not-yet-open claim window: disable the action and explain why.
- Insufficient wallet balance or minimum ADA failures: show the transaction error.
- Concurrency conflict: show the HTTP/transaction rejection and offer a refresh.

### Validation and tests

Pure helpers get unit tests where practical:

- allocation total and positive bounds
- address to key-hash parsing
- ADA-to-lovelace conversion
- action availability by phase and time
- participant lookup by payment key hash

No test signs with a real user wallet. Devnet integration remains in `off-chain`.

### Justfile

Add `frontend/Justfile` with:

- `dev` — Vite dev server on port 5180
- `build` — production bundle
- `test` — unit tests
- `clean` — remove `node_modules` and `dist`

Do not add a top-level aggregated `dev` target.

### Network validation limit

CIP-30 exposes only a network id, and preview and preprod both use `0`. The app cannot prove that a testnet wallet matches the configured test network. It shows the configured network and a warning, disables writes on mainnet, and lets the provider reject mismatched transactions. The demo uses a local devnet, where the network id is deterministic.

## Builder Check Resolutions

These decisions close the questions raised by the design review:

- Demo timing uses a two-minute start lead for the main flow and an already-expired agreement for sweep. No time travel or off-chain clock changes.
- No off-chain API changes are required. The frontend uses the public `BuiltTx` methods for phase-level status.
- The frontend reads the root `.env` through Vite's `envDir` and `envPrefix`.
- The funding disclosure and explicit acknowledgment are required by the spec and included in the design.
- Terminal actions are persisted locally so closed agreements remain understandable after reload.
- The CIP-30 network-id limitation is documented and handled with a warning plus provider-side failure.

## Open items for the builder

- Confirm whether Vite resolves the `.js` specifiers in `off-chain/src` to `.ts` sources. If not, add an alias or a small browser entry point.
- Decide whether to move network resolution into a shared browser-safe module or duplicate it in the frontend.
- Choose the exact explorer URL format for the configured test network.
- The 30-day minimum claim window and the 20-participant cap remain provisional protocol values.

