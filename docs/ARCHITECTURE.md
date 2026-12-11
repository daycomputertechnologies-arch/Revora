# REVORA Architecture

**Status:** Approved architecture. Core policy decisions and sweep choices are approved. Implementation is in progress.
**User-approved:** Option A, full-outstanding payments, MVP policy defaults and core UTxO architecture, 2026-12-11.
**Related specification:** [`spec/revora.md`](../spec/revora.md)

This document records the approved protocol architecture and its consequences. Approved policy outcomes and core sweep choices are marked. It does not yet implement all transactions.

## 1. Approval status

### 1.1 Explicitly user-approved

- **Option A:** Unclaimed participant entitlements become payable to the creator after `claim_expiry`.
- **Full-outstanding payments:** Batch distributions and fallback claims pay the entire outstanding entitlement for each participant. Partial payments are not allowed.
- **Creator-only funding:** Third-party funding is not allowed.
- **Optional reserve:** Reserve is an optional datum field funded by the creator separately from deposited revenue. It is not allocated to participants. No mandatory reserve amount applies.
- **Cancellation:** Before `claim_start`, cancellation returns the full remaining state value to the creator and burns the agreement NFT.
- **Fees:** The transaction submitter pays transaction fees and collateral. There is no fee subsidy.
- **No early close:** A fully paid agreement remains until the sweep after `claim_expiry`.
- **Minimum ADA:** Minimum ADA is enforced on participant outputs. A full outstanding entitlement below minimum ADA cannot be claimed; it remains outstanding and goes to the creator at sweep. No separate minimum payout rule applies at agreement creation.
- **Creator recovery:** Creator key loss or compromise is a documented limitation. No recovery mechanism is provided.
- **Provisional values:** The 30-day claim window and 20-participant limit remain provisional until testing.
- **Frontend scope:** The frontend is a delivery-roadmap item, not a protocol rule.
- **Stray funds:** ADA sent to the script address without the state NFT is not protocol state and has no recovery path.
- **Sweep outcome:** Unclaimed entitlements, optional reserve and rounding residual are paid to the fixed creator address strictly after `claim_expiry`.
- **Core UTxO architecture:** The architecture in Section 1.2 is approved.


### 1.2 Approved core architecture

The following core architecture is approved:

- One shared agreement state UTxO per agreement.
- A unique agreement NFT that authenticates the state UTxO and parameterizes the validator.
- Each agreement has its own parameterized one-shot minting policy. The exact policy ID is deployment-specific; the asset name is the exact constant `REVORA_AGREEMENT`.
- Exactly one agreement NFT in the state input and successor state output. No other native assets in the agreement state UTxO.
- Creator-only batch distribution and permissionless participant fallback claims.
- Immutable participant allocations.
- ADA only, with integer-lovelace accounting.
- Base key-key participant addresses, stored as payment and stake key hashes.
- A claim window that is start-inclusive and expiry-exclusive.
- No claims or batch distributions at or after `claim_expiry`.
- No early creator sweep.
- Sweep timing and destination are approved. Sweep submission is permissionless and sweep burns the NFT.
- Disclosure of the claim window and forfeiture rule before funding.
- Creator cancellation only strictly before `claim_start`.
- No funding at or after `claim_start`.
- No protocol pause.
- No agreement amendment mechanism.

### 1.3 Provisional values

These values are approved as provisional until testing or deployment produces final values.

- Provisional maximum: 20 participants.
- Baseline minimum claim window: 30 days. The final numeric value is not confirmed.
- Exact agreement NFT policy ID: deployment-specific and TBD.

## 2. UTxO model

### 2.1 Shared agreement state

Each agreement has one state UTxO at a parameterized validator address.

- The state UTxO carries the unique agreement NFT.
- The state UTxO value contains only lovelace and exactly one agreement NFT. No other native assets are allowed.
- The validator is parameterized by the agreement NFT policy.
- The state UTxO datum stores the agreement terms and cumulative accounting.
- The state UTxO value holds the optional reserve, unpaid entitlements and rounding residual.
- A state transition consumes the NFT-bearing state UTxO and recreates exactly one successor state UTxO with the same NFT.
- The MVP does not create independent participant entitlement UTxOs.

A UTxO at the script address without the agreement NFT is not an agreement state UTxO. It must not be treated as protocol funds. Funding must update the NFT-bearing state through a state transition, not by a bare payment to the script address.

### 2.2 Agreement NFT authentication

The following NFT model is approved. The exact policy ID is deployment-specific and TBD.

