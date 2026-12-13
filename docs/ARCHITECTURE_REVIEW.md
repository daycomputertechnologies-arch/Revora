# REVORA Architecture Review

**Date:** 2026-12-13
**Scope:** Independent architecture and security review of the current REVORA scaffold and the Cline implementation. No validator, off-chain, or frontend code was changed.
**Status of this document:** Review only. It does not approve code changes and does not replace `spec/revora.md`.

## Inputs reviewed

- `OPENCODE.md`, `AGENTS.md`
- `spec/revora.md`, `docs/ARCHITECTURE.md`, `docs/DEVELOPMENT_ROADMAP.md`
- `HANDOVER.md` and `HANDOVER_NEXT.md`
- `on-chain/validators/revora_validator.ak`, `on-chain/lib/agreement_types.ak`
- `off-chain/src/revora.ts`, `off-chain/src/revora.test.ts`, `off-chain/src/revora.integration.test.ts`
- `frontend/index.html`, `frontend/src/main.ts`, `frontend/src/*.ts`
- `cardano-dev-skills/skills/review-contract/SKILL.md` and its vulnerability checklist

## 1. Verdict

The approved model is appropriate for this MVP:

- One shared agreement state UTxO.
- A unique agreement NFT authenticates the state.
- Creator-only batch distribution.
- Permissionless participant fallback claims.

This model keeps the accounting in one place, minimizes minimum-ADA lockup, and is small enough to audit. It is a better MVP fit than independent participant entitlement UTxOs or creator-only batched distribution.

The current implementation is **not yet safe to extend or demonstrate as a secured protocol**. Two critical defects allow value to be redirected between participants or between agreements:

1. The paid-value update trusts attacker-supplied values for unselected participants.
2. The validators do not prevent several REVORA agreements from being spent in one transaction, which enables double satisfaction across agreements.

The 31 passing Aiken checks are real, but they do not test these paths. They are not security evidence for the protocol.

## 2. Checks run for this review

| Check | Command | Result |
|---|---|---|
| On-chain tests | `aiken check` in `on-chain/` | Passed: 31 checks, 0 errors, 0 warnings. 24 are REVORA tests; 7 are the inherited gift-card tests. |
| Off-chain typecheck without prebuild | `npx tsc --noEmit` in `off-chain/` | Passed. |
| Off-chain typecheck with bundle prebuild | `npm run typecheck` in `off-chain/` | Failed in the environment: Node reported `Fatal process out of memory: Re-embedded builtins`. Not a TypeScript error. |
| Off-chain unit tests | `npx vitest run src/revora.test.ts` in `off-chain/` | Not run. The runner failed at startup: `fatal error: out of memory allocating heap arena map` and `failed to load config`. |
| Devnet integration | `src/revora.integration.test.ts` | Not run in this review. The handover records an earlier pass; treat that as historical, not current evidence. |

Environment note: the machine had about 1.6 GB free physical memory and several Vite/node processes running. That explains the OOM failures and is not evidence of a code defect.

## 3. Approach comparison

