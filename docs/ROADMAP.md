# Roadmap

## Phase 0 (complete): Technical foundation + end-to-end proof of concept

- P00 repository/monorepo/CI/policies — complete
- P01 PDF extraction investigation on the real LOTR Core Rulebook (local diagnostics only)
- P02 Foundry compatibility investigation in isolated `tomeshare-dev` world (feats, species, classes, subclasses, advancement, equipment, NPC, compendium, journal APIs — v14 + dnd5e 6.1.2 only)
- P03 versioned intermediate schema (zod)
- P04 LOTR Core extraction profile — 3 virtues end-to-end
- P05 minimal Foundry module UI + import → compendium, duplicate-safe, persistence-verified
- P06 complex content: 1 heroic culture (+ features/relationships), 1 adversary (stats/traits/attacks)
- P07 import integrity and revision management before Phase 1
- Exit criteria: see the milestone evidence in PROJECT_STATUS.md and PHASE0_AUDIT.md.

## Phase 1 (planned, post-PoC)

[Phase 1 execution plan](PHASE1_PLAN.md) — P08–P20, proposed; implementation not started.

- P08–P10: independent book inventory, schema and identity compatibility, clean end-to-end import.
- P11–P16: layout fidelity, character options, progression, equipment, actors, reference journals, tables and links.
- P17–P19: streaming and recovery, GM review, local icons and translation hooks.
- P20: full-book reconciliation, restart and upgrade tests, content-free release candidate.

## Phase 2 (planned)

Additional systems (system-agnostic engine → new profiles/adapters), additional books, adventure import, guided character creation.

## Explicitly out of scope for now

Payments, subscriptions, licensing enforcement UI, online services, cloud sync, AI-assisted extraction (may return later as an optional, user-triggered aid — never mandatory).
