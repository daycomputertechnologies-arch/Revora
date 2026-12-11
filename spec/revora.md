# REVORA Protocol Specification

**Status:** MVP protocol design. Core policy decisions and implementation choices are approved. Implementation is in progress and not yet verified.
**Project:** REVORA
**Tagline:** Every agreement. Every payment. Transparently on-chain.
**Architecture record:** [`docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md)

## 1. Purpose

REVORA is revenue distribution infrastructure on Cardano.

It enables a business, creator or project organizer to define a revenue-sharing agreement, specify participant allocations, fund the agreement and distribute funds according to rules enforced by a Cardano smart contract.

REVORA is intended to make agreed payment allocations transparent and independently verifiable.

It is not an investment marketplace, trading platform or promise of financial returns.

## 2. MVP objectives

The MVP should demonstrate this complete lifecycle:

1. A business connects a Cardano wallet.
2. The business creates a revenue-sharing agreement with a fixed participant list, allocations and claim window.
3. The business adds participant payment addresses.
4. The business assigns an allocation to each participant.
5. The application validates that allocations total exactly 100%.
6. The agreement discloses the claim window and the claim-expiry forfeiture rule before funding.
7. The agreement is funded strictly before `claim_start`.
8. Funds are distributed according to the agreed allocations, either by creator batch distribution or permissionless participant fallback claims. Each selected participant receives the full outstanding entitlement.
9. After `claim_expiry`, the approved Option A outcome makes unclaimed entitlements payable to the creator. The sweep mechanism handles that outcome. Sweep submission is permissionless and the sweep burns the agreement NFT.
10. Participants can verify confirmed transactions on-chain.

The application must distinguish between a transaction being constructed, submitted, confirmed and indexed. It must never report a payment as completed before confirmation.

## 3. Actors

- **Agreement creator:** Creates and funds an agreement.
- **Participant:** Receives an allocation under an agreement.
- **Auditor:** Independently inspects agreement terms and payment activity.
- **Wallet user:** Signs transactions using a supported Cardano wallet.

## 4. Agreement data

The following data model is approved at the protocol level. Exact Aiken types remain implementation work.

An agreement represents at least:

- Unique agreement identifier: the one-shot agreement NFT unit, defined as `policy_id + asset_name` in Section 8.1.
- Agreement NFT policy ID: the 28-byte script hash of the agreement's parameterized one-shot minting policy. The exact value is deployment-specific and remains TBD.
- Agreement NFT asset name: the exact constant `REVORA_AGREEMENT` (UTF-8, 16 bytes; hex `5245564f52415f41475245454d454e54`).
- Creator payment key hash and stake key hash. The creator address is reconstructed as a base key-key address.
- Payment asset: ADA only in the MVP.
- Participants: a bounded list. Each participant has a payment key hash, stake key hash, allocation in basis points and cumulative paid lovelace.
- Lifecycle phase: `Active` or `Completed`.
- `claim_start` and `claim_expiry` in POSIX milliseconds.
- `deposited` lovelace: total deposited revenue, excluding the optional agreement reserve.
- `reserve` lovelace: optional ADA funded by the creator separately from deposited revenue and not allocated to participants. A value of `0` means no reserve.
- Per-participant `paid` lovelace.
- Optional bounded metadata hash for off-chain terms.

The following values are derived:

- `entitlement_i = floor(deposited * bps_i / 10_000)`
- `outstanding_i = entitlement_i - paid_i`
- `outstanding = sum(outstanding_i)`
- `residual = deposited - sum(entitlement_i)`
- `distributed = sum(paid_i)`
- `state_lovelace = reserve + outstanding + residual`

`Funded` and `Partially distributed` are derived labels, not stored phases.

The agreement must disclose, before funding:

- the claim window;
- that participant claims and batch distributions cannot execute at or after `claim_expiry`;
- that unclaimed entitlements become payable to the creator after `claim_expiry`.

Agreement terms are immutable after creation. The MVP has no amendment mechanism.

Additional descriptive information may be stored off-chain, provided the enforcement data above is on-chain and verifiable.

## 5. Allocation rules

The following allocation rules are approved at the protocol level.

Allocations must use integer basis points.

- 100% = 10,000 basis points.
- Each allocation must be an integer.
- Floating-point arithmetic must not be used.
- The sum of all participant allocations must equal exactly 10,000 basis points.
- Invalid, zero, negative or excessive allocations must be rejected.
- A provisional maximum of 20 participants, pending transaction-size and execution-budget testing.
- Allocation terms are immutable after creation.
- The MVP has no amendment or reallocation mechanism.
- Participant address pairs must be unique.
- Participant addresses must be base key-key addresses, not enterprise, script, pointer or Byron addresses.

## 6. Payment asset

**Approved for MVP:** ADA only, using integer lovelace. The state UTxO may hold only lovelace and the agreement NFT; no other native assets.

Native-token distribution is excluded from the MVP. Any native-token support requires a new approved design and must not be added by extending the ADA accounting model ad hoc.

## 7. Agreement lifecycle

The following lifecycle is approved. Sweep submission is permissionless and sweep burns the agreement NFT.

### 7.1 Phases

- **Draft:** Off-chain preparation only. A draft agreement has no protocol UTxO.
- **Active:** Terms are frozen. Funding is allowed strictly before `claim_start`. Batch distributions and permissionless participant claims are allowed inside `[claim_start, claim_expiry)`. The agreement becomes `Completed` when all participant entitlements have been paid.
- **Completed:** All participant entitlements have been paid. The optional reserve and rounding residual remain in the agreement state.

### 7.2 Terminal actions

- **Cancel:** Allowed only strictly before `claim_start`. Creator authorization is required. The full remaining state value is returned to the creator and the agreement NFT is burned.
- **Close/Sweep:** Allowed only strictly after `claim_expiry`. Unclaimed entitlements, any optional reserve and rounding residual are paid to the fixed creator address. Sweep submission is permissionless and sweep burns the agreement NFT.

Terminal actions end the agreement. Cancellation burns the NFT and sweep also burns the NFT. No terminal action may reopen the agreement.

### 7.3 Claim window

- `claim_start` is inclusive.
- `claim_expiry` is exclusive.
- No participant claim or batch distribution may execute at or after `claim_expiry`.
- Minimum claim window: 30 days for the MVP. The final numeric value remains subject to confirmation before validator parameterization.
- The claim window and the claim-expiry forfeiture rule must be disclosed before funding.

#### 7.3.1 Validity interval containment (approved)

Let `[t_low, t_high]` be the transaction validity interval, using its actual bound inclusivity. The protocol requires the entire interval to be contained in the allowed set:

- Funding: `t_high < claim_start`
- Cancellation: `t_high < claim_start`
- Batch distribution: `t_low >= claim_start` and `t_high < claim_expiry`
- Participant claim: `t_low >= claim_start` and `t_high < claim_expiry`
- Sweep: `t_low > claim_expiry`

A transaction whose validity interval touches or crosses a boundary fails. For example, a claim interval ending exactly at `claim_expiry` fails, and a sweep interval beginning exactly at `claim_expiry` fails.

### 7.4 Funding, cancellation and sweep constraints

- Funding is allowed only strictly before `claim_start`. No funding may execute at or after `claim_start`. Funding is creator-only; third-party funding is not allowed.
- Funding must consume and recreate the NFT-bearing state UTxO. ADA sent to the script address without the state NFT is not agreement funding.
- Cancellation is allowed only strictly before `claim_start`. Cancellation returns the full remaining state value to the creator and burns the agreement NFT.
- **Approved Option A outcome:** unclaimed entitlements become payable to the creator after `claim_expiry`.
- **Approved sweep outcome:** strictly after `claim_expiry`, unclaimed entitlements, optional reserve and rounding residual are payable to the fixed creator address. Sweep submission is permissionless and sweep burns the NFT.
- No early sweep is allowed. A sweep transaction's validity interval must be entirely after `claim_expiry`; submission before expiry does not permit an early sweep.
- All time-bounded transitions must use finite validity intervals.

### 7.5 Removed mechanisms

- No protocol pause mechanism is included in the MVP.
- No agreement amendments are included in the MVP.

### 7.6 Transition summary

| Action | From | Preconditions | Result |
|--------|------|---------------|--------|
| Create | none | Valid terms; unique agreement NFT; allocations sum to 10,000; valid base addresses; claim window at least the minimum | `Active` |
| Fund | `Active` | Validity interval entirely before `claim_start`; creator-only funding; ADA added to the NFT-bearing state UTxO through a funding transition; accounting updated | `Active` |
| Distribute | `Active` | Validity interval inside `[claim_start, claim_expiry)`; creator authorization; full outstanding entitlement paid to each selected participant; exact accounting preserved | `Active` or `Completed` |
| Claim | `Active` | Validity interval inside `[claim_start, claim_expiry)`; participant authorization; full outstanding entitlement paid; exact accounting preserved | `Active` or `Completed` |
| Cancel | `Active` | Validity interval entirely before `claim_start`; creator authorization; full remaining state value returned to creator; agreement NFT burned | Terminal |
| Sweep | `Active` or `Completed` | Validity interval entirely after `claim_expiry`; unclaimed entitlements, optional reserve and residual paid to fixed creator address; submission authorization and NFT burn proposed | Terminal |

### 7.7 Batch and claim payment amount (approved)

A batch distribution may select one or more participants. For each selected participant, the batch pays the full outstanding entitlement. A fallback participant claim also pays the full outstanding entitlement. Partial payments are not allowed.

## 8. UTxO architecture decision

**Approved model:** one shared agreement state UTxO, authenticated by a unique agreement NFT, with creator-only batch distribution and permissionless participant fallback claims.

- Each agreement has exactly one state UTxO at a parameterized validator address.
- The state UTxO value contains only lovelace and exactly one agreement NFT. No other native assets are allowed.
- State transitions consume the authenticated state UTxO and produce exactly one successor state UTxO carrying the same NFT.
- All protocol addresses are reconstructed and compared in full. Address equality alone is not proof of authenticity.
- The MVP does not create independent participant entitlement UTxOs.

### 8.1 Agreement NFT authentication

The following NFT model is approved. The exact policy ID is deployment-specific and TBD.

- **Each agreement has its own parameterized one-shot minting policy.** The policy is parameterized by a unique seed UTxO reference, the agreement asset name and the canonical spend script hash. The mint transaction must consume that seed UTxO.
- **Spend validator:** parameterized by the same seed UTxO reference and the agreement asset name. Its script hash is derived before the mint policy and passed into the mint validator, so the minted NFT is locked at that exact spend address.
- **Policy ID:** the 28-byte script hash of that parameterized policy. It differs per agreement because the script parameters differ. The exact value is deployment-specific and remains TBD; it must be recorded in the deployment manifest or blueprint. Do not treat a placeholder as a real policy ID.
- **Asset name:** the exact constant `REVORA_AGREEMENT` (UTF-8, 16 bytes; hex `5245564f52415f41475245454d454e54`).
- **NFT unit:** `policy_id + asset_name`.
- **No shared policy ID:** agreements do not share one policy ID. A shared policy ID would require stateful multi-mint logic or a registry, which is not the approved one-shot model.

The validator must enforce:

- The state input value contains exactly one unit of the exact NFT and no other native assets.
- The successor state output value contains exactly one unit of the same NFT and no other native assets.
- The NFT quantity is exactly `1` in the state input and successor state output.
- The exact policy ID and exact asset name are checked, not only the policy ID.
- The NFT does not appear in any participant output or other output.
- The state input and successor state output are at the expected parameterized spend script address, which the mint validator enforces at creation.
- The spend validator binds the datum asset name to its parameter and verifies the input carries exactly one NFT unit matching the datum policy id and asset name. The canonical policy id is bound to the datum at mint time and preserved by immutable terms; the spend validator cannot recompute the mint hash.

### 8.2 Aiken type mapping

The initial Aiken definitions live in `on-chain/lib/agreement_types.ak`. Field order is ABI-relevant and must remain stable unless the blueprint and off-chain code change together.

```aiken
pub type AgreementPhase {
  Active
  Completed
}

pub type Participant {
  payment_key_hash: VerificationKeyHash,
  stake_key_hash: VerificationKeyHash,
  allocation_bps: Int,
  paid: Int,
}

pub type AgreementDatum {
  agreement_nft_policy: PolicyId,
  agreement_nft_name: AssetName,
  creator_payment_key_hash: VerificationKeyHash,
  creator_stake_key_hash: VerificationKeyHash,
  participants: List<Participant>,
  phase: AgreementPhase,
  claim_start: Int,
  claim_expiry: Int,
  deposited: Int,
  reserve: Int,
  metadata_hash: Option<ByteArray>,
}

pub type AgreementRedeemer {
  Fund
  Distribute { participant_indices: List<Int> }
  Claim { participant_index: Int }
  Cancel
  Sweep
}

pub type AgreementMintRedeemer {
  MintAgreement
  BurnAgreement
}
```

### 8.3 Alternatives considered

- **Independent participant entitlement UTxOs:** This improves claim concurrency but adds minimum-ADA cost, extra creation complexity, entitlement authenticity rules and expiry consolidation complexity. It is not the MVP model.
- **Shared state with participant claims only:** This serializes every claim and increases contention. The MVP adds creator batch distribution to reduce repeated shared-state consumption.
- **Batch distribution only:** This gives the creator a liveness dependency. The MVP adds permissionless participant fallback claims so a participant can act if the creator does not distribute.

### 8.4 Concurrency and duplicate protection

- Shared-state transitions are serialized. Two transactions spending the same state UTxO cannot both confirm. The losing transaction must fail cleanly and be rebuilt.
- Duplicate claims are prevented by single-use state consumption plus monotonic `paid` values and unique participant indices. A participant cannot claim the same entitlement twice.
- Batch distribution and fallback claims update the same state, so they cannot double-pay the same entitlement.
- Over-distribution is prevented by exact integer conservation checks, not by off-chain checks.

### 8.5 Failure and recovery

- A failed or conflicting transaction changes no state. The client rebuilds from the latest confirmed state.
- A batch covering a subset of participants produces a valid successor state with updated `paid` values. Each selected participant receives the full outstanding entitlement. Remaining participants can use a later batch or fallback claims.
- After expiry, outstanding entitlements cannot be claimed. The approved creator sweep is the remaining path for the approved unclaimed-entitlement outcome.

## 9. Accounting and rounding

The following accounting model is approved except for exact Aiken types and the provisional values in Section 16.3.

All monetary values use integer lovelace.

| Value | Definition |
|-------|------------|
| `deposited` | Total revenue deposited before `claim_start` |
| `reserve` | Optional ADA funded separately from deposited revenue and not allocated to participants |
| `paid_i` | Cumulative lovelace paid to participant `i` |
| `entitlement_i` | `floor(deposited * bps_i / 10_000)` |
| `outstanding_i` | `entitlement_i - paid_i` |
| `outstanding` | `sum(outstanding_i)` |
| `residual` | `deposited - sum(entitlement_i)` |
| `distributed` | `sum(paid_i)` |
| `state_lovelace` | `reserve + outstanding + residual` |

Rules:

- Entitlements are computed once from total `deposited`. Multiple deposits are allowed only before `claim_start`, and the agreement must recompute entitlements deterministically when the funded total changes. Funding is creator-only.
- **Approved:** division remainders remain in the agreement as `residual` and are assigned to the creator at sweep.
- **Approved Option A:** unclaimed entitlements become payable to the creator after `claim_expiry`.
- **Approved:** batch distributions and fallback claims pay the full outstanding entitlement only. Partial payments are not allowed.
- A distribution or claim may not make total payments exceed the distributable balance.
- **Approved:** the transaction submitter pays transaction fees and collateral. There is no fee subsidy. Entitlements are defined before fees.
- **Approved:** minimum ADA is enforced on the state output and participant outputs. A full outstanding entitlement below minimum ADA cannot be claimed; it remains outstanding and is paid to the creator at sweep. No separate minimum payout rule applies at agreement creation.
- The validator must check exact input/output values, not only address and datum.
- **Approved:** the reserve is an optional datum field. It is funded by the creator separately from deposited revenue and is not allocated to participants. No mandatory reserve amount applies.
- **Approved:** cancellation before `claim_start` returns the full remaining state value to the creator and burns the agreement NFT.
- **Approved:** a fully paid agreement does not close early. It remains until the sweep after `claim_expiry`.
- **Approved:** creator key loss or compromise is a documented limitation. No recovery mechanism is provided.
- **Approved:** ADA sent to the script address without the state NFT is not protocol state. It is not counted as agreement funds and has no recovery path.

### 9.1 Worked example

This example assumes a `5,000,000` lovelace optional reserve funded in addition to `175,000,001` lovelace of deposited revenue. The initial agreement state is therefore `180,000,001` lovelace. The reserve is optional; the 5 ADA amount is only an example input. The sweep pays reserve and residual to the creator under the approved policy.

Allocations: A = 5,000 bps, B = 3,000 bps, C = 2,000 bps.

- A entitlement = `floor(175,000,001 * 5,000 / 10,000) = 87,500,000`
- B entitlement = `floor(175,000,001 * 3,000 / 10,000) = 52,500,000`
- C entitlement = `floor(175,000,001 * 2,000 / 10,000) = 35,000,000`
- Total entitlements = `175,000,000`; residual = `1`
- A+B batch = `140,000,000`; state after batch = `40,000,001`
- C claim = `35,000,000`; final state before sweep = `5,000,001`
- Final sweep to creator = `5,000,001` (`5,000,000` reserve + `1` residual)
- Option A variant: if C does not claim before expiry, the sweep is `40,000,001` (`5,000,000` reserve + `1` residual + `35,000,000` unclaimed C entitlement)

The full step-by-step state table is in [`docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md).