| Criterion | Shared state UTxO (chosen) | Independent participant entitlement UTxOs | Batched distribution only |
|---|---|---|---|
| Security | One authenticated state; strong if every datum transition is exact. Requires a per-transaction rule to stop cross-agreement double satisfaction. | Per-participant UTxOs reduce shared-state risk, but add fake-entitlement, duplicate-entitlement and expiry-consolidation attack surface. | Simpler participant checks, but the creator controls liveness. A creator can wait out the window and keep unclaimed funds under Option A. Not acceptable alone. |
| Concurrency | Serialized on one UTxO. Losing transactions must be rebuilt. Batch distribution reduces state consumption. | Claims can run in parallel. Faster for many participants. | Creator serializes; participants cannot self-serve. |
| Transaction complexity | One state spend plus one output per selected participant. Moderate validator complexity. | Create N entitlement UTxOs, then N claims; sweep or expiry consolidation must collect many UTxOs. Highest complexity. | One transaction with many outputs; simple state transition. |
| Fees and minimum ADA | One state UTxO minimum plus a minimum for each participant output. Good for small participant counts. | N locked minimum-ADA UTxOs. Expensive for small allocations and small revenue. | Amortizes state cost, but still pays per-participant output minimum. |
| Scalability | Bounded by transaction size (provisional 20 participants) and one-transition-at-a-time throughput. Adequate for the MVP. | Participant-parallel claims, but UTxO growth and consolidation cost. | Bounded by transaction size and creator throughput. |
| Implementation effort | Low to medium. One mint policy, one spend validator, one off-chain builder family. | High. More validators, more datum types, more lifecycle rules, more tests. | Low, but incomplete liveness model. |
| MVP fit | Best fit when combined with permissionless fallback claims. | Over-engineered for this MVP. | Rejected as a standalone model. |

Recommendation: keep the shared-state model, keep creator batch distribution, keep permissionless fallback claims, and add one mandatory transaction-level rule: **a transaction may spend at most one REVORA agreement state UTxO**.

## 4. Requirement-by-requirement review

| OpenCode requirement | Current design | Review result |
|---|---|---|
| 1. Agreement identification and uniqueness | Parameterized one-shot mint policy using a seed `OutputReference`, fixed asset name `REVORA_AGREEMENT`, and the spend script hash. NFT unit is `policy_id + asset_name`. | Sound. The spend validator cannot recompute the mint policy; consumers must verify the canonical unit. See finding M1. |
| 2. Datum and state representation | `AgreementDatum` holds policy/name, creator keys, participants, phase, claim times, `deposited`, `reserve`, metadata hash. Each participant holds payment key hash, stake key hash, basis points and `paid`. | Structurally sound. Missing `paid` bounds and metadata bounds. See C1, M4. |
| 3. Funding transactions | Creator-only, strictly before `claim_start`, consumes and recreates the NFT state, increases `deposited`, enforces the accounting identity. | Correct for a state that already exists. Mint currently also allows initial `deposited > 0`, which is a second, time-ungated funding path. See H2. |
| 4. Participant allocation representation | Integer basis points, total exactly 10,000, each positive, count 1 to 20, unique base key-key pairs, immutable after creation. | Meets the approved rules. Key-hash length and address validity are not checked on-chain. See M4. |
| 5. Distribution and claim transactions | Creator batch over selected indices, participant claim by index, full outstanding amount only, exact state value, phase becomes `Completed` when all are paid. | Design is correct. Implementation allows unselected `paid` values to be altered. See C1. Cross-agreement double satisfaction is possible. See C2. |
| 6. Double-claim protection | Single-use state UTxO, monotonic `paid`, unique indices, successor state carries the NFT. | Correct only if `paid` cannot be altered. C1 breaks the monotonicity guarantee. |
| 7. Concurrent claims and UTxO contention | One shared state serializes transitions; losing transactions fail and must be rebuilt; batch reduces contention. | Correct, but the one-agreement-input rule is also needed to stop cross-agreement double satisfaction. |
| 8. Rounding and remaining funds | Integer floor division; `residual = deposited - sum(entitlements)`; residual stays in state and goes to the creator at sweep. | Correct and covered by the worked example. |
| 9. Cancellation and unclaimed funds | Cancel strictly before `claim_start`, creator authorized, returns the full input value, burns the NFT. Sweep strictly after `claim_expiry`, permissionless, burns the NFT, pays the datum state value to the creator. | Policy is implemented. Sweep does not bind the input lovelace to the datum state value, and two equal sweeps can share one creator output. See C2 and H1. |
| 10. Transaction construction and confirmation | MeshJS builders for create, fund, distribute, claim, cancel and sweep; normalized submit errors; waits for inclusion; blueprint consumed from the build. | Good foundation. Index bounds, precondition checks, minimum-ADA calculation and frontend wiring remain. See M6. |
| 11. Unit and integration testing | 24 REVORA unit tests plus 7 gift-card tests. Test file covers honest create, fund, partial distribute, single claim, cancel and basic rejection. | Insufficient for the security claims. No tests for C1, C2, negative `paid`, initial deposit, sweep value binding, cross-agreement transactions or most negative devnet flows. See section 7. |

