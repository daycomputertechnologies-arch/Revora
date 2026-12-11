# REVORA Development Roadmap

**Project:** REVORA
**Network:** Cardano
**Target:** Cardano DevX Hackathon 2026
**Status:** Core architecture approved; validator implementation pending.

## Phase 0 — Project foundation

### Objectives

- Preserve the cardano-init architecture.
- Establish REVORA product and protocol requirements.
- Prepare the development environment.
- Make the project understandable to contributors and coding agents.

### Tasks

- [x] Generate project using cardano-init.
- [x] Create GitHub repository and synchronize the scaffold.
- [x] Install Aiken.
- [x] Install just.
- [x] Clone Cardano Foundation development skills.
- [x] Connect skills to OpenCode through the local skills directory.
- [x] Create initial REVORA protocol specification.
- [x] Create OpenCode project instructions.
- [ ] Complete project documentation.
- [ ] Verify baseline builds and tests.

### Acceptance criteria

- Repository architecture is documented.
- No secrets are committed.
- Existing scaffold files are preserved until evaluated.
- Build and test status is recorded accurately.

## Phase 1 — Protocol architecture

### Objectives

Design a secure and practical UTxO model before implementing the validator.

### Tasks

- [x] Inspect the complete scaffold.
- [ ] Read the relevant Cardano Foundation skills.
- [x] Compare shared agreement UTxO, independent entitlement UTxOs and batched distribution.
- [x] Define agreement identification.
- [ ] Define datum and redeemer structures.
- [x] Define funding and distribution rules.
- [x] Define participant claim authorization.
- [x] Define duplicate-claim prevention.
- [x] Define concurrency and conflict handling.
- [x] Define rounding and dust handling.
- [x] Define cancellation and unclaimed-fund handling.
- [x] Decide whether protocol pause controls are necessary.
- [x] Obtain approval for the core architecture.
- [x] Resolve sweep submission authorization and NFT burn on sweep.

### Current documentation status

The specification and architecture are synchronized. Sweep submission is permissionless and sweep burns the agreement NFT. The remaining provisional values are the 30-day claim window, the 20-participant limit and the deployment-specific NFT policy ID.

### Acceptance criteria

- One architecture is documented and approved.
- Every state transition is specified.
- Every security invariant has a proposed enforcement mechanism.
- No unresolved critical accounting issue remains.

Datum and redeemer design may begin. Do not implement sweep submission authorization or NFT burn until resolved.

## Phase 2 — Aiken smart contracts

### Objectives

Implement the approved agreement and distribution protocol.

### Tasks

- [ ] Replace or adapt the gift-card validator.
- [ ] Define agreement datum types.
- [ ] Define redeemer actions.
- [ ] Implement agreement creation.
- [ ] Implement funding validation.
- [ ] Implement distribution or claim validation.
- [ ] Implement authorization rules.
- [ ] Implement accounting and rounding checks.
- [ ] Implement duplicate-claim protection.
- [ ] Implement lifecycle transitions.
- [ ] Generate the CIP-57 Blueprint.
- [ ] Review validator execution costs.

### Acceptance criteria

- Aiken compilation succeeds.
- Blueprint generation succeeds.
- Allocation and accounting rules are tested.
- Unauthorized operations fail.
- Duplicate and over-distribution attempts fail.
- State transitions are tested.
- Validator behavior matches the approved specification.

## Phase 3 — MeshJS transaction layer

### Objectives

Connect the on-chain protocol to practical Cardano transactions.

### Tasks

- [ ] Adapt the existing contract integration.
- [ ] Implement agreement identification.
- [ ] Implement datum encoding and decoding.
- [ ] Implement agreement creation transaction.
- [ ] Implement funding transaction.
- [ ] Implement distribution or claim transaction.
- [ ] Implement agreement state queries.
- [ ] Implement transaction balancing.
- [ ] Handle minimum ADA and fees.
- [ ] Handle submission errors and transaction conflicts.
- [ ] Wait for confirmation before reporting success.
- [ ] Add unit tests.