## 10. Security invariants

The following invariants must be enforced. The core UTxO architecture is approved; implementation must still demonstrate enforcement with tests.

The validator and transaction design must enforce, rather than merely assume:

1. Participant allocations total exactly 10,000 basis points.
2. Each allocation is greater than zero, and the participant count does not exceed the provisional maximum of 20.
3. Active agreement terms cannot be changed. The MVP has no amendment mechanism.
4. Only authorized transactions can change agreement state.
5. A claim or batch payment must pay exactly the full outstanding entitlement; partial payments are rejected.
6. An entitlement cannot be claimed twice.
7. Total distributions cannot exceed the funded amount.
8. Agreement funds cannot be redirected to arbitrary addresses.
9. Payment asset and quantities are checked exactly. The state UTxO contains only lovelace and the agreement NFT; no other native assets.
10. State transitions follow the permitted lifecycle.
11. Required state inputs and successor output are validated, including exactly one agreement NFT in the state input and successor state output.
12. Transaction outputs preserve the protocol's accounting invariants.
13. Replay and duplicate-claim scenarios are addressed.
14. No claim or batch distribution executes at or after `claim_expiry`; the entire validity interval must be within `[claim_start, claim_expiry)`.
15. No funding executes at or after `claim_start`; the entire validity interval must be strictly before `claim_start`.
16. No creator sweep executes before or at `claim_expiry`; the entire validity interval must be strictly after `claim_expiry`.
17. The sweep pays unclaimed entitlements, optional reserve and residual to the fixed creator address.
18. Cancellation executes only strictly before `claim_start`, returns the full remaining state value to the creator and burns the agreement NFT.
19. No protocol pause mechanism exists in the MVP.
20. Participant addresses are base key-key addresses and their reconstructed payment and stake credentials are checked.
21. The claim window and claim-expiry forfeiture rule are disclosed before funding.
22. The agreement NFT appears only in the state input and successor state output; it does not appear in participant outputs or other outputs.
23. Funding is creator-only; third-party funding is rejected.
24. The transaction submitter pays fees and collateral; no fee subsidy exists.
25. A claim or batch payment whose full outstanding entitlement is below minimum ADA is rejected; the amount remains outstanding and goes to the creator at sweep.
26. A fully paid agreement does not close before `claim_expiry`.
27. Creator key loss or compromise has no recovery mechanism.
28. ADA sent to the script address without the state NFT is not protocol state and has no recovery path.
23. The exact agreement NFT policy ID and exact asset name are checked, not only the policy ID.