## 5. Findings

### Critical C1: Unselected participant `paid` values are not constrained

**Location:** `on-chain/validators/revora_validator.ak:465` (`update_paid_participants`), called from `:357` (`Distribute`) and `:403` (`Claim`).

**Pattern:** Datum transition integrity; value preservation.

**Description:** `update_paid_participants` builds the expected successor list by iterating `next.participants`, not `old.participants`. For selected indices it writes the correct entitlement. For unselected indices it copies the value supplied by the transaction builder. The equality check `next_datum.participants == update_paid_participants(...)` is therefore true for every unselected `paid` value. The only remaining constraint is `new_outstanding == old_outstanding - payments`, which preserves the total but allows outstanding value to move between unselected participants. `paid` is an `Int` with no lower bound, so a builder can also set it negative and make one participant's outstanding exceed their entitlement.

**Impact:** A creator can include themselves as a participant, shift another participant's outstanding to themselves during a batch, and then claim it. A participant can do the same between two other participants and collude with the beneficiary. This directly violates "funds cannot be redirected" and "a claim pays exactly the full outstanding entitlement". It is a direct theft path, not a theoretical accounting drift.

**Recommendation:** Build the expected successor from `old.participants`:
- Selected index: `paid` must equal `floor(old.deposited * allocation_bps / 10_000)`.
- Unselected index: every field, including `paid`, must equal the old participant.
Then require `0 <= paid <= entitlement` for every participant in every branch. Add regression tests that attempt to change an unselected `paid`, set a negative `paid`, and exceed an entitlement.

### Critical C2: Cross-agreement double satisfaction

**Location:** all spend branches, `on-chain/validators/revora_validator.ak:269-463`; participant/creator output matching at `:181-205` and `:436-455`.

**Pattern:** Double satisfaction; output binding.

**Description:** Each agreement has its own parameterized spend script, so one transaction can spend several REVORA agreement state UTxOs. Each validator runs independently over the same transaction and locates a matching participant or creator output by predicate. Neither validator counts or rejects the other agreement input. One output can therefore satisfy two validators.

- **Sweep:** two expired agreements with the same `state_value` can be swept in one transaction. One output to the creator satisfies both validators. The second amount returns to the permissionless submitter as change. The creator is paid once; the submitter keeps the other agreement's remaining value.
- **Distribute/Claim:** one participant output can satisfy a batch on agreement A and a signed claim on agreement B. The payer recovers the second amount as change. A creator can use a batch on agreement A and a participant's signed claim on agreement B to redirect A's payment to themselves.
- **Cancel:** two cancellations with the same input value can share one creator output. The extra value returns to the creator, so this is not a theft path, but it confirms the missing binding.

**Impact:** Direct loss of funds in the sweep case and in the distribute/claim case. The sweep case is especially dangerous because sweep is permissionless and the attacker can be any observer.

**Recommendation:** Enforce at most one REVORA agreement state input per transaction. The simplest rule is to count inputs carrying the REVORA agreement asset name and require exactly one. Alternatively, tag each successor and payment output with the spending input's `OutputReference`; this is more invasive because participant outputs are plain key addresses. Add tests that spend two agreements in one transaction for sweep, batch, claim and cancel.

### High H1: Sweep does not bind input lovelace to the datum state value

**Location:** `on-chain/validators/revora_validator.ak:436-455`.

**Pattern:** Value preservation.

