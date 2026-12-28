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

Only the guided wizard is planned for $3 USD/month. Target one GM membership per table, no player accounts. Import, library, manual creation, native advancement, existing characters and gameplay stay free. No uploads or network dependency for extraction. Patreon setup steps 1–4 reported complete; Option B selected: self-hosted Patreon OAuth, independent of Foundry billing. Keep development unlocked.

- **P21 — Separate free core and wizard.** Build and boot without wizard sources; preserve saved flags, importer, shared enrichers, advancement details and standalone automation. Verify normal development still registers both sheet entry points. No reimport or membership service.
- **P22 — Cohesive wizard.** Persistent steps and live summary; source labels, search, nested details, required picks, backtracking, save/resume and final review. Stage choices where native advancement allows; prove changing or resuming a choice never duplicates grants.
- **P23 — Accuracy audit.** Compare complete builds against manually calculated references: abilities, culture, languages, calling, backgrounds, skills, features, styles, equipment, attacks, AC, HP and advancement. Reopen and verify persistence and idempotency.
- **P24 — Multiplayer.** Test separate GM and simultaneous player sessions, ownership, pack permissions, reconnect, world enablement and approved sources. Membership never grants document permissions.
- **P25 — Multi-book.** Merge compatible sources, identify duplicates and revisions, filter by book, honor prerequisites and GM restrictions; handle missing dependencies and newly imported books without wizard rewrites.
- **P26 — Free onboarding and settings.** Import, library, world settings, help and membership navigation. Show local book metadata, counts, packs, visibility, updates and reimport recommendations.
- **P27 — Access UI.** One guard for both launch controls. Simulate free, active, expired, offline grace, unavailable and unlocked development states in tests only. No production overrides. No startup ads.
- **P28 — Authentication (Option B, live acceptance passed 2026-12-28; real Patreon expiry deferred).** [Self-hosted Patreon OAuth](MONETIZATION_DECISION.md). Before [live acceptance](DEPLOYMENT.md), verify the complete first-time GM flow against the Worker, not just isolated components:
  - [x] Poll using the Worker-issued `/start` poll token instead of generating a second token in the browser.
  - [x] Allow an unlinked GM to start sign-in without an existing admin credential; retain the linked-table management guard.
  - [x] Remove the browser-supplied `x-ts-origin` header and test CORS preflight plus POST from allowed and disallowed origins. Keep origin forwarding internal to the Worker.
  - [ ] Deploy the Worker and verify real Patreon sign-in from Foundry. Local client → Worker → SQLite tests mock Patreon and receipt signing (826 tests passed across 82 files overall).
- **P29 — Packaging and public beta.** Verify clean installs, upgrades, free-only and member distributions, cancellation and real member activation before opening sales. Publish install, support and privacy guidance.

## Phase 3 — UI consolidation and native rules (P30–P31, requested 2026-12-26)

- **P30 — Single TomeShare button (passed in-world, 2026-12-26; see PROJECT_STATUS.md).** Merge the TomeShare Import and TomeShare Library toolbar buttons into one TomeShare button; the dialog carries tabs for each former entry point (import, bundle list, library, settings as relevant). Keep existing handlers behind the tabs; no behavior change in the pipelines.
- **P31 — Native LOTR5e integration (passed in-world, 2026-12-27; see PROJECT_STATUS.md).** [Determination complete](LOTR5E_DETERMINATION.md) for installed 0.8.0. Absorb the Lord of the Rings Roleplaying system module's functionality into our own system so no external module is required: determination pass enumerated the surface (no dice-pool automation; config deltas, sheet play controls, Pipe tool, terminology); native implementation shipped opt-in per world behind `nativeLotr`; GM acceptance repeated with the external module disabled (rc.25): settings, Creator grants, Pipe and legacy sheet edits verified.

Additional systems and adventure imports remain future work. Cloud sync and AI extraction are out of scope. See [project status](PROJECT_STATUS.md) for execution evidence.
