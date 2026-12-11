# Cline Handover — REVORA MVP

Updated: 2026-12-11 22:52 +02:00

## What the user asked

The user wants to continue implementation with Cline and explicitly said: “Do the work.” Scope selected: full MVP, including a frontend, using reasonable defaults for unresolved choices. The user then chose:

- Sweep submission: permissionless.
- Sweep NFT behavior: burn the agreement NFT.

Do not treat this as approval of every other policy decision whose only evidence is a documentation claim. Use `spec/revora.md` as the working protocol source, but flag contradictions and ask before making any additional consequential protocol decisions.

## Cline’s first task

1. Read `AGENTS.md`, `spec/revora.md`, `docs/ARCHITECTURE.md`, this handover, and inspect `git status`.
2. Do a focused security/correctness review of the current unfinished REVORA changes before extending them.
3. Keep all existing user changes; do not reset, clean, commit, or push.
4. Fix and test the on-chain create/fund/distribute/claim/cancel/sweep flows before integrating off-chain code.
5. Proceed in small, verifiable steps. Never present compilation or frontend scaffolding as an MVP.

## Current implementation state — incomplete and not safe to deploy

### On-chain

- `on-chain/lib/agreement_types.ak` contains draft agreement datum/redeemer types.
- `on-chain/validators/revora_validator.ak` contains an initial validator and mint policy implementation.
- It currently compiles under Aiken 1.1.24 with stdlib v4.0.0 and `contracts-library-aiken v0.1.0`.
- REVORA Aiken tests are limited to allocation checks, duplicate address pair check, rounding residual and one-shot NFT mint amount/seed checks.
- These tests do **not** exercise the spend validator branches. No tested REVORA claim, distribution, funding, cancellation or sweep behavior exists.
- Treat the current validator as a prototype. Review and fix its transaction invariants before use.

Important review targets:

- Agreement mint policy does not validate the created agreement output/datum or prove it is locked at the expected parameterized validator address. Invalid or unusable state can be minted.
- Participant output checks use `any` matching output, not exactly one output per participant; duplicate matching outputs are not rejected.
- Inspect the datum/payment update logic, transition phase logic, exact input/output value conservation, output address constraints, and all transaction mint assets.
- Ensure authorization and interval checks use finite, correctly bounded validity ranges.
- Ensure `Completed` phase, paid totals, exact NFT count, and terminal behavior cannot be forged.
- Create/Fund/Distribute/Claim/Cancel/Sweep need branch-specific positive and negative spend tests.
- The fixed 2 ADA participant minimum is a prototype constant, not a network-parameter-derived minimum ADA calculation.
- Cancellation and sweep currently only look for a creator output with matching lovelace; exact single-output and terminal-value constraints require review.

### Off-chain

- `off-chain/src/revora.ts` is an initial Mesh binding. It currently implements input validation, datum builders, script derivation/redeemer helpers and agreement creation only.
- Funding, distribution, claim, cancellation, sweep, agreement querying, confirmation tracking, and full off-chain/on-chain datum compatibility are not implemented.
- `off-chain/src/revora.test.ts` has four basic allocation and integer-rounding tests; it does not test transactions or datum round-trips.
- The initial TS typecheck failed, was corrected for Mesh SDK 2.0.1 APIs, and then `npm run typecheck` passed.
- **Known likely redeemer encoding defect to verify/fix:** `distributeRedeemer` uses `mConStr1(indices)` but the Aiken constructor has one field, a `List<Int>`; likely should encode the list as the single constructor field.
- Confirm every Mesh Plutus `Data` shape against Aiken’s actual generated blueprint/types. Do not rely on guessed representations.

### Frontend

- `frontend/index.html` and `frontend/app.js` are only a static mock/prototype.
- It has CIP-30 wallet detection/enable and client-side allocation checks.
- It does not call `RevoraContract`, create transactions, submit transactions, query agreements, or wait for confirmation.
- Lifecycle labels are aspirational/misleading until wired to actual supported actions. Update them or implement the flows.
- There is no frontend build/dev setup, TypeScript typing for CIP-30, responsive/accessible testing, or actual end-to-end integration yet.