**Description:** `Sweep` computes `state_value` from the datum and requires a creator output of exactly that amount. It never checks that the input actually holds `state_value`. The current transitions preserve the identity, so no surplus exists today. But if any future transition bug creates surplus, the permissionless sweep submits it to the creator output and leaves the difference for the submitter.

**Recommendation:** Require `assets.lovelace_of(input_value) == state_value` and exactly one creator output with no datum. This turns a latent leak into an explicit failure.

### Medium H2: Mint allows an initial deposit and negative `deposited`

**Location:** `on-chain/validators/revora_validator.ak:225-267`, `:507-531`.

**Pattern:** Lifecycle bypass; integer bounds.

**Description:** `validate_minted_agreement_output` requires the output lovelace to equal `reserve + outstanding + residual`. With `paid = 0`, that is `reserve + deposited`. It does not require `deposited == 0`. A creator can therefore create an agreement that already contains deposited revenue, possibly at or after `claim_start`, bypassing the "funding strictly before `claim_start`" rule and the disclosure requirement. Mint also does not require `deposited >= 0`, so a negative value can create an unspendable state (the spend validator rejects a negative input `deposited`).

**Impact:** Protocol rule bypass and an unusable-state griefing path. No third-party funds are at risk in the current design, but the lifecycle invariant is not enforced.

**Recommendation:** Choose one rule and enforce it:
- Recommended for MVP: require `datum.deposited == 0` at mint.
- Alternative: formally allow creation-with-deposit, require `deposited >= 0`, and require the creation transaction's validity interval to be entirely before `claim_start`.

### Medium M1: Spend authenticates the NFT against the datum, not a canonical policy

**Location:** `on-chain/validators/revora_validator.ak:284-294`.

**Pattern:** UTxO authentication.

**Description:** The spend validator cannot recompute the mint policy hash. It checks that the input carries exactly one NFT matching `datum.agreement_nft_policy` and `datum.agreement_nft_name`, and the mint validator binds the datum policy to the actual policy at creation. A non-canonical NFT under an attacker-controlled policy can still be locked at the same script address with a matching datum, and the spend validator will treat it as an agreement.

**Impact:** Fake agreements can exist at the real script address. They cannot drain canonical agreements, but they can confuse indexers, frontends and auditors. Off-chain `assertCanonicalNft` already checks the seed-derived policy and name; every consumer must do the same.

**Recommendation:** Keep the documented limitation for the MVP, and make canonical-unit verification a required rule for every consumer. Do not add a registry or shared policy unless global agreement discovery becomes a product requirement.

### Medium M2: `paid` bounds are missing in state validation

**Location:** `on-chain/validators/revora_validator.ak:79-96`, `:285-294`, `:465-505`.

**Pattern:** Integer bounds; accounting integrity.

**Description:** `paid` is never checked to be non-negative or at most the entitlement, except indirectly in selected payment paths. C1 shows how a negative `paid` becomes exploitable. Even after C1 is fixed, the validator should state the invariant explicitly.

**Recommendation:** Add `0 <= participant.paid <= floor(deposited * allocation_bps / 10_000)` to the input validation and to the successor validation. Test negative and over-entitlement values.

### Medium M3: Minimum ADA handling is incomplete

**Location:** `on-chain/validators/revora_validator.ak:18`, `:201`, `:255`; `off-chain/src/revora.ts:42-43`, `:184-188`.

**Pattern:** Minimum ADA; output validity.

**Description:** The state and participant minimum is a hardcoded `2_000_000` lovelace. Actual minimum ADA depends on protocol parameters and output size. The ledger rejects below-minimum outputs, so this is not an over-distribution risk, but the constant can be too low and the app can build transactions the ledger will reject. The off-chain create path also rejects `reserve < 2_000_000`, which conflicts with the specification's statement that the reserve is optional and no mandatory reserve applies.

**Impact:** Failed transactions and a specification contradiction. A zero-reserve agreement cannot be created today even though the specification describes the reserve as optional.

