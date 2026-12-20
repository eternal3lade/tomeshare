# P11 Report — reading order and text integrity

Date: 2026-12-20 (re-measured against the p13-p14 bundle) · Branch: `phase1-full-book` · Plan: [PHASE1_PLAN.md](PHASE1_PLAN.md) P11

P11 measures whether extraction claims the source flow completely, in order,
without text corruption. It is an audit gate, not a content phase: no book
prose is ever stored in this repository (see CONTENT_HANDLING_POLICY.md).

## Harness

- `packages/profiles/src/coverage.ts` — pure claim reconciliation:
  block-reference claims, exact-text claims, and normalized fuzzy claims;
  gap clusters grouped by layout class; text-integrity defect scan (glued
  words, broken hyphenation, doubled spaces, ligature artifacts). No book
  data in code. **Attribution semantics (this revision):** every claimed
  block gets exactly one owner entry — the first claimer in the
  deterministic claim order (entry id ascending, independent of input
  order). Blocks claimed by ≥3 distinct entries (`boilerplateMinEntries`,
  default 3) are classified as **shared boilerplate** (running headers,
  folios, repeated captions): measured separately, counted per entry only
  as `boilerplateRefs`, and excluded from entry attribution counts. Only
  exactly-two-entry collisions remain as `multiClaimed` conflicts, each
  already resolved to its owner. Report shape is `schemaVersion: 2`.
- `packages/profiles/tools/flow-coverage.mjs` — runs entries from a real
  run bundle against a real `flow.json` and writes `coverage-audit.json`
  to a directory **outside** the repository. Only numbers, ids, page
  ranges and font sizes leave the workspace.

## Exact commands (as run 2026-12-20)

```sh
pnpm build   # tsc -b; the tool imports packages/profiles/dist/coverage.js
node packages/profiles/tools/flow-coverage.mjs \
  "F:/Projects/TomeShare-workspace/extracts/p12/flow.json" \
  --entries "F:/Projects/TomeShare-workspace/runs/p13-p14-20261220/lotr-core-one-20261220" \
  --out "F:/Projects/TomeShare-workspace/diagnostics/p11-audit-p13p14"
```

Input bundle: the 2026-12-20 p13-p14 run `lotr-core-one-20261220`
(manifest + 10 chunk files, 220 entries). Note: the task brief named
`extracts/p13-p14/manifest.json`; no `extracts/p13-p14/` directory exists
in the workspace — the p13-p14 bundle lives under `runs/` as above, and
the flow falls back to `extracts/p12/flow.json` (no p13-p14 flow was
produced). Flow identity: sha256
`da2b09ca2b3df788de2504d4c97f59c7ab807547e53915be106fdd36b93ef251`,
240 pages, 2,835 blocks, 593,016 chars. Full machine-readable audit:
`diagnostics/p11-audit-p13p14/coverage-audit.json` (outside the repo).

## Measured results — 2026-12-20

Accounting invariant (verified): attributed 258 + boilerplate 137 +
unclaimed 2,440 = 2,835 blocks; 45,942 + 4,834 + 542,240 = 593,016 chars.

| metric                           | blocks                                 |   chars |
| -------------------------------- | -------------------------------------- | ------: |
| attributed claims (single-owner) | 258 (182 exact, 76 fuzzy, 0 block-ref) |  45,942 |
| shared boilerplate (≥3 claimers) | 137                                    |   4,834 |
| total claimed                    | 395                                    |  50,776 |
| unclaimed                        | 2,440                                  | 542,240 |

This reproduces the live audit recorded in PROJECT_STATUS (395 of 2,835
matched, 2,440 unmatched): its earlier “163 multi-claimed” figure decomposes
exactly into 137 boilerplate + 26 two-entry conflicts under the new rules.
The old P10-baseline figures in the previous version of this report
(249 claims, 248 multi-claimed) measured a different, pre-p13-p14 entry
set and are superseded.

### Single-owner attribution

Zero blocks are attributed to more than one entry; the deterministic order
makes the result reproducible (order-independence is a test). 26 residual
two-entry collisions are resolved (owner = first claimer) and listed with
both ids in the JSON — they are genuine overlaps to inspect in profiles,
not shared boilerplate.

### Shared boilerplate

