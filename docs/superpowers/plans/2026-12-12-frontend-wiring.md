# REVORA Frontend Wiring Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the static REVORA page with a Vite browser app that connects a CIP-30 wallet and creates, funds, distributes, claims, cancels and sweeps real agreements.

**Architecture:** A standalone `frontend/` Vite app imports the browser-safe REVORA lifecycle from `off-chain/src/revora.ts`. It reads the root `.env` connection seam, builds with a connected CIP-30 wallet and a Yaci/Blockfrost provider, and reports build, signature, submission and confirmation as separate states.

**Tech Stack:** Vite 8, TypeScript 5, vanilla DOM, `@meshsdk/core` 2.0.1, Vitest 5, CIP-30 wallets.

**Spec:** `docs/superpowers/specs/2026-12-12-frontend-wiring-design.md`

## Global Constraints

- Vite dev port is `5180`.
- Never import `off-chain/src/node.ts` in the frontend.
- Never request, store or log a mnemonic or private key.
- Mainnet writes are disabled.
- Allocations must total exactly `10_000` basis points.
- Maximum participants: `20`.
- Each allocation must be a positive integer.
- Minimum claim window: `2_592_000_000` ms (30 days).
- Minimum reserve at creation: `2_000_000` lovelace.
- Minimum participant output: `2_000_000` lovelace.
- Use integer lovelace and `BigInt`; never use floating point for money.
- Never report a payment as completed before `confirmed === true`.
- Read connection keys from the root `.env`: `INDEXER_URL`, `YACI_ADMIN_URL`, `BLOCKFROST_PROJECT_ID`, `CARDANO_NETWORK`.

## Review Focus

- A participant address that is malformed or has no stake credential must fail before a transaction is built.
- An expired or not-yet-open claim window must disable the action and explain why.
- A connected wallet that is not the creator or a participant must not be offered its unauthorized action.
- A confirmation timeout must leave the transaction visibly unconfirmed, never successful.
- A blank provider configuration must show setup guidance, not crash the page.

---

### Task 1: Scaffold the Vite app

**Files:**
- Create: `frontend/package.json`
- Create: `frontend/tsconfig.json`
- Create: `frontend/vite.config.ts`
- Create: `frontend/vitest.config.ts`
- Create: `frontend/index.html`
- Create: `frontend/src/main.ts`
- Create: `frontend/src/styles.css`
- Create: `frontend/.env.example`
- Delete: `frontend/app.js`

**Interfaces:**
- Consumes: `REVORA_ASSET_NAME` from `../off-chain/src/revora.ts`.
- Produces: a Vite app that builds with `npm --prefix frontend run build`.

- [ ] **Step 1: Create `frontend/package.json`**

```json
{
  "name": "revora-frontend",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc --noEmit && vite build",
    "preview": "vite preview",
    "test": "vitest run"
  },
  "dependencies": {
    "@meshsdk/core": "2.0.1"
  },
  "devDependencies": {
    "typescript": "^5.0.0",
    "vite": "^8.4.0",
    "vitest": "^5.1.0"
  }
}
```

- [ ] **Step 2: Create `frontend/tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "types": ["vite/client"]
  },
  "include": ["src", "vite.config.ts", "vitest.config.ts"]
}
```

- [ ] **Step 3: Create `frontend/vite.config.ts`**

```ts
import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  envDir: "..",
  envPrefix: [
    "VITE_",
    "INDEXER_URL",
    "YACI_ADMIN_URL",
    "BLOCKFROST_PROJECT_ID",
    "CARDANO_NETWORK",
  ],
  resolve: {
    alias: {
      "@revora/off-chain": resolve(__dirname, "../off-chain/src/revora.ts"),
    },
  },
  server: {
    port: 5180,
    fs: { allow: [".."] },
  },
});
```

- [ ] **Step 4: Create `frontend/vitest.config.ts`**

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
```

- [ ] **Step 5: Create a minimal `frontend/index.html` and `frontend/src/main.ts`**

`index.html` has `<div id="app"></div>` and `<script type="module" src="/src/main.ts"></script>`.

`src/main.ts`:

```ts
import { REVORA_ASSET_NAME } from "@revora/off-chain";