**Recommendation:** Decide the creation rule:
- Require a minimum state value at creation and document it as the minimum reserve, updating the specification; or
- Allow an initial deposit that covers the minimum state value while keeping `reserve = 0`.

Off-chain should compute minimum ADA from protocol parameters; on-chain can keep a conservative floor or parameterize it. Add a test for a participant entitlement below minimum: claim must fail and sweep must pay the creator.

### Medium M4: Metadata and key-hash bounds are not enforced

**Location:** `on-chain/validators/revora_validator.ak:225-267`; `off-chain/src/revora.ts:140-189`.

**Pattern:** Datum validation; input validation.

**Description:** The specification calls the metadata hash bounded, but the mint validator does not limit its length. Key hashes are represented by Aiken aliases and are not length-checked. Off-chain validation also does not check that each key hash is 28 bytes of hex.

**Impact:** Large metadata can increase transaction size or fail at the ledger. Malformed key hashes can create unusable participant addresses or unspendable terms.

**Recommendation:** Define a maximum metadata hash length and enforce it on-chain and off-chain. Validate that every payment and stake key hash is 28 bytes (56 hex characters) before building a datum.

### Medium M5: Validity intervals are not fully finite

**Location:** `on-chain/validators/revora_validator.ak:302`, `:429`, `:451`.

**Pattern:** Time bounds.

**Description:** Funding and cancellation use `interval.is_entirely_before`, which accepts an unbounded lower bound. Sweep uses `interval.is_entirely_after`, which accepts an unbounded upper bound. The specification says all time-bounded transitions must use finite intervals. The current behavior is safe for funding and cancellation because the dangerous side is the upper bound, and for sweep because the dangerous side is the lower bound, but the specification and code disagree.

**Recommendation:** Either require both bounds finite in the validator, or update the specification to state the safety rule precisely: the bound that controls the transition must be finite and correctly strict.

### Medium M6: Off-chain guards are incomplete

**Location:** `off-chain/src/revora.ts:749-782` (`claimAgreement`), `:664-712` (`fundAgreement`), `:836-872` (`sweepAgreement`), `:949-984` (`createAgreementWithSeed`).

**Pattern:** Input validation; transaction construction.

**Description:**
- `claimAgreement` and `preparePayments` can dereference `state.participants[index]` before checking that `index` is in range.
- `fundAgreement` does not pre-check that the current time is before `claim_start`; it relies on a future `until` bound.
- `sweepAgreement` does not pre-check that the current time is after `claim_expiry`; it builds a transaction valid from a future time.
- `createAgreementWithSeed` uses `utxos[0]` without checking its value or suitability as a seed.

**Impact:** Poor error messages and avoidable failed transactions. Not a fund-loss path.

**Recommendation:** Add explicit precondition checks and domain errors. Validate indices before array access. Check the seed UTxO and available lovelace before building.

### Low L1: Documentation and test claims need correction

**Location:** `docs/ARCHITECTURE.md:67`, `:257`, `:333`; `spec/revora.md:346`, `:352`; `HANDOVER_NEXT.md:11-22`.

**Description:**
- `docs/ARCHITECTURE.md:67` still says the spend validator is parameterized by the agreement NFT policy; the implementation uses `(seed, asset_name)`.
- `docs/ARCHITECTURE.md:257` still describes creator authorization for sweep as proposed; the specification and implementation make it permissionless.
- `docs/ARCHITECTURE.md:333` says no unresolved policy decisions remain. This review identifies at least two: the one-agreement-input rule and the initial-deposit rule.
- `spec/revora.md` repeats invariant number 23 twice.
- The handover's 31-pass claim is accurate for `aiken check`, but it does not establish coverage of the critical paths.

**Recommendation:** Update the specification and architecture record after approving the decisions in section 6. Do not silently change the documents.

