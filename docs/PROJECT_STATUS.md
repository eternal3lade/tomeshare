# Project Status

Phase 0 — Technical Foundation and End-to-End PoC. Branch: `phase0-technical-foundation`.

## Environment audit (verified 2026-12-17, live host)

| Item                       | Finding                                                                                                                                                          |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Host                       | Windows 11 workstation (this machine)                                                                                                                            |
| Foundry VTT                | 14.371 stable (`C:/Program Files/Foundry Virtual Tabletop`)                                                                                                      |
| dnd5e system               | 6.1.2 (compat min 14.367, verified 14) ✓ target versions match spec                                                                                              |
| Worlds                     | `felgrim`, `spensers-game`, `trials-of-saruman` — all production; **no isolated dev world exists yet** (P02 will create `tomeshare-dev`)                         |
| Node / package manager     | Node v26.12.1, pnpm 12.29.0, npm 12.0.2                                                                                                                          |
| Repo                       | `eternal3lade/tomeshare` (private), gh CLI OAuth auth configured                                                                                                 |
| **LOTR Core Rulebook PDF** | **NOT FOUND on this machine.** Downloads/Documents/Drives D–E–F and >30MB sweep across user profile: no match. ⚠️ BLOCKER for P01 — awaiting location from user. |

## Milestones

| ID      | Status      | Evidence                                      |
| ------- | ----------- | --------------------------------------------- |
| P00     | in progress | monorepo scaffold, CI, policies (this commit) |
| P01     | blocked     | needs source PDF location                     |
| P02     | not started | —                                             |
| P03–P06 | not started | —                                             |

## Acceptance criteria tracker

See ROADMAP.md → exit criteria. All unchecked.
