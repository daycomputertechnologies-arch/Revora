# OpenCode Instructions — REVORA

## 1. Project identity

REVORA is revenue distribution infrastructure on Cardano.

Tagline: Every agreement. Every payment. Transparently on-chain.

The objective is a secure, demonstrable Cardano hackathon MVP. Do not expand the project into a generic DeFi platform or investment marketplace.

## 2. Read before doing any work

At the beginning of a task, read:

1. `AGENTS.md`
2. `spec/revora.md`
3. `docs/DEVELOPMENT_ROADMAP.md`
4. The relevant source files.
5. The relevant Cardano Foundation skill in `.agents/skills/`.

Read the skill's complete `SKILL.md` and any relevant bundled references before performing specialized Cardano work.

Useful skills include:

- `explain-eutxo`
- `write-validator`
- `review-contract`
- `build-transaction`
- `debug-transaction`
- `connect-wallet`
- `setup-devnet`
- `optimize-validator`
- `query-chain`
- `suggest-tooling`

Skills are guidance. Repository rules and the approved REVORA specification remain authoritative.

## 3. First assignment: architecture review only

Do not immediately write or modify application code.

First inspect the scaffold and prepare a technical architecture proposal.

The proposal must address:

1. Agreement identification and uniqueness.
2. Agreement datum and state representation.
3. Funding transactions.
4. Participant allocation representation.
5. Distribution and claim transactions.
6. Double-claim protection.
7. Concurrent claims and UTxO contention.
8. Rounding and remaining funds.
9. Cancellation and unclaimed funds.
10. Transaction construction and confirmation.
11. Unit and integration testing.

Compare at least three approaches:

- Shared agreement UTxO.
- Independent participant entitlement UTxOs.
- Batched distribution.

For each, explain security, concurrency, transaction complexity, fees, scalability and implementation effort.

Recommend an approach and explain why it is appropriate for this MVP.

List unresolved decisions and ask for approval before implementing the validator.

Do not silently choose a protocol model.

## 4. Cardano security rules

- Use integer basis points for allocations.
- 10,000 basis points represents 100%.
- Never use floating-point arithmetic for monetary calculations.
- Use integer lovelace for ADA.
- Explicitly handle division remainders.
- Prevent over-distribution.
- Prevent duplicate claims.
- Enforce authorization on-chain.
- Validate all relevant inputs, outputs, datums and asset quantities.
- Account for minimum ADA and transaction fees.
- Consider transaction conflicts and UTxO contention.
- Never trust off-chain validation as a replacement for validator checks.
- Never assume that a submitted transaction is confirmed.
- Do not claim security properties without corresponding tests.

Every protocol invariant must have relevant tests.

## 5. Preserve the cardano-init architecture

Follow `AGENTS.md`.

In particular:

- Aiken generates `blueprint/plutus.json`.
- The Blueprint is the contract interface for off-chain consumers.
- Off-chain code must not reach into on-chain source files for validator details.
- Consumers must handle a missing Blueprint gracefully.
- Root `.env` is the shared connection configuration seam.
- Components remain independently buildable and testable.
- Components communicate through the Blueprint and documented environment configuration.
- Do not introduce unnecessary direct dependencies between components.
- Keep each component's build, test and clean tasks.
- Do not invent a root `dev` task.

Do not remove the ContractsLibrary Settings example until its use or removal has been evaluated.

The gift-card example is scaffold code, not REVORA business logic.

## 6. Implementation discipline

- Inspect existing code before editing.
- Prefer small, focused changes.
- Do not replace whole files unnecessarily.
- Do not delete working scaffold infrastructure without justification.
- Avoid unnecessary dependencies.
- Check installed package versions and their actual TypeScript declarations before using APIs.
- Do not invent MeshJS, Aiken or ContractsLibrary APIs.
- Keep TypeScript types explicit.
- Handle errors and transaction failures.
- Keep application logic separate from transaction construction where practical.
- Update the protocol specification whenever implementation changes an agreed protocol rule.
- Add tests with every meaningful implementation change.

Do not claim a feature is implemented merely because a placeholder or interface exists.

## 7. Wallet and secrets

- Never request a user's seed phrase.
- Never print, log or commit wallet secrets.
- Never expose environment variable values in diagnostic output.
- Use throwaway test wallets for automated tests.
- Use test funds only during development.
- Validate the selected Cardano network.
- Require wallet authorization for user-controlled transactions.
- Never sign user transactions without explicit authorization.

The private `off-chain/.env` file must remain ignored by Git.

Do not modify root `.env` values without explaining the reason and checking that no secrets are exposed.

## 8. Testing and verification

After changes, run the most relevant available checks.

Use the existing project commands where possible:

- `just build-on-chain`
- `just test-on-chain`
- `just build-off-chain`
- `just test-off-chain`
- `just test-integration`
- `just build`
- `just test`

Report exactly which commands were run and their actual results.

Distinguish:

- Passed.
- Failed.
- Not run.
- Skipped because a dependency or devnet was unavailable.

Never report a skipped integration test as a successful integration test.

Do not claim that a validator works on-chain solely because it compiles.

## 9. Windows development environment

The project is located at:

`D:\Revora\revora`

The development environment is Windows PowerShell 5.1.

Installed tools include:

- Node.js 26.13.1
- npm 10.9.9
- Git 2.56.0
- Aiken 1.1.24
- just 1.59.0
- Docker Desktop with Linux engine

The native Yaci DevKit CLI currently reports that Windows is unsupported.

The registered Ubuntu WSL distributions currently fail to start because their expected `ext4.vhdx` files are missing.

Do not unregister, reset, delete, move or modify WSL distributions or Docker storage without explicit approval.

Do not assume that Yaci integration testing is available. Investigate supported alternatives before recommending installations, especially because the system drive has limited free space.

Prefer commands compatible with Windows PowerShell 5.1 when giving instructions to the user.

Give commands in small, verifiable stages. Do not provide a large sequence that depends on unverified intermediate results.

## 10. Git discipline

- Inspect `git status` before making changes.
- Never discard uncommitted user work.
- Do not force-push.
- Do not rewrite shared Git history.
- Do not commit without the user's approval.
- Keep local skill links out of Git.
- Do not commit secrets, build artifacts or local dependencies.

## 11. User interaction

The user prefers concise, practical, step-by-step instructions.

When a task requires PowerShell:

1. Explain the immediate objective briefly.
2. Provide one manageable command or stage.
3. Tell the user what output to expect.
4. Wait for the result before proceeding when the next step depends on it.

Do not overwhelm the user with multiple unverified stages.

Ask only necessary questions. For protocol decisions, explain the consequences before requesting approval.

## 12. Truthfulness and delivery

Never fabricate:

- Build or test results.
- Transaction hashes.
- Confirmation status.
- Wallet compatibility.
- Security audits.
- Hackathon compliance.
- Deployment status.

Clearly identify assumptions and incomplete work.

Prioritize a small, correct, demonstrable MVP over a broad collection of unfinished features.
