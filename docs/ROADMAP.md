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

## Phase 1 (complete)

[Phase 1 execution plan](PHASE1_PLAN.md) — P08–P20. See [acceptance evidence](P20_ACCEPTANCE.md).

- P08–P10: independent book inventory, schema and identity compatibility, clean end-to-end import.
- P11–P16: layout fidelity, character options, progression, equipment, actors, reference journals, tables and links.
- P17–P19: streaming and recovery, GM review, local icons and translation hooks.
- P20: full-book reconciliation, restart and upgrade tests, content-free release candidate.

## Phase 2 — Character Creator and public beta (P21–P29)

Only the guided wizard is planned for $3 USD/month. Target one GM membership per table, no player accounts. Import, library, manual creation, native advancement, existing characters and gameplay stay free. No uploads or network dependency for extraction. Patreon setup steps 1–4 reported complete; awaiting Foundry's reply. Keep development unlocked.

- **P21 — Separate free core and wizard.** Build and boot without wizard sources; preserve saved flags, importer, shared enrichers, advancement details and standalone automation. Verify normal development still registers both sheet entry points. No reimport or membership service.
- **P22 — Cohesive wizard.** Persistent steps and live summary; source labels, search, nested details, required picks, backtracking, save/resume and final review. Stage choices where native advancement allows; prove changing or resuming a choice never duplicates grants.
- **P23 — Accuracy audit.** Compare complete builds against manually calculated references: abilities, culture, languages, calling, backgrounds, skills, features, styles, equipment, attacks, AC, HP and advancement. Reopen and verify persistence and idempotency.
- **P24 — Multiplayer.** Test separate GM and simultaneous player sessions, ownership, pack permissions, reconnect, world enablement and approved sources. Membership never grants document permissions.
- **P25 — Multi-book.** Merge compatible sources, identify duplicates and revisions, filter by book, honor prerequisites and GM restrictions; handle missing dependencies and newly imported books without wizard rewrites.
- **P26 — Free onboarding and settings.** Import, library, world settings, help and membership navigation. Show local book metadata, counts, packs, visibility, updates and reimport recommendations.
- **P27 — Access UI.** One guard for both launch controls. Simulate free, active, expired, offline grace, unavailable and unlocked development states in tests only. No production overrides. No startup ads.
- **P28 — Authentication (blocked).** Decision point recorded in [MONETIZATION_DECISION.md](MONETIZATION_DECISION.md): choose between Foundry Premium Content (native Patreon tier integration — awaiting Matt's fee answer), a self-hosted Patreon OAuth Worker (Plutonium-style, $0 infra at expected scale), or one-time keys (implies repricing). All backends sit behind one `isEntitled(user)` adapter; that seam is required regardless. Decide after Foundry confirms fees, installed-copy expiry, offline and table sharing. Prefer native integration if suitable; otherwise design separate opt-in verification. Test activation, renewal, unlink and expiry. Never interrupt play or invalidate actors.
- **P29 — Packaging and public beta.** Verify clean installs, upgrades, free-only and member distributions, cancellation and real member activation before opening sales. Publish install, support and privacy guidance.

Additional systems and adventure imports remain future work. Cloud sync and AI extraction are out of scope. See [project status](PROJECT_STATUS.md) for execution evidence.