document.querySelector("#app")!.textContent = `REVORA ${REVORA_ASSET_NAME}`;
```

- [ ] **Step 6: Create `frontend/.env.example`**

```dotenv
INDEXER_URL=http://localhost:8080/api/v1/
YACI_ADMIN_URL=http://localhost:10000
CARDANO_NETWORK=preview
BLOCKFROST_PROJECT_ID=
```

- [ ] **Step 7: Install and verify**

Run: `npm --prefix frontend install`
Expected: install succeeds.

Run: `npm --prefix frontend run build`
Expected: `tsc --noEmit` passes, Vite writes `frontend/dist`.

- [ ] **Step 8: Commit**

```bash
git add frontend
git commit -m "chore: scaffold Vite frontend"
```

---

### Task 2: Money, addresses and form validation

**Files:**
- Create: `frontend/src/format.ts`
- Create: `frontend/src/validation.ts`
- Create: `frontend/src/format.test.ts`
- Create: `frontend/src/validation.test.ts`

**Interfaces:**
- Consumes: `deserializeAddress` from `@meshsdk/core`.
- Produces:
  - `parseAdaToLovelace(value: string): bigint`
  - `formatLovelace(value: bigint): string`
  - `keyHashesFromAddress(address: string): { paymentKeyHash: string; stakeKeyHash: string }`
  - `validateFormParticipants(rows: { address: string; allocationBps: number }[]): void`
  - `validateClaimTimes(claimStart: number, claimExpiry: number): void`

- [ ] **Step 1: Write failing tests in `format.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { formatLovelace, parseAdaToLovelace } from "./format.js";

describe("parseAdaToLovelace", () => {
  it("parses whole and fractional ADA exactly", () => {
    expect(parseAdaToLovelace("2")).toBe(2_000_000n);
    expect(parseAdaToLovelace("1.25")).toBe(1_250_000n);
    expect(parseAdaToLovelace("0.000001")).toBe(1n);
  });
  it("rejects more than six decimals and non-numeric input", () => {
    expect(() => parseAdaToLovelace("1.0000001")).toThrow();
    expect(() => parseAdaToLovelace("abc")).toThrow();
    expect(() => parseAdaToLovelace("")).toThrow();
  });
  it("formats lovelace without floating point", () => {
    expect(formatLovelace(2_000_000n)).toBe("2");
    expect(formatLovelace(1_250_000n)).toBe("1.25");
  });
});
```

- [ ] **Step 2: Run tests and confirm failure**

Run: `npm --prefix frontend test -- src/format.test.ts`
Expected: FAIL because `format.js` does not exist.

- [ ] **Step 3: Implement `format.ts`**

Use string splitting and `BigInt`; do not use `Number` or `parseFloat`.

- [ ] **Step 4: Write failing tests in `validation.test.ts`**

Use this known address:

```ts
const address =
  "addr_test1qrxlyaqdeh8z2j36p9mjgt8e7zkgkwyfrmj3qvw4tfye5nunnnt00nk9zjwtte8tl6v6a8waxxgdl4mxrvtr9y8damkqymjfpd";
```

Assert:

```ts
expect(keyHashesFromAddress(address)).toEqual({
  paymentKeyHash: "cdf2740dcdce254a3a0977242cf9f0ac8b38891ee51031d55a499a4f",
  stakeKeyHash: "939cd6f7cec5149cb5e4ebfe99ae9ddd3190dfd7661b163290edeeec",
});
expect(() => keyHashesFromAddress("not-an-address")).toThrow();
```

Assert `validateFormParticipants` rejects:

- zero rows
- more than 20 rows
- any allocation that is not a positive integer
- a total that is not `10_000`
- duplicate address pairs

Assert `validateClaimTimes` rejects windows shorter than `2_592_000_000` ms.

- [ ] **Step 5: Run tests and confirm failure**

Run: `npm --prefix frontend test -- src/validation.test.ts`
Expected: FAIL because `validation.js` does not exist.

- [ ] **Step 6: Implement `validation.ts`**

Convert each address with `keyHashesFromAddress`, then enforce the exact rules above. Reuse `MIN_CLAIM_WINDOW_MS`, `MAX_PARTICIPANTS` and `BASIS_POINTS` from `@revora/off-chain`.

- [ ] **Step 7: Run tests and verify**

Run: `npm --prefix frontend test -- src/format.test.ts src/validation.test.ts`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add frontend/src/format.ts frontend/src/validation.ts frontend/src/format.test.ts frontend/src/validation.test.ts
git commit -m "feat: add frontend money and address validation"
```