Invariant 21 is an off-chain product and transaction-construction requirement. The validator cannot prove that a user read the disclosure. The validator still enforces the claim window and sweep rule independently.

The validator must independently enforce the relevant rules. Off-chain application checks are not sufficient security controls.

## 11. Wallet and transaction safety

- Never request, store or log a user's wallet seed phrase.
- Use wallet signing for user-authorized transactions.
- Use test funds during development.
- Verify the selected network before submitting transactions.
- Validate transaction outputs before signing.
- Display the claim window and claim-expiry forfeiture rule before funding. Require explicit acknowledgment.
- Display transaction identifiers and confirmation status.
- Distinguish transaction construction, submission, confirmation and indexing.
- Do not claim a payment succeeded merely because a transaction was submitted.
- Never expose private environment variables or signing material.

Automated tests should use throwaway test wallets, not the user's personal wallet.

## 12. On-chain and off-chain responsibilities

### On-chain

The Aiken validators enforce agreement state, authorization, payment calculations, claim-window rules and distribution rules.

### Off-chain

The MeshJS application layer is responsible for:

- Reading agreement state.
- Parsing and validating base key-key participant addresses.
- Preparing and balancing transactions with integer lovelace calculations.
- Building transactions that satisfy the validator.
- Connecting to the configured Cardano provider.
- Submitting signed transactions.
- Waiting for confirmation.
- Presenting verifiable payment information.
- Displaying the claim window and claim-expiry forfeiture rule before funding.