- **Each agreement has its own parameterized one-shot minting policy.** The policy is parameterized by a unique seed UTxO reference, the agreement asset name and the canonical spend script hash. The mint transaction must consume that seed UTxO.
- **Spend validator reparameterization.** The spend validator is parameterized by the seed UTxO reference and asset name. The spend script hash is derived first and passed into the mint validator, so minting locks the NFT at the exact canonical spend address and cannot be redirected.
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
- The state input and successor state output are at the expected parameterized spend script address, enforced by the mint validator at creation.
- The spend validator verifies the input carries exactly one NFT unit matching the datum policy id and asset name. The canonical policy id is bound to the datum at mint time and preserved by immutable terms; the spend validator cannot recompute the mint hash.

### 2.3 Participant outputs

A batch distribution or fallback claim pays participants directly.

- Each participant output must be a base key-key address reconstructed from the stored payment and stake key hashes.
- Participant outputs must satisfy minimum ADA rules.
- A full outstanding entitlement below minimum ADA cannot be claimed; it remains outstanding and goes to the creator at sweep.
- The state output must remain above minimum ADA.
- **Approved:** the transaction submitter pays fees and collateral. Entitlements are defined before fees; no fee subsidy exists.

## 3. Agreement data

The exact Aiken types will be defined during implementation. The datum must represent at least:

- Agreement identity, through the state NFT.
- Agreement NFT policy ID and exact asset name `REVORA_AGREEMENT`.
- Creator payment key hash and stake key hash.
- Participant list. Each participant has a payment key hash, stake key hash, allocation in basis points and cumulative paid lovelace.
- `claim_start` and `claim_expiry`.
- `deposited` lovelace, excluding the optional reserve.
- Optional `reserve` lovelace.
- Lifecycle phase: `Active` or `Completed`.
- Optional bounded metadata hash.

`Funded` and `Partially distributed` are derived labels. They are not separate stored phases.

## 4. Lifecycle and transitions

### 4.1 Phases and terminal actions

- `Draft`: off-chain only. No protocol UTxO.
- `Active`: terms frozen. Funding is allowed strictly before `claim_start`. Batch distribution and fallback claims are allowed inside `[claim_start, claim_expiry)`. Each selected participant receives the full outstanding entitlement.
- `Completed`: all participant entitlements have been paid. The optional reserve and residual remain.
- `Cancel`: terminal action strictly before `claim_start`; full remaining state value returns to the creator and the NFT is burned.
- `Close/Sweep`: terminal action strictly after `claim_expiry`; unclaimed entitlements, optional reserve and residual go to the creator. Submission authorization and NFT burn are proposed.

The MVP has no `Paused` phase and no amendment transition.

### 4.2 Transition table

| Action | From | Preconditions | Result |
|--------|------|---------------|--------|
| Create | none | Valid terms; unique agreement NFT; allocations sum to 10,000; each allocation above zero; valid base addresses; participant count within limit; claim window at least the minimum | `Active` |
| Fund | `Active` | Validity interval entirely before `claim_start`; creator-only funding; ADA added to the state UTxO; accounting updated | `Active` |
| Distribute | `Active` | Validity interval inside `[claim_start, claim_expiry)`; creator authorization; full outstanding entitlement paid to each selected participant; exact accounting preserved | `Active` or `Completed` |
| Claim | `Active` | Validity interval inside `[claim_start, claim_expiry)`; participant authorization; full outstanding entitlement paid; exact accounting preserved | `Active` or `Completed` |
| Cancel | `Active` | Validity interval entirely before `claim_start`; creator authorization; full remaining state value returned to creator; NFT burned | Terminal |
| Sweep | `Active` or `Completed` | Validity interval entirely after `claim_expiry`; unclaimed entitlements, optional reserve and residual paid to creator; submission authorization and NFT burn proposed | Terminal |

No terminal action may reopen an agreement.

### 4.3 Claim window and validity intervals

- `claim_start` is inclusive.
- `claim_expiry` is exclusive.
- Funding and cancellation are strictly before `claim_start`.
- Claims and batch distributions are inside `[claim_start, claim_expiry)`.
- The sweep is strictly after `claim_expiry`.
- All time-bounded transitions must use finite validity intervals.

For a validity interval `[t_low, t_high]`, using its actual bound inclusivity:

- Funding: `t_high < claim_start`
- Cancellation: `t_high < claim_start`
- Batch distribution: `t_low >= claim_start` and `t_high < claim_expiry`
- Participant claim: `t_low >= claim_start` and `t_high < claim_expiry`
- Sweep: `t_low > claim_expiry`

Exact boundary tests:

- Funding interval ending at `claim_start - 1` passes; ending at `claim_start` fails.
- Cancellation interval ending at `claim_start - 1` passes; ending at `claim_start` fails.
- Claim interval `[claim_start, claim_start]` passes; `[claim_start - 1, claim_start]` fails.
- Claim interval `[claim_expiry - 1, claim_expiry - 1]` passes; `[claim_expiry - 1, claim_expiry]` fails.
- Claim interval starting at `claim_expiry` fails.
- Sweep interval starting at `claim_expiry` fails; starting at `claim_expiry + 1` passes.
- Any interval that touches or crosses a boundary fails.

The MVP baseline minimum claim window is 30 days. The final numeric value remains subject to confirmation before validator parameterization.

### 4.4 Batch and claim payment amount (approved)

A batch may select one or more participants. For each selected participant, the batch pays the full outstanding entitlement. A fallback participant claim also pays the full outstanding entitlement. Partial payments are not allowed.

## 5. Accounting model

The following accounting model is approved except for exact Aiken types and the provisional values in Section 11.

All values are integer lovelace.

For participant `i`:

- `entitlement_i = floor(deposited * bps_i / 10_000)`
- `outstanding_i = entitlement_i - paid_i`
- `outstanding = sum(outstanding_i)`
- `residual = deposited - sum(entitlement_i)`
- `distributed = sum(paid_i)`
- `state_lovelace = reserve + outstanding + residual`

Rules:

- Entitlements are computed from total `deposited`.
- Multiple deposits are allowed only before `claim_start`. Funding is creator-only.
- Because no claim can occur before `claim_start`, all deposits are final before any entitlement is paid.
- **Approved:** division remainders stay in the state as `residual` and go to the creator at sweep.
- **Approved Option A:** unclaimed entitlements become payable to the creator after `claim_expiry`.
- **Approved:** unclaimed entitlements, optional reserve and residual go to the creator at sweep.
- **Approved:** batch distributions and fallback claims pay the full outstanding entitlement only. Partial payments are not allowed.
- Total payments must never exceed `sum(entitlement_i)`.
- The validator checks exact input and output values.
- Off-chain code must not use floating-point arithmetic.
- **Approved:** the transaction submitter pays fees and collateral. Entitlements are defined before fees; no fee subsidy exists.
- **Approved:** minimum ADA is enforced on participant outputs. A full entitlement below minimum ADA cannot be claimed; it remains outstanding and goes to the creator at sweep. No separate minimum payout rule applies at creation.
- **Approved:** the reserve is an optional datum field funded by the creator separately from deposited revenue. It is not allocated to participants. No mandatory reserve amount applies.
- **Approved:** cancellation before `claim_start` returns the full remaining state value to the creator and burns the NFT.
- **Approved:** a fully paid agreement does not close early. It remains until the sweep after `claim_expiry`.
- **Approved:** creator key loss or compromise has no recovery mechanism.
- **Approved:** stray ADA without the state NFT is not protocol state and has no recovery path.

### 5.1 Worked example

The example assumes:

- Deposited revenue: `175,000,001` lovelace.
- Optional reserve: `5,000,000` lovelace, funded in addition to deposited revenue.
- Initial agreement state: `180,000,001` lovelace.
- Allocations: A = 5,000 bps, B = 3,000 bps, C = 2,000 bps.

Entitlements:

- A: `floor(175,000,001 * 5,000 / 10,000) = 87,500,000`
- B: `floor(175,000,001 * 3,000 / 10,000) = 52,500,000`
- C: `floor(175,000,001 * 2,000 / 10,000) = 35,000,000`

Totals:

- Total entitlements: `87,500,000 + 52,500,000 + 35,000,000 = 175,000,000`
- Residual: `175,000,001 - 175,000,000 = 1`

State progression:

| Step | A paid | B paid | C paid | Distributed | Outstanding | Reserve | Residual | State lovelace |
|------|--------|--------|--------|-------------|-------------|---------|----------|----------------|
| Initial | 0 | 0 | 0 | 0 | 175,000,000 | 5,000,000 | 1 | 180,000,001 |
| Batch A+B | 87,500,000 | 52,500,000 | 0 | 140,000,000 | 35,000,000 | 5,000,000 | 1 | 40,000,001 |
| C claims | 87,500,000 | 52,500,000 | 35,000,000 | 175,000,000 | 0 | 5,000,000 | 1 | 5,000,001 |
| Creator sweep | 87,500,000 | 52,500,000 | 35,000,000 | 175,000,000 | 0 | 0 | 0 | 0 |

The creator sweep pays `5,000,001` lovelace in this example: `5,000,000` optional reserve plus `1` residual. The 5 ADA reserve is only an example input. The sweep includes reserve and residual under the approved sweep outcome.

Option A variant: if C does not claim before expiry, the example sweep pays `40,000,001` lovelace: `5,000,000` optional reserve, `1` residual and `35,000,000` unclaimed C entitlement. The destination and amounts are approved; sweep submission authorization remains proposed.