---

### Task 3: Local agreement store and terminal state

**Files:**
- Create: `frontend/src/agreement-store.ts`
- Create: `frontend/src/agreement-store.test.ts`

**Interfaces:**
- Produces:
  - `type SavedAgreement`
  - `loadAgreements(storage: Storage): SavedAgreement[]`
  - `saveAgreement(storage: Storage, agreement: SavedAgreement): void`
  - `markTerminal(storage: Storage, seed: RevoraSeedUtxo, terminal: SavedAgreement["terminal"]): void`
  - `removeAgreement(storage: Storage, seed: RevoraSeedUtxo): void`
  - `agreementKey(seed: RevoraSeedUtxo): string`

- [ ] **Step 1: Write failing tests**

Use a minimal in-memory `Storage` implementation. Assert:

```ts
const key = agreementKey({ txHash: "aa", outputIndex: 0 });
expect(key).toBe("aa#0");
expect(loadAgreements(memory)).toEqual([]);
saveAgreement(memory, {
  seed: { txHash: "aa", outputIndex: 0 },
  policyId: "bb",
  address: "addr_test1...",
  createdAt: 1,
});
expect(loadAgreements(memory)).toHaveLength(1);
markTerminal(memory, { txHash: "aa", outputIndex: 0 }, {
  action: "cancelled",
  txHash: "cc",
  at: 2,
});
expect(loadAgreements(memory)[0].terminal?.action).toBe("cancelled");
```

Also assert malformed JSON yields `[]`, and a duplicate seed replaces the existing record.

- [ ] **Step 2: Run test and confirm failure**

Run: `npm --prefix frontend test -- src/agreement-store.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `agreement-store.ts`**

Use storage key `revora.agreements.v1`. Store an array. Parse defensively and return `[]` on error.

- [ ] **Step 4: Run tests and verify**

Run: `npm --prefix frontend test -- src/agreement-store.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/agreement-store.ts frontend/src/agreement-store.test.ts
git commit -m "feat: persist agreement list in the browser"
```

---

### Task 4: Chain configuration and provider

**Files:**
- Create: `frontend/src/config.ts`
- Create: `frontend/src/chain.ts`
- Create: `frontend/src/config.test.ts`

**Interfaces:**
- Consumes: `YaciProvider`, `BlockfrostProvider`, `customNetwork` from `@meshsdk/core`.
- Produces:
  - `type ChainEnv = { indexerUrl: string; yaciAdminUrl: string; blockfrostProjectId: string; cardanoNetwork: string }`
  - `readChainEnv(source: Record<string, string | undefined>): ChainEnv`
  - `selectChainKind(env: ChainEnv): "yaci" | "blockfrost" | "missing"`
  - `createChain(env: ChainEnv): Promise<{ provider: RevoraProvider; network: NetworkInput; label: string; explorerBase?: string }>`

- [ ] **Step 1: Write failing config tests**

Assert `selectChainKind` returns `"yaci"` when `INDEXER_URL` is set, `"blockfrost"` when only `BLOCKFROST_PROJECT_ID` is set, and `"missing"` when both are blank. Assert `readChainEnv` trims values and defaults `CARDANO_NETWORK` to `"preview"`.

- [ ] **Step 2: Run tests and confirm failure**

Run: `npm --prefix frontend test -- src/config.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `config.ts`**

Read `import.meta.env` in the default caller, but keep `readChainEnv` pure for tests.

- [ ] **Step 4: Implement `chain.ts`**

Yaci path:

```ts
const provider = new YaciProvider(env.indexerUrl, env.yaciAdminUrl || undefined);
const genesis = await provider.get("genesis").catch(() => null);
const latest = await provider.get("blocks/latest");
```

Build a `customNetwork` with 1 s slots unless genesis gives values. Throw a clear error if the latest block has no slot or time.

Blockfrost path: `new BlockfrostProvider(env.blockfrostProjectId)`, network is `env.cardanoNetwork`.

Explorer bases:

- preview: `https://preview.cardanoscan.io/transaction/`
- preprod: `https://preprod.cardanoscan.io/transaction/`
- devnet: none

- [ ] **Step 5: Run tests and verify**

Run: `npm --prefix frontend test -- src/config.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/config.ts frontend/src/chain.ts frontend/src/config.test.ts
git commit -m "feat: add browser chain configuration"
```

---

### Task 5: CIP-30 wallet connection

**Files:**
- Create: `frontend/src/wallet.ts`

**Interfaces:**
- Consumes: `BrowserWallet`, `deserializeAddress` from `@meshsdk/core`.
- Produces:
  - `type ConnectedWallet = { name: string; wallet: BrowserWallet; address: string; paymentKeyHash: string; stakeKeyHash: string; networkId: number }`
  - `listWallets(): { name: string; displayName: string; icon: string }[]`
  - `connectWallet(name: string): Promise<ConnectedWallet>`

- [ ] **Step 1: Implement `wallet.ts`**

Use `BrowserWallet.getInstalledWallets()` for the list. Enable with `BrowserWallet.enable(name)`. Read `getChangeAddress()` and `getNetworkId()`. Derive key hashes with `deserializeAddress`. Throw a clear error when the change address has no stake credential.

- [ ] **Step 2: Verify typecheck**

Run: `npm --prefix frontend run build`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add frontend/src/wallet.ts
git commit -m "feat: connect CIP-30 wallets"
```

---

### Task 6: Agreement state loading and action availability

**Files:**
- Create: `frontend/src/actions.ts`
- Create: `frontend/src/actions.test.ts`

**Interfaces:**
- Consumes: `AgreementState`, `AgreementParticipantState`, `RevoraContract` from `@revora/off-chain`.
- Produces:
  - `participantIndexFor(state: AgreementState, paymentKeyHash: string): number | null`
  - `actionAvailability(input: { state: AgreementState; now: number; isCreator: boolean; participantIndex: number | null }): { fund: boolean; distribute: boolean; claim: boolean; cancel: boolean; sweep: boolean }`
  - `outstandingRows(state: AgreementState): { index: number; participant: AgreementParticipantState; outstanding: bigint }[]`
  - `waitForAgreement(contract: RevoraContract, seed: RevoraSeedUtxo, timeoutMs = 60_000): Promise<UTxO>`

- [ ] **Step 1: Write failing tests**

Build a small `AgreementState` fixture. Assert:

- `participantIndexFor` returns the matching index and `null` when absent.
- Fund and cancel are allowed only before `claimStart`.
- Distribute and claim are allowed only inside `[claimStart, claimExpiry)`.
- Sweep is allowed only after `claimExpiry`.
- Fund, distribute and cancel require `isCreator`.
- Claim requires `participantIndex !== null`.
- `outstandingRows` returns `entitlement - paid` and excludes zero rows.

- [ ] **Step 2: Run tests and confirm failure**

Run: `npm --prefix frontend test -- src/actions.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `actions.ts`**

Use `Date.now()` only in callers. `waitForAgreement` polls `contract.findAgreementUtxos(seed)` every 2 s until a UTxO exists or the timeout expires. Throw `"Agreement was not indexed in time"` on timeout.

- [ ] **Step 4: Run tests and verify**

Run: `npm --prefix frontend test -- src/actions.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/actions.ts frontend/src/actions.test.ts
git commit -m "feat: add agreement action availability"
```

---

### Task 7: Submission status pipeline

**Files:**
- Create: `frontend/src/submit.ts`

**Interfaces:**
- Consumes: `BuiltTx`, `BrowserWallet`, `toRevoraSubmitError` from `@revora/off-chain`.
- Produces:
  - `type SubmitPhase = "building" | "awaiting-signature" | "submitted" | "confirmed" | "failed"`
  - `type SubmitUpdate = { phase: SubmitPhase; txHash?: string; error?: { code: string; message: string } }`
  - `submitWithStatus(built: BuiltTx, wallet: BrowserWallet, onUpdate: (update: SubmitUpdate) => void, options?: { timeoutMs?: number; pollMs?: number }): Promise<{ txHash: string; confirmed: boolean }>`

- [ ] **Step 1: Implement `submit.ts`**