The off-chain application must not be the sole authority for deciding who is entitled to funds. It must not bypass the claim window, the creator authorization rule or the sweep rule.

## 13. Existing scaffold constraints

The cardano-init scaffold provides:

- Aiken on-chain project.
- CIP-57 Blueprint output in `blueprint/plutus.json`.
- MeshJS off-chain project.
- ContractsLibrary Settings example.
- Yaci DevKit integration scaffold.
- Shared root `.env` connection configuration.

The Blueprint is the interface between on-chain and off-chain components.

Consumers must read the generated Blueprint rather than importing validator implementation details directly.

Components must remain independently buildable and testable. Their integration should use the Blueprint and documented environment configuration.

The existing gift-card example is scaffolding, not the REVORA protocol.

The ContractsLibrary Settings example is inherited scaffold. The REVORA MVP has no pause functionality and does not use Settings in the protocol path. Retain the example as scaffold reference until its removal is evaluated.

## 14. Testing requirements

### Unit tests

- Valid and invalid allocation totals.
- Invalid participant addresses, including non-base addresses, duplicate addresses and wrong-network addresses.
- Invalid amounts.
- Unauthorized state changes.
- Unauthorized batch distribution.
- Unauthorized participant claim or impersonated participant.
- Unauthorized withdrawals.
- Duplicate claims.
- Concurrent claim attempts.
- Over-distribution attempts.
- Rounding and remainder cases.
- Invalid asset quantities.
- Invalid lifecycle transitions.
- Invalid datum, redeemer or state-output shape.
- Fake, missing or wrong agreement NFT; wrong script address.
- Claim at `claim_start`, immediately before `claim_expiry`, and at or after `claim_expiry`.
- Funding at or after `claim_start`.
- Cancellation before and at/after `claim_start`.
- Sweep before, at and after `claim_expiry`.
- Sweep destination and sweep amount.
- Reserve, residual and unclaimed-entitlement accounting.
- Minimum ADA and small participant entitlements.
- Maximum participant count and transaction-size behavior.
- No pause path.
- No amendment path.

