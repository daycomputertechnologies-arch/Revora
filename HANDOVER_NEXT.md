# REVORA handover — 2026-12-12

This document records the current state. It is not a claim that the MVP is finished. On-chain logic and off-chain lifecycle plus submission helpers exist, with core devnet flows verified; the frontend, sweep and negative-flow verification are not complete.

## Verified status

Run from the repository root unless noted.

| Check | Command | Result |
|---|---|---|
| On-chain tests | `aiken check` in `on-chain/` | 31 passed, 0 failed, 0 warnings |
| On-chain build | `aiken build` in `on-chain/` | 0 errors, writes `on-chain/plutus.json` |
| Blueprint sync | copied to `blueprint/plutus.json` | present, bundled by off-chain |
| Off-chain typecheck | `npm --prefix off-chain run typecheck` | passed |
| Off-chain unit tests | `npx vitest run src/revora.test.ts` in `off-chain/` | 23 passed |
| REVORA devnet test | `npx vitest run src/revora.integration.test.ts` in `off-chain/` | 1 passed against live Yaci at `localhost:8080` |

The REVORA devnet test now covers create, fund, partial distribute, single-participant claim and cancel. It is not skipped while `INDEXER_URL` points at a live devnet.

Do not run `npm test` expecting a quick pass. With `INDEXER_URL` set it also runs the legacy gift-card/Settings integration test (`src/contract.integration.test.ts`), which waits out a 180 s proposal TTL for both pause and unpause and takes roughly 6–7 minutes. It was not run to completion under the short shell timeouts used here. `just test` has the same devnet dependency. Yaci native CLI is unsupported on Windows here and the WSL distros are broken.

Live devnet verification is now partial: sweep, duplicate-claim rejection, competing transactions, insufficient funds and rounding remain unverified end to end.

## What changed in this session

### On-chain (`on-chain/validators/revora_validator.ak`)

- Fixed all 10 test calls from `agreement(params).spend(...)` to `agreement.spend(params..., ...)`.
- Replaced `assets.lovelace(...)` with `assets.from_lovelace(...)`.
- Replaced manual `Transaction.ValidityRange` construction with `interval.*` helpers.
- Fixed test-only accounting values and added missing NFT burns to cancel/sweep tests.
- **Reparameterized the validators:**
  - spend: `agreement(seed: OutputReference, agreement_name: AssetName)`
  - mint: `agreement_mint(seed: OutputReference, agreement_name: AssetName, spend_script_hash: ScriptHash)`
  - The spend script hash is derived first, then passed into mint. Mint now requires the NFT output to be at `address.from_script(spend_script_hash)`.
- Mint now validates the output datum terms:
  - datum policy equals the actual mint policy id
  - datum asset name equals the parameter
  - phase is `Active`
  - allocations total 10,000 bps, are positive, count is 1–20
  - participant address pairs are unique
  - all `paid` values are `0` at creation
  - claim window is at least `minimum_claim_window` (`2_592_000_000` ms)
  - output has only ADA + exactly one NFT
  - output lovelace equals `reserve + outstanding + residual` and is at least `2_000_000`
- Added participant-term immutability:
  - `same_participant_terms` compares payment key hash, stake key hash and allocation, ignoring `paid`.
  - `immutable_terms` now includes it, so allocations cannot change during Fund/Distribute/Claim.
  - `Fund` additionally requires `next_datum.participants == input_datum.participants`, so `paid` cannot change while funding.
- Spend now verifies the input NFT unit against the datum policy/name rather than against validator parameters. The canonical policy id is bound into the datum at mint time and preserved by immutable terms. The spend validator cannot recompute the mint hash, which is why the spend address is now keyed by `(seed, name)` instead of `(policy, name)`.

### Off-chain (`off-chain/src/revora.ts`)

