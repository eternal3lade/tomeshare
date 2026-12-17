# P08 · Coverage inventory and reconciliation (in progress)

Status: **scope decisions recorded (owner, 2026-12-17); pruning pass in progress.**  
Date: 2026-12-17 · Branch: `phase1-full-book` · This report is count-only; the inventory itself (with entry names) is private under `F:/Projects/TomeShare-workspace/inventory/`.

## What exists now

- `packages/core/src/inventory.ts` — inventory format + deterministic `reconcile()` (missing / duplicate / wrong-kind / unexpected / excluded-but-produced / unreviewed; per-family reports; N/A for zero denominators). 8 synthetic tests in `packages/core/src/inventory.test.ts` (part of 111/111 full suite).
- `packages/profiles/tools/seed-inventory.mjs` — builds a candidate inventory from a full-book `flow.json`: per-page classification + unit candidates via three detectors (anchor/section/chapter headings; native-family heading names; bold ALL-CAPS entry names inside body paragraphs). Output: `core-rulebook-p08-seed-3.json` (private).
- `packages/profiles/tools/baseline-reconcile.mjs` — reconciles existing sample bundles against the inventory.

## Page accounting (240 PDF pages)

| Class                         | Pages |
| ----------------------------- | ----- |
| content                       | 217   |
| image-only (no embedded text) | 17    |
| front matter                  | 4     |
| spread                        | 2     |

240/240 pages classified. The 17 image-only pages need visual disposition during review (art, maps, blank endpapers); none currently carry required rules text per the P01 pass, but P01's "six image-only pages" count differs from this mechanical pass — the delta is pages whose _entire_ text is non-body (decorative/index); each needs visual confirmation at review.

## Candidate units (seed-3, all `unreviewed`)

| Family    | Candidates | Owning milestone                         |
| --------- | ---------- | ---------------------------------------- |
| section   | 1,254      | P16 (over-captured; needs pruning rules) |
| reference | 1,021      | P16                                      |
| calling   | 143        | P13                                      |
| equipment | 119        | P14                                      |
| culture   | 72         | P12                                      |
| adversary | 59         | P15                                      |
| reward    | 40         | P12                                      |
| virtue    | 43         | P12                                      |
| craft     | 16         | P13                                      |
| chapter   | 32         | P16                                      |
| npc       | 2          | P15                                      |

**These are candidate counts, not expected counts.** The seed intentionally over-captures (section headings, subheads, bold prefixes include non-entries) and cannot yet see table-row items (equipment list rows, stat-block variants). It proves the detectors fire in every family region; exact per-family counts are the scope-review output, not an input.

## Baseline reconciliation (evidence the tool detects gaps)

Reconciling current P04/P06 sample output against the seed with those families treated in-scope: `produced 8 → matched 4, missing 170, unexpected 3, ghosts 3`. Sample profiles cover ~2% of the candidates in the three families they touch. This is the honest scale-up estimate the audit suspected.

## Baseline timing (measured, this host)

- Full-book layout+flow pass (240 pages): **1.4 s wall**.
- Seed generation: <1 s.
- Reconcile: <1 s.

Extraction speed is not a Phase 1 bottleneck; correctness, coverage and mapping fidelity are.

## Scope decisions (owner, 2026-12-17) — recorded in `core-rulebook-p08-scope-v1.json`

- **B:** option 1 — all section/reference text becomes searchable journals.
- **C:** skip all 17 image-only pages, chapter-opener art, and the Eriador maps (209–210).
- **218 / 221 visually verified:** both are full-page opener art plates (218 = Chapter 8 opener; 221 = Fellowship Phases opener) — no mechanics. Skipped as content; may be attached as header images to the matching journals later.
- **A:** all native families in-scope; expected counts finalize after false-positive pruning.

## What is NOT done (P08 remaining)

1. ~~Owner scope review~~ **DONE** (above).
2. False-positive pruning pass (quote-line leaks, repeated headers, 22 duplicate-name pairs) → present borderline list → **freeze expected counts**.
3. Table-row detection for equipment/stat blocks (known seed blind spot; arrives with P14).
4. Freeze `inventoryVersion` once counts are confirmed; only then does per-family coverage become a release metric.

## Commands

```bash
node packages/pdf/layout.mjs "<pdf>" "<out>" --flow          # ~1.4s, 240 pages
node packages/profiles/tools/seed-inventory.mjs <out>/flow.json <inv>.json
node packages/profiles/tools/baseline-reconcile.mjs <inv>.json <bundle>.json [--in-scope f1,f2]
```