### Acceptance criteria

- Transactions use the generated Blueprint.
- Transaction construction respects validator requirements.
- Monetary calculations use integer units.
- Invalid operations are rejected.
- Transaction status is represented accurately.
- Off-chain logic does not bypass on-chain security rules.

## Phase 4 — Wallet-connected application

### Objectives

Deliver the user-facing REVORA MVP.

### Tasks

- [ ] Decide and document the frontend architecture.
- [ ] Implement Cardano wallet connection.
- [ ] Display the connected address and network.
- [ ] Create a revenue-sharing agreement form.
- [ ] Add participant addresses.
- [ ] Add participant allocation inputs.
- [ ] Validate allocation totals before submission.
- [ ] Display agreement details.
- [ ] Allow the creator to fund an agreement.
- [ ] Display participant entitlements.
- [ ] Implement the approved payment or claim workflow.
- [ ] Display transaction identifiers and confirmation status.
- [ ] Provide on-chain verification links.

### Acceptance criteria

A user can demonstrate the agreed MVP lifecycle through the application using a supported Cardano test network or devnet.

Wallet seed phrases are never requested or stored.

## Phase 5 — Devnet integration and security testing

### Objectives

Verify that the complete protocol works with real Cardano transaction behavior.

### Tasks

- [ ] Establish a supported local Cardano devnet.
- [ ] Configure the required provider and indexer.
- [ ] Create throwaway test wallets.
- [ ] Fund test wallets.
- [ ] Create an agreement.
- [ ] Fund the agreement.
- [ ] Execute distributions or claims.
- [ ] Verify resulting UTxOs.
- [ ] Test duplicate claims.
- [ ] Test competing transactions.
- [ ] Test insufficient funds.
- [ ] Test rounding and remaining funds.
- [ ] Test invalid state transitions.
- [ ] Test confirmation and indexing delays.
- [ ] Review transaction execution costs.
- [ ] Run the complete test suite.

### Acceptance criteria

- On-chain and off-chain behavior agree.
- Important integration tests actually execute.
- Failed and skipped tests are reported separately.
- No unresolved critical security issue remains.
- Test evidence is recorded.

## Phase 6 — Hackathon presentation

### Objectives

Prepare a clear, functional and verifiable demonstration.

### Tasks

- [ ] Update the main README.
- [ ] Document architecture and protocol decisions.
- [ ] Document setup and execution.
- [ ] Document test results.
- [ ] Prepare a working demonstration.
- [ ] Capture screenshots.
- [ ] Prepare a short demonstration video.
- [ ] Explain the Cardano-specific technical contribution.
- [ ] Explain the problem and the REVORA solution.
- [ ] Document limitations and future improvements.
- [ ] Verify submission requirements and deadlines.

### Acceptance criteria

- A reviewer can understand the problem and solution.
- The demonstration shows actual protocol behavior.
- Important technical claims have supporting evidence.
- Known limitations are disclosed.
- Submission requirements are independently checked.

## Current environment constraints

The project is developed on Windows PowerShell 5.1.

Aiken and just are installed and version-checked.

Docker Desktop's Linux engine is running.

The native Yaci DevKit CLI reports Windows as unsupported.

The registered Ubuntu WSL distributions currently fail to start because their expected virtual disks are missing.

Yaci integration testing is therefore not yet established. Do not report it as available or passing until verified.

Do not reset or delete WSL distributions or Docker storage without explicit approval.

The system drive has limited free space. Evaluate storage requirements before installing additional development infrastructure.

## Delivery priorities

The recommended order is:

1. Correct protocol architecture.
2. Secure Aiken validator.
3. Working MeshJS transactions.
4. Wallet-connected MVP.
5. Verified devnet integration.
6. Hackathon demonstration.

A small, complete and secure protocol is preferable to a large collection of unfinished features.