- Added exported pure redeemer builders: `fundRedeemerData`, `distributeRedeemerData`, `claimRedeemerData`, `cancelRedeemerData`, `sweepRedeemerData`.
- Fixed `Distribute` encoding: `mConStr1([indices])` (one list field), previously `mConStr1(indices)`.
- Updated script derivation order in `getScripts`:
  1. derive spend script from `(seed, name)`
  2. derive spend script hash
  3. derive mint script from `(seed, name, spend_script_hash)`
  4. derive policy id from mint script
- Added `MIN_STATE_LOVELACE = 2_000_000n`.
- `validateAgreementInput` now rejects a reserve below `MIN_STATE_LOVELACE`. This matches the current create flow, which sends only the reserve at creation. See “Known gaps” below.

### Spec and architecture

- Updated `spec/revora.md` and `docs/ARCHITECTURE.md` for the new mint/spend parameters and the address binding rule.

### Tests added

- Mint rejects invalid allocations, wrong datum policy and a short claim window.
- Participant allocation changes are detected.
- `paid` changes are ignored by `same_participant_terms`.
- `Fund` rejects a changed `paid`.
- Off-chain redeemer-encoding tests cover Distribute, Claim, Cancel and Sweep.
- Added a live Yaci devnet test for create, fund, partial distribute, single-participant claim and cancel, including decoded state and lovelace assertions after each transition.

## Exact current ABI

```aiken
validator agreement(
  _seed: OutputReference,
  agreement_name: AssetName,
)

validator agreement_mint(
  seed: OutputReference,
  agreement_name: AssetName,
  spend_script_hash: ScriptHash,
)
```

Datum field order is unchanged:

```aiken
AgreementDatum {
  agreement_nft_policy: PolicyId,
  agreement_nft_name: AssetName,
  creator_payment_key_hash: VerificationKeyHash,
  creator_stake_key_hash: VerificationKeyHash,
  participants: List<Participant>,
  phase: AgreementPhase,       // 0 = Active, 1 = Completed
  claim_start: Int,
  claim_expiry: Int,
  deposited: Int,
  reserve: Int,
  metadata_hash: Option<ByteArray>,
}

Participant {
  payment_key_hash: VerificationKeyHash,
  stake_key_hash: VerificationKeyHash,
  allocation_bps: Int,
  paid: Int,
}
```

Redeemer encoding:

- `Fund` = ConStr 0
- `Distribute { participant_indices }` = ConStr 1 `[List<Int>]`
- `Claim { participant_index }` = ConStr 2 `[Int]`
- `Cancel` = ConStr 3
- `Sweep` = ConStr 4
- mint `MintAgreement` = ConStr 0
- mint `BurnAgreement` = ConStr 1

## What is not done

### Off-chain lifecycle and submission

`RevoraContract` now implements create, find, fund, distribute, claim, cancel and sweep, plus `submitAgreementTx` for sign/submit/wait-for-inclusion with normalized `RevoraSubmitError` codes. Still needed:

- Live-provider/devnet verification of sweep and of negative flows (duplicate claims, competing transitions, insufficient funds, rounding).
- Confirm transaction balancing, minimum ADA and fee behavior with real protocol parameters.
- Conflict handling for concurrent transitions on the shared state UTxO.
- Frontend wiring of the implemented methods.

Remaining protocol rules the flows rely on:

- **Fund.** Creator-only, before `claim_start`; participants unchanged; state value = accounting identity.
- **Distribute / Claim.** Window `claim_start <= lower bound` and `upper bound < claim_expiry`; pay exact `outstanding`; each participant output at least `MIN_PARTICIPANT_LOVELACE`; reject duplicate indices; `Completed` when all paid.
- **Cancel.** Creator-only, entirely before `claim_start`; burn NFT; pay full input lovelace to creator.
- **Sweep.** Permissionless, entirely after `claim_expiry`; burn NFT; pay state value to creator.
- Validity bounds are POSIX milliseconds in V3. Never log signing material or seed phrases.

### Frontend

`frontend/index.html` and `frontend/app.js` are static. They:

- connect a CIP-30 wallet and show the network id
- edit participant rows
- validate allocations client-side

They do not import `revora.ts`, build transactions, sign, submit or track confirmation. The page is plain ES modules and cannot import TypeScript/npm packages without a bundler. Recommended: add Vite (or an equivalent browser bundler) and import the browser-safe exports from `off-chain/src/index.ts` / `revora.ts` (no `fs`). Then wire create, fund, distribute, claim, cancel and sweep. Distinguish construction, signature, submission and confirmation; never report a payment before confirmation.

### Known protocol gaps and follow-ups

- **Reserve minimum.** On-chain mint requires the created state output to be at least `2_000_000` lovelace and to equal the datum accounting. The off-chain create flow sends only `reserve`, so it rejects `reserve < 2_000_000`. This conflicts with the spec wording that the reserve is optional. Either support an initial `deposited` at creation, or keep the minimum-reserve MVP constraint and document it explicitly.
- **30-day window.** `minimum_claim_window = 2_592_000_000` is now enforced on-chain, though the spec still calls the number provisional. Confirm it or update both.
- **Canonical NFT policy in spend.** Spend cannot recompute the mint policy hash. It verifies the input NFT unit against the datum and relies on mint to bind the canonical policy at creation, plus immutable terms afterwards. A non-canonical NFT could be locked at the same spend address, but it is not a canonical agreement. Off-chain code and docs must verify the canonical `unit`.
- **Stray ADA.** ADA sent to the spend address without the state NFT is not protocol state and has no recovery path, per spec.
- **Fees and minimum ADA.** Participant outputs require at least `2_000_000` lovelace. Large payment lists may need fee/size planning. The validator checks amounts, not transaction size.
- **Cancellation vs. stray funds.** Cancel pays exactly the input lovelace to the creator. Any UTxO at the address without the NFT is not consumed by the cancel transaction.
- **Concurrency.** The shared state UTxO serializes transitions; expect contention and rebuild/retry handling in off-chain code.
- **Devnet.** Create, fund, partial distribute, single-participant claim and cancel pass against live Yaci. Sweep and negative/conflict flows are not run. The legacy gift-card integration test still blocks a plain full-suite run with `INDEXER_URL` set.

## Repository state

Git has uncommitted and untracked work. Do not reset, clean, discard, force-push or commit without explicit permission.

Relevant files:

- `on-chain/validators/revora_validator.ak` — validator, helpers and 31 tests
- `on-chain/lib/agreement_types.ak` — datum/redeemer ABI
- `on-chain/plutus.json` and `blueprint/plutus.json` — regenerated blueprint
- `off-chain/src/revora.ts` — off-chain lifecycle, datum/redeemer and submission bindings
- `off-chain/src/revora.test.ts` — accounting and redeemer-encoding tests
- `off-chain/src/revora.integration.test.ts` — live Yaci lifecycle test
- `off-chain/src/contract.ts` — MeshJS patterns to reuse
- `off-chain/src/blueprint.generated.ts` — bundled blueprint; regenerated by `npm run bundle-blueprint`
- `frontend/index.html`, `frontend/app.js` — static UI
- `spec/revora.md`, `docs/ARCHITECTURE.md` — updated protocol text
- `HANDOVER.md` — earlier handover; kept unchanged
- `docs/DEVELOPMENT_ROADMAP.md` — checklist still largely unchecked

## Safe resume commands

```powershell
# On-chain
aiken check
aiken build
Copy-Item -LiteralPath "on-chain\plutus.json" -Destination "blueprint\plutus.json" -Force

# Off-chain
npm --prefix off-chain run typecheck
npx --prefix off-chain vitest run src/revora.test.ts
npx --prefix off-chain vitest run src/revora.integration.test.ts
```

Do not run `npm test` expecting a full pass until the legacy gift-card integration test is fixed or excluded; the REVORA unit and devnet tests pass separately.
