# REVORA protocol specifications

This directory contains the human-readable specifications for REVORA.

The specifications describe intended protocol behavior, security requirements, actors, assets, validators, transactions and invariants.

The specification is the reference against which implementation decisions and code changes must be reviewed.

## Conventions

- Read the relevant specification before changing validators or transaction logic.
- Update the specification in the same change as any approved protocol change.
- Document unresolved design decisions explicitly.
- Never silently resolve a disagreement between the specification and implementation.
- Keep monetary calculations in integer units.
- Document security invariants and their corresponding tests.

## Documents

- [revora.md](revora.md) — primary REVORA protocol specification. Describes the MVP, approved allocation and claim-window rules, security requirements, UTxO architecture and resolved sweep choices.
- [../docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md) — REVORA architecture; records the approved Option A outcome, full-outstanding payment rule, MVP policy defaults, core UTxO architecture and resolved sweep choices.
- [giftcard.md](giftcard.md) — original cardano-init gift-card worked example. Retained as a scaffold reference only; it is not REVORA business logic.
