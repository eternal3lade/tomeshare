# Roadmap

## Phase 0 (current): Technical foundation + end-to-end proof of concept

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

Full-book extraction, all content types, streaming import for large books, image/icon handling strategy, translation hooks.

## Phase 2 (planned)

Additional systems (system-agnostic engine → new profiles/adapters), additional books, adventure import, guided character creation.

## Explicitly out of scope for now

Payments, subscriptions, licensing enforcement UI, online services, cloud sync, AI-assisted extraction (may return later as an optional, user-triggered aid — never mandatory).
