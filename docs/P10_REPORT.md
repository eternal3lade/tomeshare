# P10 Report — first usable end-to-end import

Date: 2026-12-17 · Branch: `phase1-full-book` · Plan: [PHASE1_PLAN.md](PHASE1_PLAN.md) P10

## What shipped

A single `tomeshare` CLI invocation turns the licensed PDF plus a
deterministic extraction flow into an on-disk run directory that the
Foundry VTT module imports as a compendium pack:

```
node packages/cli/dist/main.js extract \
  --book lotr-core --edition one \
  --library-key <pinned|auto-derived> \
  --pdf <book.pdf> --flow <flow.json> \
  --profile-data <profile.json> --out <run-dir> \
  [--synthetic-tables N] [--reduced N] [--inventory units.inventory.json]
```

Subcommands: `extract`, `validate`, `inspect`, `pack` (pack is delegated to
`apps/foundry-module`: `npm run build` produces `dist/module.json`,
`dist/main.js`, `dist/assets/…`; `tomeshare pack --run <dir> --pack-name …`
prints the ready-to-import module directory).

## Extract contract

- `--out` must be **outside the repository** (enforced; copyrighted text
  must never land in git). The canonical location is
  `F:\Projects\TomeShare-workspace\runs\<slug>`; `--library-key` may pin or
  override the key derived from the flow fingerprint.
- Output run dir: `manifest.json` (transport schema
  `tomeshare-core/v1-transport-1`, deterministic `libraryKey` =
  sha256(book\|edition\|profileVersion\|flowFingerprint)[0:16]),
  content chunks (≤32 MiB / ≤2000 entries, sha256-verified ids) and
  `summary.json` (**redacted**: counts, codes, timing — never book text;
  verified by test).
- Extraction pipeline is fully profile-driven: section detection and
  heading/name classification from `profile.json`, `core` heading blocks and
  real PDFs when supplied. `--synthetic-tables N` appends the profile's
  synthetic-table generator; `--reduced N` caps entries per family
  (smoke tests only — recorded in the run summary).
- Guardrails: flow fingerprint must match the PDF (or explicit
  `--allow-unmatched-fingerprint`), chunk/digest validation, ghost-entry
  detection against the frozen P08 expected counts (`--inventory` prints a
  redacted coverage report: found / expected / ghosts per family).

## Foundry module (importer)

`apps/foundry-module/src/main.js` (browser-side, zero deps):

- reads the run dir through the Foundry file dialog, re-validates
  manifest+chunk digests client-side, and imports into one compendium pack
  per chunk group; type conflicts against an existing pack are refused
  before writing (the pack type conflict guard predates this phase and was
  verified again here).
- headless server verified (P09 §pack); no regressions when loading packs
  built by this CLI.

## Tests

`packages/cli/src/cli.test.ts` — 7 synthetic end-to-end tests (no PDF, no
license fixture): inspect census; extract → manifest + chunks + redacted
summary; validate accept/reject (corrupted chunk, missing chunk, manifest
count mismatch); byte-stable replay (identical manifest after timestamp +
digest normalization); `pack` artifact contract. Full suite: **142/142**,
`pnpm build` clean.

## Decisions & limits

- DL-014: `--library-key` pinning is test-only for stability; production
  runs derive the key and warn when a pinned key differs.
- The synthetic flow in tests is minimal: it exercises the pipeline shape,
  not real extraction quality. The full `lotr-core-one-20261217` run in the
  workspace is the quality gate (see DL-008/DL-013); it was re-verified to
  validate and pack cleanly with this CLI.
- Next: P11 (content QA against the inventory; missing families reported,
  not guessed).