Call `built.sign({ signers: wallet as never })`, then emit `"submitted"`, then `built.awaitInclusion(...)`. On error call `toRevoraSubmitError(error, built.txHash)` and emit `"failed"` with its `code` and `message`. Emit `"confirmed"` only after inclusion.

- [ ] **Step 2: Verify typecheck**

Run: `npm --prefix frontend run build`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add frontend/src/submit.ts
git commit -m "feat: surface signing and confirmation phases"
```

---

### Task 8: Create and fund flows

**Files:**
- Create: `frontend/src/views/create.ts`
- Create: `frontend/src/views/fund.ts`
- Modify: `frontend/src/main.ts`

**Interfaces:**
- Consumes: `RevoraContract.createAgreementWithSeed`, `fundAgreement`, `validateAgreementInput`, `parseAdaToLovelace`, `validateFormParticipants`, `validateClaimTimes`, `saveAgreement`, `waitForAgreement`, `submitWithStatus`.
- Produces: create and fund sections wired to the connected wallet and contract.

- [ ] **Step 1: Implement create form**

Fields:

- participant address and basis points rows (add/remove)
- claim start minutes from now, default `2`
- claim duration days, default `30`
- reserve ADA, default `2`
- optional metadata hash

Build `RevoraAgreementInput` with creator key hashes from `ConnectedWallet`, `claimStart = Date.now() + minutes * 60_000`, `claimExpiry = claimStart + days * 86_400_000`. Call `validateAgreementInput` before building. After confirmation, save the returned seed and refresh state.

- [ ] **Step 2: Implement fund form**

Show the claim start and expiry as dates and this exact disclosure:

> Funds added to this agreement are distributed to participants only inside the claim window. After `claim_expiry`, any remaining participant entitlement can no longer be claimed and is returned to the creator by sweep.

Require a checkbox before enabling Fund. Convert ADA with `parseAdaToLovelace`. Reject amounts below `2_000_000n`. Call `fundAgreement`, then `submitWithStatus`.

- [ ] **Step 3: Verify build**

Run: `npm --prefix frontend run build`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add frontend/src/views/create.ts frontend/src/views/fund.ts frontend/src/main.ts
git commit -m "feat: wire create and fund flows"
```

---

### Task 9: Distribute, claim, cancel and sweep flows

**Files:**
- Create: `frontend/src/views/transitions.ts`
- Modify: `frontend/src/main.ts`
- Modify: `frontend/src/styles.css`

**Interfaces:**
- Consumes: `distributeAgreement`, `claimAgreement`, `cancelAgreement`, `sweepAgreement`, `actionAvailability`, `participantIndexFor`, `outstandingRows`, `submitWithStatus`, `markTerminal`.
- Produces: lifecycle controls with authorization and time gating.

- [ ] **Step 1: Implement distribute**

Render unpaid participant rows with checkboxes. Enable only when creator, active and inside the claim window. Call `distributeAgreement(wallet, seed, utxo, indices)`.

- [ ] **Step 2: Implement claim**

Find the connected wallet's participant index. Enable only inside the claim window. Call `claimAgreement(wallet, seed, utxo, index)`. If no index, show `"Connected wallet is not a participant in this agreement."`

- [ ] **Step 3: Implement cancel**

Enable only for the creator before `claimStart`. Call `cancelAgreement`. On confirmation call `markTerminal(..., { action: "cancelled", txHash, at: Date.now() })`.

- [ ] **Step 4: Implement sweep**

Enable only after `claimExpiry`. Permissionless. Call `sweepAgreement`. On confirmation call `markTerminal(..., { action: "swept", txHash, at: Date.now() })`.

- [ ] **Step 5: Verify build**

Run: `npm --prefix frontend run build`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/views/transitions.ts frontend/src/main.ts frontend/src/styles.css
git commit -m "feat: wire distribute, claim, cancel and sweep"
```

---

### Task 10: Agreement dashboard and transaction feedback

**Files:**
- Create: `frontend/src/views/dashboard.ts`
- Modify: `frontend/src/main.ts`
- Modify: `frontend/src/styles.css`

**Interfaces:**
- Consumes: `loadAgreements`, `saveAgreement`, `findAgreementUtxos`, `decodeAgreementState`, `agreementStateValue`, `formatLovelace`, `SubmitUpdate`.
- Produces: agreement list, lookup, state table, transaction status and explorer links.

- [ ] **Step 1: Implement agreement list**

Show saved agreements and a manual lookup field accepting `txHash#outputIndex`. Selecting an agreement loads its state from chain. Add a button to add the manual seed to the saved list.