### Boundary tests

Use POSIX millisecond boundaries. `claim_start - 1` means one millisecond before start; `claim_expiry + 1` means one millisecond after expiry.

- Funding interval ending at `claim_start - 1` passes.
- Funding interval ending at `claim_start` fails.
- Funding interval `[claim_start - 1, claim_start]` fails.
- Cancellation interval ending at `claim_start - 1` passes.
- Cancellation interval ending at `claim_start` fails.
- Claim interval `[claim_start, claim_start]` passes.
- Claim interval `[claim_start - 1, claim_start]` fails.
- Claim interval `[claim_expiry - 1, claim_expiry - 1]` passes.
- Claim interval `[claim_expiry - 1, claim_expiry]` fails.
- Claim interval starting at `claim_expiry` fails.
- Sweep interval starting at `claim_expiry` fails.
- Sweep interval starting at `claim_expiry + 1` passes.
- Any interval that touches or crosses a boundary must fail.

### Integration tests

Using a local Cardano devnet:

- Create an agreement.
- Add participants and allocations.
- Display the claim window and forfeiture disclosure before funding.
- Activate the agreement.
- Fund the agreement strictly before `claim_start`.
- Attempt a deposit at or after `claim_start`; it must fail.
- Distribute or claim funds inside the window.
- Confirm transactions.
- Verify resulting UTxOs and balances.
- Attempt invalid and duplicate operations.
- Attempt unauthorized batch distribution and unauthorized participant claims.
- Attempt a transaction with a fake state UTxO, wrong NFT or wrong script address.
- Execute a batch covering a subset of participants, then a fallback claim.
- Attempt a claim at or after `claim_expiry`; it must fail.
- Run the exact boundary matrix from the unit tests on devnet.
- Attempt a batch that pays a partial amount; it must fail.
- Attempt a batch that pays each selected participant's full outstanding entitlement; it must pass.
- Attempt a fallback claim that pays a partial amount; it must fail.
- Attempt an early creator sweep; it must fail.
- Execute the creator sweep strictly after `claim_expiry`.
- Verify the sweep pays unclaimed entitlements, optional reserve and residual to the fixed creator address.
- Verify cancellation strictly before `claim_start` returns the full remaining state value to the creator and burns the NFT.
- Attempt third-party funding; it must fail.
- Attempt a claim or batch payment whose full outstanding entitlement is below minimum ADA; it must fail and the amount must remain outstanding.
- Attempt an early close after all entitlements are paid; it must fail.
- Send ADA to the script address without the state NFT; verify it is not counted as agreement funds.
- Verify the canonical three-participant example.

