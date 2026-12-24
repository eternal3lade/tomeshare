# P20 Release-Candidate Acceptance Report — TomeShare v0.3.0-rc.1

Date: 2026-12-22
Pinned commit: `01dc1fc`
Operator: Grond (autonomous, with Spenser for manual seats)

## Gate verdict: **PASS** (all legs)

## 1. Determinism proof — PASS

- Command: `node tools/p20-proof.mjs` (foreground), run dir `p20-proof-TPALSG`
- Result: exit 0, `deterministic: true`, **gaps: 0**, unexpected: 0, frozen inventory matches 79/79
- 669 entries extracted twice, identical hashes (666 base + 3 run-in heading virtues:
  Keen Weapons, Tough as Old Tree-Roots, Bree-pony)
- Frozen-inventory name artifacts (2 cultures) resolved via declared strict aliases
  in `tools/p08-frozen-1-aliases.json` (validated against kind/tag; frozen inventory itself unedited)

## 2. Coverage — PASS

- Consolidated report: `docs/P20_COVERAGE_FINAL.md`
- Source PDF: "The Lord of the Rings Roleplaying — Core Rulebook" (240 pp), hash-pinned copy
  in `F:/Projects/TomeShare-workspace/sources/`

## 3. Code quality — PASS

- `pnpm build && pnpm test`: **558/558** passing (incl. 7 new inline-run-in-heading tests,
  alias-validation tests, pack-naming/folder tests, picker test asserting no Server-bundles button)

## 4. Clean-install run (world `ts-rc-clean`, dnd5e 6.1.2, Foundry v14 build 371) — PASS

Deployed module files SHA-256 identical to `apps/foundry-module/dist/` before the run
(main.js `4ed24dc6…`, pdf.js `27e4d476…`).

Driven through the real GM UI (settings sidebar button → import dialog →
OS file input via CDP `DOM.setFileInputFiles` → Import PDF → review → Import into world):

| Step                              | Result                                                                                                                                    |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Pass 1 (empty world)              | dry run Create 728 → **Created 728 · Updated 0 · Skipped 0**                                                                              |
| Packs                             | `world.tomeshare-lord-of-the-rings-roleplaying-core-rulebook` (items 330), `-journalentry` (349), `-actor` (27), `-rolltable` (22) = 728  |
| Folder                            | all 4 packs in Compendium folder "The Lord of the Rings Roleplaying Core Rulebook", color `#1b5e20`                                       |
| Pass 2 (same PDF)                 | dry run **Create 0 · Update 0 · Unchanged 728** → applied **Created 0 · Updated 0 · Skipped 728**                                         |
| Full app restart + world relaunch | live rejoin re-read all pack indices: **728/728 document `_id`s identical** (sorted set equality per pack); folder name/type/color intact |

Pre/post-restart ID snapshot (728 IDs): kept out of repo at
`C:/Users/Spenser/foundry-comp-work/snapshot_pass1.json` (SHA-256
`82d1f455c2605c153e4ab3eb1121e6df88106bddfd59a8daff7eba54e73b3e60`).

Note: LevelDB `.ldb` stores are snappy-compressed after restart compaction; byte-substring
verification is inconclusive by design — the authoritative check is the live `getIndex`
comparison above.

## 5. Release package — COMPLETE

Output dir (outside repo): `F:/Projects/TomeShare-release/tomeshare-rc-01dc1fc.zip/`

| Artifact                                                                                                 | SHA-256                                                            |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `tomeshare-import-0.3.0-rc.1.zip` (Foundry module, 8 files incl. INSTALL.md, DEPENDENCIES.txt, licenses) | `afc76190982188835fd3dae17b9a9a346e25bc7f5656d8d8ec5c22a9ef30453c` |
| `tomeshare-cli-0.3.0-rc.1-win32-x64.zip` (offline CLI, 23 files incl. native canvas runtime, licenses)   | `236e31c8e6de5eabad92aaff17adbc979f4500907926caf55d1a12b35b9127c1` |

License inventory enforced by `tools/package-rc.py` (name/license must match per bundled
dependency; pdfjs-dist Apache-2.0, zod MIT, @napi-rs/canvas MIT + native sibling).

## Known non-gate items

- Extraction entry count in the review dialog ("668 entries checked") counts document-
  producing entries; the proof's 669 includes non-document entries. Expected, not a gap.
- `join` flow: only one client can hold the `Gamemaster` identity at a time — automation
  needs the GM seat free (or a second GM user account).
