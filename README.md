# REVORA

**Revenue sharing that settles itself.** Shared revenue agreements on Cardano.

**Live app:** https://revora-sigma-eight.vercel.app
**Demo video (2:05):** https://www.youtube.com/watch?v=WDPaWVfpncU
**Preprod transaction:** https://preprod.cardanoscan.io/transaction/d5cf2de46b937bc74f3d627e1d10b67b725c2c63735fa0835288f406ee2238fe

REVORA lets a business create one on-chain revenue-sharing agreement, fund it over time, and let each participant claim their exact share. The agreement lives in one script UTxO with a one-shot NFT and an inline datum. The validator enforces the allocation schedule, claim window, authorization and accounting on every spend.

Built for the **Cardano DevX Hackathon 2026**. This is testnet software. It has not been audited and should not hold real funds.

## Problem

Revenue splits usually live in a spreadsheet, a bank account, or a multisig. Participants have to trust the operator to calculate shares correctly, and the operator has to trust that no one edits the sheet. Reconciliation is manual and disputes are expensive.

REVORA moves the agreement itself on-chain:

- One agreement is one UTxO.
- Allocations are fixed in the datum in basis points.
- Funding, distribution, claims, cancellation and sweep are explicit transactions.
- Every payment updates `paid` in the same shared state.
- Anyone can read the agreement and verify a payment on-chain.

## What works

- Create an agreement with 1 to 20 participants and allocations totalling exactly 10,000 bps.
- Bind the agreement to a one-shot NFT derived from a seed UTxO.
- Fund the agreement before claims open.
- Distribute to one or many participants in a single transaction.
- Let each participant claim their own share.
- Cancel before claims start; the NFT is burned and the state returns to the creator.
- Sweep after expiry; the NFT is burned, unclaimed amounts and the reserve go to the creator.
- Read agreement state from chain in the browser and verify every payment.

## Preprod deployment

One agreement was created in the app on **14 December 2026**. Every value below is from the chain.