A test suite must not be reported as fully passing if important integration tests were skipped.

## 15. MVP exclusions

The MVP excludes:

- Secondary trading of revenue rights.
- Investment marketplace functionality.
- Promised or advertised yields.
- Token speculation.
- General-purpose DeFi features.
- Mainnet handling of real customer funds.
- Complex recurring revenue automation.
- Native-token distribution.
- Protocol-wide pause functionality.
- Agreement amendments or reallocation.
- Independent participant entitlement UTxOs.
- Enterprise, script, pointer or Byron participant addresses.

Legal review is required before representing revenue rights as investments or offering them to the public.

## 16. Approval status

### 16.1 Explicitly user-approved

1. **Option A:** Unclaimed participant entitlements become payable to the creator after `claim_expiry`.
2. **Full-outstanding payments:** Batch distributions and fallback claims pay the entire outstanding entitlement for each participant. Partial payments are not allowed.
3. **Creator-only funding:** Third-party funding is not allowed.
4. **Optional reserve:** Reserve is an optional datum field funded by the creator separately from deposited revenue. It is not allocated to participants. No mandatory reserve amount applies.
5. **Cancellation:** Before `claim_start`, cancellation returns the full remaining state value to the creator and burns the agreement NFT.
6. **Fees:** The transaction submitter pays transaction fees and collateral. There is no fee subsidy.
7. **No early close:** A fully paid agreement remains until the sweep after `claim_expiry`.
8. **Minimum ADA:** Minimum ADA is enforced on participant outputs. A full outstanding entitlement below minimum ADA cannot be claimed; it remains outstanding and goes to the creator at sweep. No separate minimum payout rule applies at agreement creation.
9. **Creator recovery:** Creator key loss or compromise is a documented limitation. No recovery mechanism is provided.
10. **Provisional values:** The 30-day claim window and 20-participant limit remain provisional until testing.
11. **Frontend scope:** The frontend is a delivery-roadmap item, not a protocol rule.
12. **Stray funds:** ADA sent to the script address without the state NFT is not protocol state and has no recovery path.
13. **Sweep outcome:** Unclaimed entitlements, optional reserve and rounding residual are paid to the fixed creator address strictly after `claim_expiry`.
14. **Core UTxO architecture:** The architecture in Section 16.2 is approved.