## Verification actually performed

- `Set-Location on-chain; aiken check`: **passed 14 checks** — 7 REVORA tests and 7 giftcard tests; 0 errors, 0 warnings. Giftcard tests are not REVORA evidence.
- `aiken build` in `on-chain`: **passed**, generated `on-chain/plutus.json`; copied to `blueprint/plutus.json`.
- `npm run typecheck` in `off-chain`: **passed after corrections**.
- `npm test` in `off-chain`: **13 passed, 1 skipped**, including four REVORA utility tests. Integration test skipped because devnet prerequisites were absent.
- `just -f on-chain/Justfile build`: **failed on this Windows environment** because `just` could not find `sh`. Direct Aiken commands were used instead.
- `npm install` restored dependencies and generated `off-chain/package-lock.json`; npm reported **13 vulnerabilities (8 moderate, 3 high, 2 critical)**. Investigate with `npm audit` before choosing remediation; do not apply force upgrades without scope review.
- A final parallel validation attempt was interrupted. Re-run checks from Cline after any changes.
- No on-chain/devnet transaction has been built, signed, submitted, or confirmed. No Yaci integration has passed.
- No browser visual verification of the static UI has been done.

## Worktree state and provenance

The worktree was already dirty before the current implementation conversation. Do not discard any changes. Files known as pre-existing changes/untracked at the start include `.gitignore`, `AGENTS.md`, `README.md`, `spec/README.md`, `OPENCODE.md`, `docs/`, and `spec/revora.md`; inspect the current Git status rather than assuming ownership.

Current-session changes/additions include at least:

- `HANDOVER.md` (this Cline handover)
- `README.md`, `spec/README.md`
- `docs/ARCHITECTURE.md`, `docs/DEVELOPMENT_ROADMAP.md`
- `spec/revora.md`
- `on-chain/lib/agreement_types.ak`
- `on-chain/validators/revora_validator.ak`
- `on-chain/aiken.lock`
- `on-chain/plutus.json`
- `blueprint/plutus.json`
- `off-chain/src/index.ts`
- `off-chain/src/revora.ts`
- `off-chain/src/revora.test.ts`
- `off-chain/package-lock.json`
- `frontend/index.html`
- `frontend/app.js`

The existing Git diff stat did not show all untracked files. Use `git status --short` and inspect specific files/diffs before acting.

## Environment notes

- Windows PowerShell, repo at `D:\Revora\revora`.
- Aiken: `1.1.24+bacbeb3`.
- `just` exists but its recipes currently fail because `sh` is unavailable.
- Off-chain dependencies were restored with npm. `node_modules` is ignored/not tracked.
- Do not reset/unregister WSL, delete Docker data, or move development storage.
- Do not use real funds or collect/store wallet seed phrases.

## Definition of done for the MVP

The work is not complete until:

1. Aiken validator and mint policy enforce the full agreed protocol, including the exact NFT, assets, authorization, value accounting and boundaries.
2. Focused Aiken tests prove every transition and important rejection case (including duplicate outputs/claims, unauthorized use, invalid transitions, unexpected assets, rounding, reserve, min ADA, cancellation and permissionless sweep/NFT burn).
3. Mesh builds each supported transaction from the generated CIP-57 blueprint, uses integer lovelace, signs only with explicit wallet approval, submits, and separately waits for confirmation.
4. A usable wallet-connected frontend drives the supported flows and clearly reports network, submission and confirmation state.
5. Off-chain unit tests pass; integration is run on a working devnet or testnet and reported honestly.
6. Docs accurately distinguish implemented, tested, skipped and outstanding behavior.
7. `just`/Windows build ergonomics are either fixed within project conventions or exact direct commands are documented without claiming the aggregate commands work.