## 6. Authorization and participant addresses

### 6.1 Authorization

- Create: the creator creates the agreement and mints the NFT.
- Fund: creator-only funding. Third-party funding is not allowed.
- Batch distribution: creator authorization only.
- Fallback claim: the participant authorizes their own claim.
- Cancel: creator authorization only, strictly before `claim_start`.
- Sweep: destination and timing approved; creator authorization for sweep submission is proposed.

### 6.2 Addresses

- Participant addresses are base key-key addresses.
- Store the payment key hash and stake key hash.
- Reconstruct the address for comparison and payment.
- Do not trust caller-supplied address bytes alone.
- Reject enterprise, script, pointer and Byron addresses.
- Reject duplicate participant address pairs.
- Verify the network during transaction construction.

## 7. Concurrency, duplicate claims and over-distribution

### 7.1 Concurrency

The shared state UTxO serializes transitions. Two transactions spending the same state UTxO cannot both confirm. The losing transaction must fail cleanly and be rebuilt from the latest state.

Creator batch distribution reduces repeated state consumption. Permissionless fallback claims provide liveness if the creator does not distribute.

### 7.2 Duplicate claims

Duplicate claims are prevented by:

- Single-use state UTxO consumption.
- Monotonic `paid` values.
- Unique participant indices.
- A successor state that must carry the same agreement NFT.

A participant cannot claim the same entitlement twice. Full-outstanding payments mean each successful claim clears that participant's outstanding entitlement; a later claim has zero outstanding and must fail.

### 7.3 Over-distribution

The validator checks exact integer accounting. It must reject any transaction where:

- A participant is paid an amount other than the full outstanding entitlement.
- The sum of payments exceeds the distributable balance.
- The state output does not account for the remaining optional reserve, outstanding entitlements and residual.
- Funds are sent to an address other than the approved participant or fixed creator address.

## 8. Cancellation, completion and unclaimed funds

- Cancellation is allowed only strictly before `claim_start`.
- **Approved:** cancellation returns the full remaining state value to the creator and burns the agreement NFT.
- A fully paid agreement becomes `Completed`.
- **Approved:** a fully paid agreement cannot close before `claim_expiry`.
- **Approved Option A:** after `claim_expiry`, unclaimed entitlements become payable to the creator.
- The forfeiture consequence must be disclosed before funding.
- **Approved sweep outcome:** unclaimed entitlements, optional reserve and residual go to the fixed creator address after `claim_expiry`. Sweep submission is permissionless and sweep burns the NFT.
- The sweep cannot execute early. Its validity interval must be entirely after `claim_expiry`; submission before expiry does not permit an early sweep.

## 9. Removed mechanisms

The MVP excludes:

- Protocol pause.
- Agreement amendments.
- Reallocation of participant shares.
- Independent entitlement UTxOs.
- Native-token distribution.

The inherited ContractsLibrary Settings example is scaffold only. It is not part of the REVORA protocol path.

## 10. Risks and trade-offs

- Shared-state contention: every claim or batch competes for one UTxO. Batch size and fallback claims mitigate this, but do not remove serialization.
- Batch atomicity: full-outstanding payments simplify accounting but prevent staged payment to a selected participant.
- Creator liveness: fallback claims protect participants from creator inaction inside the window.
- Creator key loss: the fixed creator address protects the destination, but creator key loss or compromise has no recovery mechanism.
- Forfeiture: participants who miss the window lose their entitlement. The rule must be disclosed before funding.
- Minimum ADA: a full entitlement below minimum ADA cannot be claimed and goes to the creator at sweep. No separate minimum payout rule applies at creation.
- Transaction size: 20 participants is provisional until measured.
- Stray funds: ADA sent to the script address without the state NFT is not protocol state and must not be counted. There is no recovery path.

## 11. Implementation choices and parameters

No unresolved policy decisions remain. The approved MVP defaults resolve them.

The core UTxO architecture and sweep choices are approved.

Remaining provisional values:

- 30-day minimum claim window, pending testing.
- 20-participant maximum, pending transaction-size and execution-budget testing.
- Agreement NFT policy ID, pending deployment.

Resolved implementation choices:

- Sweep submission authorization: permissionless.
- NFT burn on sweep: required.

The specification and this architecture document agree on these choices.

## 12. Implementation sequence

1. Define Aiken datum and redeemer types.
2. Implement the agreement minting policy and state validator.
3. Test creation, funding, batch distribution, fallback claims, cancellation and sweep.
4. Generate the CIP-57 blueprint.
5. Implement MeshJS transaction construction and confirmation tracking.
6. Run devnet integration tests.
7. Add the wallet-connected frontend per the delivery roadmap.