### 16.2 Approved core architecture

The following core decisions are approved. Exact Aiken types and other implementation details remain implementation work.

- Shared agreement state UTxO, authenticated by a unique agreement NFT.
- Each agreement has its own parameterized one-shot minting policy. The exact policy ID is deployment-specific. The asset name is the exact constant `REVORA_AGREEMENT`.
- Exactly one agreement NFT in the state input and successor state output. No other native assets in the agreement state UTxO.
- Creator-only batch distribution and permissionless participant fallback claims.
- Immutable allocations and no amendment mechanism.
- ADA-only state value, apart from the agreement NFT.
- Base key-key participant addresses, stored as payment and stake key hashes.
- Claim window: `claim_start` inclusive, `claim_expiry` exclusive.
- No claims or batch distributions at or after `claim_expiry`.
- Funding and cancellation strictly before `claim_start`.
- Sweep strictly after `claim_expiry`.
- No protocol pause.
- Exact integer-lovelace accounting.
- Disclosure of the claim window and forfeiture rule before funding.
- Cancellation burns the agreement NFT.

### 16.3 Provisional values

These values are approved as provisional until testing or deployment produces final values.

- Provisional maximum: 20 participants, pending transaction-size and execution-budget testing.
- Baseline minimum claim window: 30 days. The final numeric value is not confirmed.
- Exact agreement NFT policy ID: deployment-specific and TBD. It must be recorded in the deployment manifest or blueprint.
- Asset name: exact constant `REVORA_AGREEMENT` (UTF-8, 16 bytes; hex `5245564f52415f41475245454d454e54`).

### 16.4 Resolved implementation choices

- Sweep submission authorization: permissionless.
- NFT burn on sweep: required.

These choices were approved for implementation on 2026-12-11.