- [ ] **Step 2: Implement state table**

Show phase, creator key hashes, claim start/expiry, deposited, reserve, state value, NFT policy, asset name and participants. Show paid and outstanding per participant. Use `formatLovelace` for every lovelace value.

- [ ] **Step 3: Implement terminal view**

When `findAgreementUtxos` returns `[]` and `terminal` is set, show `"Cancelled"` or `"Swept"`, the transaction hash and the timestamp. When no terminal record exists, show `"No agreement UTxO found for this seed."`

- [ ] **Step 4: Implement transaction status**

Render every `SubmitUpdate` with the action name, phase, tx hash, copy button and explorer link. Show `RevoraSubmitError.code` on failure. Keep the last confirmed transaction visible until the next action.

- [ ] **Step 5: Verify build**

Run: `npm --prefix frontend run build`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/views/dashboard.ts frontend/src/main.ts frontend/src/styles.css
git commit -m "feat: show agreement state and transaction status"
```

---

### Task 11: Final UI polish and verification

**Files:**
- Modify: `frontend/index.html`
- Modify: `frontend/src/styles.css`
- Modify: `frontend/src/main.ts`
- Create: `frontend/Justfile`

**Interfaces:**
- Produces: a usable single-page UI and documented commands.

- [ ] **Step 1: Add the page shell**

Sections:

1. Wallet connection and network warning.
2. Create agreement.
3. Agreement list and lookup.
4. Selected agreement state.
5. Fund with disclosure.
6. Distribute.
7. Claim.
8. Cancel.
9. Sweep.
10. Transaction status.

Use labels for every input. Add `aria-live="polite"` to status regions. Keep the existing dark palette.

- [ ] **Step 2: Add `frontend/Justfile`**

```just
set windows-shell := ["pwsh", "-NoProfile", "-Command"]

dev:
    npm run dev

build:
    npm run build

test:
    npm run test

clean:
    Remove-Item -Recurse -Force node_modules, dist -ErrorAction SilentlyContinue
```

- [ ] **Step 3: Run all checks**

Run: `npm --prefix frontend test`
Expected: PASS.

Run: `npm --prefix frontend run build`
Expected: PASS.

Run: `npm --prefix frontend run dev`
Expected: Vite listens on `http://localhost:5180`.

- [ ] **Step 4: Manual smoke test**

With a Yaci devnet running and the root `.env` populated:

1. Connect a funded test wallet.
2. Create an agreement with two participants, `claimStart` two minutes ahead and a 30-day window.
3. Confirm the transaction is visible.
4. Fund 10 ADA, check the disclosure, confirm.
5. After `claimStart`, distribute one participant.
6. Connect the other participant wallet, claim.
7. Create a second agreement with a future start, cancel it.
8. Create an expired agreement, sweep it.
9. Reload and confirm saved agreements and terminal states remain visible.

- [ ] **Step 5: Commit**

```bash
git add frontend
git commit -m "feat: complete REVORA frontend MVP"
```

---

## Self-Review

**Spec coverage:** Every design section maps to a task: scaffold (1), validation (2), persistence (3), chain (4), wallet (5), actions (6), status (7), create/fund (8), transitions (9), dashboard (10), polish (11).

**Type consistency:** `RevoraSeedUtxo`, `AgreementState`, `RevoraProvider`, `BuiltTx` and `SubmitUpdate` names match the design and off-chain exports. `SavedAgreement.seed` uses `RevoraSeedUtxo`.

**Review Focus coverage:** Address failures are tested in Task 2. Claim-window gating and authorization are tested in Task 6. Confirmation failure is handled in Task 7. Missing provider config is tested in Task 4. Wallet authorization is tested in Task 6.

**Open decisions left to the builder:** exact DOM markup, CSS, copy for provider setup, and whether to move Yaci network resolution into a shared browser-safe module. None change the interface or required behavior.

## Execution Handoff

After the plan is approved, use the selected execution method. Recommended: native execution, because the tasks share one small UI surface and depend on each other's interfaces.