## 6. Decisions requiring approval

No validator code should change until these decisions are recorded.

1. **One agreement input per transaction.** Approve adding a rule that a transaction may spend at most one REVORA agreement state UTxO, to close cross-agreement double satisfaction. Recommended: yes.
2. **Paid-update rule.** Approve that unselected participants remain byte-for-byte unchanged, selected participants move to their full entitlement, and `0 <= paid <= entitlement` is enforced everywhere. This is a correctness fix, not a policy change.
3. **Initial deposit.** Choose one:
   - Recommended: mint requires `deposited == 0`; all funding occurs through the Fund transition before `claim_start`.
   - Alternative: allow creation-with-deposit; require `deposited >= 0` and a creation validity interval entirely before `claim_start`, and update the specification.
4. **Minimum state value and reserve.** Resolve the contradiction between "reserve is optional" and the minimum state output. Choose either a documented minimum reserve or an initial deposit that covers the minimum state value.
5. **Sweep value binding.** Approve that sweep requires the input lovelace to equal the datum state value and exactly one creator output. This is hardening and should be included with the critical fixes.
6. **Canonical NFT handling.** For the MVP, keep the documented limitation and require every consumer to verify the seed-derived unit. Confirm that no registry or shared policy is in scope.
7. **Metadata and key bounds.** Choose the maximum metadata hash length and require 28-byte key hashes in off-chain validation.
8. **Finite validity intervals.** Choose whether to enforce both bounds finite on-chain or to relax the specification to the controlling-bound rule.
9. **Provisional values.** Confirm the 30-day minimum claim window and 20-participant maximum after transaction-size and execution-budget measurement.

## 7. Test plan after approval

Add these before claiming the validator is secure:

- Unselected `paid` tampering in batch and claim.
- Negative `paid` and `paid > entitlement`.
- Two REVORA agreements in one transaction for sweep, batch, claim and cancel.
- Sweep with input lovelace above and below the datum state value.
- Initial deposit at mint, before and after `claim_start`.
- Negative `deposited`.
- Fake NFT under a non-canonical policy at the canonical script address.
- Metadata hash over the chosen maximum.
- Minimum-ADA boundary for participant outputs and the state output.
- Validity boundaries: funding, cancellation, claim and sweep at each boundary millisecond.
- Duplicate participant indices, duplicate outputs, multiple state outputs, wrong NFT, wrong script address, wrong phase, premature `Completed`.
- Devnet: repeated claims, competing transactions, insufficient funds, rounding, sweep, cancellation, and confirmation/indexing delay.

Report each as passed, failed, skipped or not run. Do not convert the existing 31 checks into a broader security claim.

## 8. Environment and frontend note

The blank localhost page is not caused by the protocol architecture. The likely causes are:

- `frontend/src/main.ts` is a three-line placeholder that only writes `REVORA REVORA_AGREEMENT` into `#app`; it does not render the application.
- The Vite log shows the browser loading `frontend/dist/index.html`. When that built file is served through the dev server, its absolute `/assets/...` path resolves against the server root, so the bundle can 404 and the page stays blank.
- Multiple Vite processes are running, including a global npx Vite on port 5180 and a local frontend Vite. A stale process can serve the wrong root or stale content.
- The Mesh browser bundle externalizes Node built-ins (`crypto`, `stream`, `events`), so runtime errors are possible if the bundle is not browser-safe.

Recommended separate task: stop the duplicate Vite processes with approval, run `npm run dev` from `frontend/`, open `http://localhost:5180/`, inspect the browser console, and then replace the placeholder entry point with the real UI. Do this after the protocol decisions above, not as part of the validator review.

## 9. Recommended next step

Approve or amend decisions 1 to 9. After approval, implement the two critical fixes and the one-agreement-input rule first, add the regression tests, and re-run the on-chain and off-chain checks. Do not extend the frontend or claim devnet completeness until those fixes pass.
