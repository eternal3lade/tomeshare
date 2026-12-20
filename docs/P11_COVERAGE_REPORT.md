# P11 Report — reading order and text integrity (baseline)

Date: 2026-12-20 · Branch: `phase1-full-book` · Plan: [PHASE1_PLAN.md](PHASE1_PLAN.md) P11

P11 measures whether extraction claims the source flow completely, in order,
without text corruption. It is an audit gate, not a content phase: no book
prose is ever stored in this repository (see CONTENT_HANDLING_POLICY.md).

## Harness

- `packages/profiles/src/coverage.ts` — pure claim reconciliation:
  block-reference claims, exact-text claims, and normalized fuzzy claims;
  gap clusters grouped by layout class; multi-claim detection; text-integrity
  defect scan (glued words, broken hyphenation, doubled spaces, ligature
  artifacts). No book data in code.
- `packages/profiles/tools/flow-coverage.mjs` — runs real profile extraction
  plus a prior run's committed entries against a real `flow.json` and writes
  `coverage-audit.json` to a directory **outside** the repository. Only
  numbers, ids, page ranges and font sizes leave the workspace.

```sh
node packages/profiles/tools/flow-coverage.mjs \
  --flow <workspace>/extracts/<x>/flow.json \
  --entries <workspace>/runs/<run>/ \
  --out <workspace>/diagnostics/p11-audit
```

## Baseline — LOTR Core flow (240 pages, 2,835 blocks, 593,016 chars)

Claims against the P10 bundle plus live culture/adversary extraction:
249 claimed blocks / 28,396 chars (144 exact, 105 fuzzy, 0 block-reference).
Multi-claimed blocks: 248 of 249 — nearly every claim is a _shared_ block.
Fan-out: 149 blocks claimed by exactly 2 entries, but the tail is the
finding: 30 blocks ×6 entries, 19 ×8, and single blocks claimed by 24, 31
and 36 entries (a page-104 short line). These are common boilerplate lines
(stat-line fragments, shared rules headers) that short fuzzy matches pull
into many entries — entry **contamination**, the sibling failure mode of
spillover. P11 work item: tighten the claim text a profile accepts (longer,
entry-unique anchors) and re-run; a high-fan-out block must become zero
claims, not first-writer claims.

Unclaimed by layout class (blocks / chars / clusters):

| class                 | blocks |  chars | clusters |
| --------------------- | -----: | -----: | -------: |
| other (prose bodies)  |  1,922 | 496675 |      469 |
| sidebar               |    462 |  48982 |      192 |
| entry-spillover       |     69 |  12842 |       65 |
| table-fragment        |    130 |   6078 |       58 |
| running-header-footer |      3 |     43 |        3 |
| image-page-artifact   |      0 |      0 |        0 |

`other` is expected today: P04–P10 only extract cultures, adversaries,
virtues and one synthetic table. The actionable signal is the narrow classes:

- **sidebar** — 462 blocks in 192 clusters: sidebar boxes inside extracted
  entries are the most likely source of missing traits or attacks.
- **entry-spillover** — 69 blocks in 65 clusters: entry bodies that continue
  past a column/page boundary are the leading reading-order failure mode.
- **table-fragment** — table text outside the one synthetic table: input for
  P16 (reference tables), not P11.

Text-integrity defects inside claims: 1 glued-word and 4 broken-hyphenation
sites across 2 entries (page ranges recorded in the JSON report, not here).

## Next

1. Kill high-fan-out claims: require entry-unique anchor text (or block refs)
   before a block counts as claimed; short generic lines claim nothing.
2. Trace the largest spillover clusters back to flow blocks and fix boundary
   detection rules with tests before touching inventories (the P10/P11 rule:
   profile boundary changes are the fix, not inventory growth).
3. Re-run the harness after any boundary change; P11 exit requires the narrow
   gap classes to trend to zero, zero multi-claimed blocks, and zero
   text-integrity defects in claimed text.