| Field | Value |
|---|---|
| Network | Cardano preprod |
| Seed UTxO | `ad3039738ea6998287f269ac9a2512d4af17d3dfbd01d435caaf93959934cdf6#0` |
| Creation transaction | [`d5cf2de46b937bc74f3d627e1d10b67b725c2c63735fa0835288f406ee2238fe`](https://preprod.cardanoscan.io/transaction/d5cf2de46b937bc74f3d627e1d10b67b725c2c63735fa0835288f406ee2238fe) |
| State UTxO | `d5cf2de46b937bc74f3d627e1d10b67b725c2c63735fa0835288f406ee2238fe#0` |
| Script address | [`addr_test1wzjlwjg5emwzx099g6d0ruhdqez3tem7mjvtqflt3vmk5lgk6tx0e`](https://preprod.cardanoscan.io/address/addr_test1wzjlwjg5emwzx099g6d0ruhdqez3tem7mjvtqflt3vmk5lgk6tx0e) |
| NFT policy ID | `8ab043478f9655e4ee1057d70138758d61453b011037f16e9a69f91a` |
| Asset name | `REVORA_AGREEMENT` (`5245564f52415f41475245454d454e54`) |
| State | Active, 3.00 ADA, 1 participant at 100% |
| Claim window | 21 Dec 2026, 1:38 PM to 20 Jan 2027, 1:38 PM |
| Transaction size / fee | 2,976 bytes / 0.314152 ADA |

REVORA is parameterized per agreement. The spend validator is keyed by `(seed UTxO, asset name)`; the one-shot mint policy also commits to the spend script hash. A different agreement gets a different address and policy. There is no shared global contract address or registry.

The address and policy above are reproduced by `RevoraContract.getScripts({ txHash: "ad3039738ea6998287f269ac9a2512d4af17d3dfbd01d435caaf93959934cdf6", outputIndex: 0 })` using the current blueprint.

## Architecture

```text
revora/
├── on-chain/          Aiken validators and tests
├── off-chain/         MeshJS transaction builders and CLI
├── frontend/          Vite + TypeScript browser app
├── blueprint/         CIP-57 Plutus blueprint consumed by off-chain
├── devnet/            Yaci DevKit integration test
├── spec/              Protocol specification
├── docs/              Architecture, review, demo script
├── Justfile           Root build/test orchestration
└── vercel.json        Static frontend deploy + Koios same-origin proxy
```

### Components

- **On-chain.** Two Aiken validators: `agreement` (spend) and `agreement_mint` (one-shot mint). The mint validator binds the datum policy and asset name, checks allocations, requires the minimum claim window, requires `deposited == 0`, and locks the NFT at the canonical script address.
- **Off-chain.** `off-chain/src/revora.ts` derives scripts, builds datum and redeemers, and builds every lifecycle transaction with MeshJS. It is browser-safe and shared with the frontend.
- **Frontend.** A Vite app with create, fund, distribute, claim, cancel and sweep flows, a browser-saved agreement list, on-chain state reads, and separate build/sign/submit/confirm states.
- **Provider.** Koios is proxied same-origin through `/api/koios/<network>` on Vercel, so no API token reaches the browser. A Demeter / Blockfrost-compatible endpoint can be used instead with `CHAIN_PROVIDER=demeter`.

## Lifecycle

| Action | Who | When | Effect |
|---|---|---|---|
| Create | Creator | Any time | Mints the one-shot NFT, locks the datum and reserve |
| Fund | Creator | Before claim start | Adds lovelace; `deposited` increases |
| Distribute | Creator | Inside claim window | Pays selected participants; updates `paid` |
| Claim | Participant | Inside claim window | Pays one participant's outstanding share |
| Cancel | Creator | Before claim start | Burns the NFT and returns the state to the creator |
| Sweep | Anyone | After claim expiry | Burns the NFT; unclaimed amounts and reserve go to the creator |

## Security review

`docs/ARCHITECTURE_REVIEW.md` records the review. The critical and high findings were fixed and covered by regression tests:

- **C1:** unselected participants could have `paid` value rewritten. The successor list is now rebuilt from the input datum.
- **C2:** two agreements could be spent in one transaction. The validator now requires exactly one agreement input.
- **H1:** sweep did not bind the input value to the state value. Sweep now requires the input lovelace to equal the state value.
- **H2:** mint accepted an initial deposit. Mint now requires `deposited == 0` and rejects negative deposits.

The validator also refuses duplicate participant outputs, multiple state outputs, funding after claim start, funding without the creator, invalid allocations, a wrong datum policy and a short claim window. Each case has a named test in `on-chain/validators/revora_validator.ak`.

See `docs/ARCHITECTURE_REVIEW.md` for the full findings, including the documented canonical-NFT limitation.

## Tests

| Check | Command | Result |
|---|---|---|
| On-chain checks | `aiken check` in `on-chain/` | 37 passed, 0 failed, 0 warnings |
| On-chain build | `aiken build` in `on-chain/` | 0 errors; writes the CIP-57 blueprint |
| Off-chain tests | `just test-off-chain` | 34 passed, 2 devnet tests skipped without `INDEXER_URL` |
| Frontend tests | `npm test` in `frontend/` | 40 passed |
| Devnet integration | `just test-integration` | Runs when Yaci DevKit is available; otherwise skips |

`just test` runs the on-chain build, the on-chain checks, the off-chain suite and the devnet smoke test. The two off-chain integration tests need a live Yaci devnet; without one they skip. Yaci DevKit does not support Windows, so the devnet step skips there and runs on Linux or macOS.

## Run it locally

### Requirements

- Aiken
- Node.js 22 or newer
- `just`
- Docker and Yaci DevKit for devnet integration only

### Build and test

```bash
just build
just test
```

### Frontend

```bash
cd frontend
npm install
npm run dev
```

`npm run build` builds the off-chain package first, typechecks the frontend and produces `frontend/dist`.

### Provider configuration

Copy `.env.example` to `.env` and set the network. The default is Koios through the same-origin proxy on Vercel.

```dotenv
CARDANO_NETWORK=preprod

# Default: Koios via /api/koios proxy
CHAIN_PROVIDER=koios

# Optional: Demeter / Blockfrost-compatible endpoint
# CHAIN_PROVIDER=demeter
# BLOCKFROST_URL=https://cardano-preprod.blockfrost-m1.dmtr.host/api/v0
# BLOCKFROST_PROJECT_ID=your-token
```

Vite exposes `VITE_` and configured `envPrefix` values to the browser. A provider token baked into a client bundle is visible to users. For a public deployment, prefer the Koios proxy or a restricted token, and rotate any exposed token.

### Devnet

```bash
just -f devnet/Justfile dev
```

This starts a persistent Yaci devnet and writes `INDEXER_URL` into `.env`. Run `just test-integration` for the throwaway version.

## Scope and limits

- Testnet software. Not audited. Do not use real funds.
- Each agreement has its own address and policy. The app keeps a saved list in the browser and reads each agreement from its seed UTxO. There is no global registry or indexer.
- The optional metadata hash is recorded in the datum, but the validator does not check its length.
- Base addresses with a stake credential only. Script, enterprise, pointer and Byron addresses are out of scope.
- Claim windows are at least 30 days, participants are capped at 20, and allocations must total exactly 10,000 basis points.
- The script is immutable. A new agreement gets a new address and policy; there is no upgrade path.
- Payments update the shared state UTxO. The protocol never takes custody.
- Stray ADA sent to a script address without the NFT is not agreement state and has no recovery path.

This is not a general-purpose DeFi platform or an investment marketplace. Any real-world tokenized revenue right requires legal review before launch.

## Hackathon

- Event: Cardano DevX Hackathon 2026
- Team: Day Computer Technologies
- Repository: https://github.com/daycomputertechnologies-arch/Revora
- Demo video: https://www.youtube.com/watch?v=WDPaWVfpncU
- Live app: https://revora-sigma-eight.vercel.app

The repository started from the `cardano-init` scaffold. The original gift-card example is retained as a scaffold reference and is not REVORA business logic.