137 blocks, fan-out histogram (claimers → blocks): 3→30, 4→17, 5→8, 6→27,
7→4, 8→3, 9→10, 10→1, 11→2, 12→3, 13→19, 14→1, 15→1, 16→3, 17→3, 18→2,
19→1, 26→1, 28→1. The high tail (32 blocks with ≥13 claimers, max 28) sits
on pages 29, 30, 33, 36, 39, 42, 44, 47, 50, 62, 66, 74, 104, 142, 144,
171, 187, 195, 198, 203 — repeated stat-line fragments and shared rule
headers, consistent with the contamination finding from the baseline run.
They are now excluded from entry attribution; short generic lines claim
nothing (the `minClaimChars` floor) and repeated lines attribute to nobody.

### Per-entry coverage

51 of 220 p13-p14 entries own ≥1 block; 169 own none (most are equipment
rows and table entries with no claimable flow prose; per-entry numbers for
all 220 are in the JSON). Top 5 by owned chars:

| entry id         | owned blocks | owned chars | boilerplate refs |
| ---------------- | -----------: | ----------: | ---------------: |
| b67f299f75cda480 |           30 |       5,702 |               29 |
| 6c1eed1705aa7f9d |           22 |       3,251 |               82 |
| 2683de21ba199afe |           16 |       3,028 |               53 |
| 2b06d89fe2df7d12 |           16 |       2,959 |               14 |
| d1fe503ea1000b8b |           16 |       2,494 |               71 |

### Unclaimed inventory by section (layout class)

| class                 | blocks |  chars | clusters |
| --------------------- | -----: | -----: | -------: |
| other (prose bodies)  |  1,772 | 470505 |      489 |
| sidebar               |    446 |  48784 |      193 |
| table-fragment        |    130 |   6078 |       58 |
| entry-spillover       |     89 |  16830 |       82 |
| running-header-footer |      3 |     43 |        3 |
| image-page-artifact   |      0 |      0 |        0 |

`other` is expected today: P04–P10 plus the p13/p14 passes only extract
cultures, adversaries, virtues, callings/crafts, equipment rows and one
synthetic table. The actionable signal remains in the narrow classes:

- **sidebar** — 446 blocks in 193 clusters: sidebar boxes inside extracted
  entries are the most likely source of missing traits or attacks.
- **entry-spillover** — 89 blocks in 82 clusters (up from the P10-era 69):
  more extracted entries now spill past column/page boundaries; these are
  the leading reading-order failure mode and grew with bundle coverage.
- **table-fragment** — table text outside the one synthetic table: input
  for P16 (reference tables), not P11.

Text-integrity defects inside claimed text: 4 broken-hyphenation sites in
2 entries (`96815898c1ccf6ab` pp. 59–61, 2 sites; `bf086e638ab28ad0`
pp. 39–41, 2 sites); 0 glued words, 0 doubled spaces, 0 ligature
artifacts.

## Caveats (honest)

- Match-based claiming is conservative: a block counts as claimed only if
  an entry's text contains it after normalization. Partial matches on the
  p13-p14 bundle are not a loss estimate for extraction quality, and
  fuzzy attribution can still assign a genuinely shared 2-entry line to
  the wrong one of the two owners (the 26 conflicts).
- The boilerplate threshold (≥3) is a heuristic; lines repeated in exactly
  2 entries remain in attribution.
- The flow used is the P12 layout pass (`extracts/p12/flow.json`) — no
  p13-p14 flow regeneration exists yet; block coordinates and page geometry
  predate the equipment-row work.
- 169 entries with zero owned blocks include entries whose content is
  tabular (no flow-prose claim is expected) as well as possible misses;
  the split is not yet measured.

## Next

1. Inspect the 26 two-entry conflicts and the ≥13-fan-out boilerplate
   clusters; where a conflict is really two entries sharing a header,
   tighten claim anchors in the profiles (entry-unique anchors), don't
   grow inventories.
2. Trace the largest spillover clusters (89 blocks) back to flow blocks
   and fix boundary detection rules with tests before touching inventories
   (the P10/P11 rule: profile boundary changes are the fix).
3. Fix the 4 broken-hyphenation sites at the dehyphenation stage.
4. Re-run the harness after any boundary change; P11 exit requires the
   narrow gap classes to trend to zero, zero unresolved conflicts
   (multi-claimed blocks), and zero text-integrity defects in claimed
   text. Boilerplate is expected to persist in the book and is tracked,
   not eliminated.
