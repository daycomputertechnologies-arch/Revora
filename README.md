# REVORA

**Revenue Distribution Infrastructure on Cardano**

Every agreement. Every payment. Transparently on-chain.

REVORA is a Cardano protocol project exploring transparent, verifiable revenue distribution. It is designed to let businesses define revenue-sharing agreements, assign participant allocations, fund agreements and distribute payments under smart-contract rules.

The project is being developed for the Cardano DevX Hackathon 2026.

> **Development status:** MVP specification and core implementation are in progress. Sweep submission is permissionless and sweep burns the agreement NFT. Do not treat this repository as production-ready or use real funds.

## Project goals

The planned MVP is intended to support:

1. Connecting a Cardano wallet.
2. Creating a revenue-sharing agreement.
3. Adding participants and allocation percentages.
4. Validating that allocations total exactly 100%.
5. Funding an agreement.
6. Distributing funds according to approved on-chain rules.
7. Allowing participants to verify payment transactions on-chain.

The protocol will use integer arithmetic, with allocations represented in basis points (10,000 basis points = 100%). Monetary calculations must use integer lovelace, not floating-point values.

## Architecture

```text
revora/
├── Justfile                    # Root task orchestration
├── AGENTS.md                   # Project and AI-agent instructions
├── CLAUDE.md                   # Imports AGENTS.md
├── OPENCODE.md                 # OpenCode development instructions
├── on-chain/                   # Aiken smart contracts
├── off-chain/                  # MeshJS and TypeScript
├── devnet/                     # Yaci DevKit integration
├── blueprint/                  # CIP-57 Plutus blueprint
├── spec/                       # Protocol specifications
└── docs/                       # Development documentation
```

## Protocol specification

The primary protocol specification is:

- [REVORA protocol specification](spec/revora.md)

Read it before changing validators, transaction-building logic or protocol behavior.

The original cardano-init gift-card example is retained as a scaffold reference. It is not REVORA business logic.

## Development roadmap

See [Development Roadmap](docs/DEVELOPMENT_ROADMAP.md) for the planned implementation phases and acceptance criteria.

The first technical milestone is to review and approve the UTxO architecture, including protection against duplicate claims, concurrent withdrawals, rounding errors and over-distribution.

## Requirements

The project uses:

- Aiken for on-chain validators.
- MeshJS and TypeScript for off-chain transaction logic.
- Yaci DevKit for local Cardano devnet testing.
- Node.js and npm.
- `just` for project task orchestration.
- Docker for the local devnet environment.

Use the versions documented in the project development instructions and component configuration.

## Quick start

From the project root:

```bash
just build    # Build on-chain and off-chain components
just test     # Run the project test tasks
just clean    # Remove generated build artifacts
```

Individual tasks:

### On-chain

```bash
just build-on-chain
just test-on-chain
```

The Aiken build generates the CIP-57 blueprint at `blueprint/plutus.json`.

### Off-chain

```bash
just build-off-chain
just test-off-chain
```

The off-chain component consumes the generated blueprint. It should not reach into the on-chain source to obtain script bytes or parameters.

### Integration testing

```bash
just test-integration
```

This task uses the Yaci DevKit local devnet. Integration testing depends on a working devnet environment; a skipped test must not be reported as a successful integration test.

To inspect component-specific tasks:

```bash
just -f on-chain/Justfile --list
just -f off-chain/Justfile --list
just -f devnet/Justfile --list
```

## Network configuration

The shared `.env` file is the project's connection configuration seam.

The active Cardano network is controlled by:

```dotenv
CARDANO_NETWORK=preview
```

The scaffold supports `preview`, `preprod` and `mainnet` configuration. Public-network access may require a configured provider API key.

Never commit wallet seed phrases, private keys or other secrets. The off-chain wallet must be configured locally and must use test funds during development.

## Local devnet

The `devnet/` component is configured for Yaci DevKit, which provides a local Cardano development network and supporting services.

The intended development workflow is:

```bash
just -f devnet/Justfile dev
```

The devnet component writes connection settings to the shared `.env` file for off-chain use.

Windows users may need a supported Linux environment for the Yaci DevKit distribution. Check the development instructions before changing WSL or Docker storage configuration.

## Security principles

- Never request or store a user's wallet seed phrase.
- Never use real funds during development and testing.
- Validate allocations before creating an agreement.
- Prevent duplicate claims and over-distribution.
- Account for transaction fees, minimum ADA requirements and rounding.
- Treat transaction confirmation as distinct from transaction submission.
- Do not claim a payment succeeded until it is confirmed on-chain.
- Require security review before production deployment.

## Scope

The initial MVP focuses on transparent revenue-sharing agreements and verifiable payment distribution.

It is not intended to be a general-purpose DeFi platform or an investment marketplace. Any real-world tokenized revenue rights or investment offering requires appropriate legal review before launch.

## Hackathon project

Repository: https://github.com/daycomputertechnologies-arch/Revora
