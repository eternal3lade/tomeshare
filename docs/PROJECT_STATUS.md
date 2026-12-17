# Project Status

Phase 0 — Technical Foundation and End-to-End PoC. Branch: `phase0-technical-foundation`.

## Environment audit (verified 2026-12-17, live host)

| Item                       | Finding                                                                                                                                                                                                                                                           |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Host                       | Windows 11 workstation (this machine)                                                                                                                                                                                                                             |
| Foundry VTT                | 14.371 stable (`C:/Program Files/Foundry Virtual Tabletop`)                                                                                                                                                                                                       |
| dnd5e system               | 6.1.2 (compat min 14.367, verified 14) ✓ target versions match spec                                                                                                                                                                                               |
| Worlds                     | `felgrim`, `spensers-game`, `trials-of-saruman` — all production; **no isolated dev world exists yet** (P02 will create `tomeshare-dev`)                                                                                                                          |
| Node / package manager     | Node v26.12.1, pnpm 12.29.0, npm 12.0.2                                                                                                                                                                                                                           |
| Repo                       | `eternal3lade/tomeshare` (private), gh CLI OAuth auth configured                                                                                                                                                                                                  |
| **LOTR Core Rulebook PDF** | FOUND: `C:/Users/Spenser/Downloads/Telegram Desktop/The Lord of the Rings Roleplaying - Core Rulebook.pdf` (35.1 MB, PDF-1.7, no /Encrypt marker, page count TBD by PDF.js). Companion PDFs present in same folder (Moria, Tales from Eriador, …). P01 unblocked. |

## Milestones

| ID      | Status      | Evidence                                                                                                                                                                                                                 |
| ------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P00     | **DONE**    | branch `phase0-technical-foundation` pushed; CI run 50071442237 green (lint+format+typecheck+tests, synthetic only); all 9 docs committed                                                                                |
| P01     | started     | v0 fingerprint (local `core-rulebook-v0.json`): 240 pp, 234 embedded text; portrait + **spread** geometry (splitting required); 203 pp hyphenated line-ends; ligatures Unicode-safe; unencrypted. PDF.js v6 holds so far |
| P02     | not started | —                                                                                                                                                                                                                        |
| P03–P06 | not started | —                                                                                                                                                                                                                        |

## Acceptance criteria tracker

See ROADMAP.md → exit criteria. All unchecked.
