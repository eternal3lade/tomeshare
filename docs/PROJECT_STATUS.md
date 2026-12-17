# Project Status

Phase 0 — Technical Foundation and End-to-End PoC. Branch: `phase0-technical-foundation`.

## Environment audit (verified 2026-12-17, live host)

| Item                       | Finding                                                                                                                                                                                                                                                           |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Host                       | Windows 11 workstation (this machine)                                                                                                                                                                                                                             |
| Foundry VTT                | 14.371 stable (`C:/Program Files/Foundry Virtual Tabletop`)                                                                                                                                                                                                       |
| dnd5e system               | 6.1.2 (compat min 14.367, verified 14) ✓ target versions match spec                                                                                                                                                                                               |
| Worlds                     | `felgrim`, `spensers-game`, `trials-of-saruman` — all production. Isolated dev world `tomeshare-dev` created and verified (P02)                                                                                                                                   |
| Node / package manager     | Node v26.12.1, pnpm 12.29.0, npm 12.0.2                                                                                                                                                                                                                           |
| Repo                       | `eternal3lade/tomeshare` (private), gh CLI OAuth auth configured                                                                                                                                                                                                  |
| **LOTR Core Rulebook PDF** | FOUND: `C:/Users/Spenser/Downloads/Telegram Desktop/The Lord of the Rings Roleplaying - Core Rulebook.pdf` (35.1 MB, PDF-1.7, no /Encrypt marker, page count TBD by PDF.js). Companion PDFs present in same folder (Moria, Tales from Eriador, …). P01 unblocked. |

## Milestones

| ID      | Status                                          | Evidence                                                                                                                                                                                                                                                                                                                            |
| ------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P00     | **DONE**                                        | branch `phase0-technical-foundation` pushed; CI run 50071442237 green (lint+format+typecheck+tests, synthetic only); all 9 docs committed                                                                                                                                                                                           |
| P01     | **DONE**                                        | Layout analyzer `packages/pdf/layout.mjs` + `docs/P01_LAYOUT_REPORT.md`. Full-book run: 240 pp, 181/242 halves two-column, 6,674 paragraphs / 577,866 chars reconstructed w/ dehyphenation; running heads detected; PDF.js v6 verdict: sufficient for P0–P1. Artifacts local-only in `TomeShare-workspace/diagnostics/layout-full/` |
| P02     | **DONE** (see `docs/P02_FOUNDRY_API_REPORT.md`) | isolated world `tomeshare-dev`; live CDP probes verified pack create/importDocument/getDocument round-trip; dev world left clean                                                                                                                                                                                                    |
| P03     | **DONE** (see `docs/P03_SCHEMA_REPORT.md`)      | zod v1 schema in `packages/schema`, stable IDs in `packages/core`; `pnpm test` 21/21 green (unit), lint/format/typecheck green; CI green                                                                                                                                                                                            |     |
| P04     | **DONE** (see `docs/P04_PROFILE_REPORT.md`)     | LOTR Core common-virtues profile; real-book run: 6/6 detected, 3 exported schema-valid w/ stable ids (local workspace only); CI 29/29                                                                                                                                                                                               |
| P05–P06 | not started                                     | —                                                                                                                                                                                                                                                                                                                                   |

## Acceptance criteria tracker

See ROADMAP.md → exit criteria. All unchecked.
