# P04 — LOTR Core Extraction Profile: Implementation & Verification

Date: 2026-12-17
Code: `packages/profiles` (pure TS, CI-tested), `packages/pdf/layout.mjs --flow`
Outputs (local-only, proprietary): `F:\Projects\TomeShare-workspace\compendiums\p04\`
No text from the book appears in this document (policy: extracted text is not committed).

## The flow contract (new boundary, DL-008)

`layout.mjs --flow` now emits `flow.json`: reading-order blocks per half-page
(`heading | subhead | body | small`, with x/y/size). Profiles consume **only**
this contract — they never import PDF.js. Text-bearing output is written only to
the external workspace; the repo gains rules and code, never prose.

## Book structure discovered (pages 82–83)

- Common virtues sit under one subhead; six entries follow in two columns.
- **Each entry lead is a size-9 line** (body is 8.5) with the ALL-CAPS name
  _glued_ to the flavour text ("CONFIDENCEOvercoming…") — no heading markup.
- Mechanical effects are `♦`-prefixed runs inside body-size lines, mid-sentence.
- The chapter's decorative title and a poetic epigraph (classified subhead) sit
  _inside_ the section and must not terminate it.
- Justified text loses inter-word spaces as literal characters (kerning-based).

## Profile rules implemented (`lotr-core/common-virtues.ts`)

1. Locate section by normalized subhead; end **only at known section titles**
   (book knowledge encoded explicitly, e.g. the cultural-virtue sections).
2. Entry start: `size ≥ bodySize + 0.4` block whose text begins with an
   ALL-CAPS segment (regex with lookahead handles glued and spaced forms).
3. Entry continues until the next entry lead or any heading-class block
   (headings close an open entry — cross-heading spillover loses to
   epigraph-contamination risk in this book).
4. Text pipeline: re-glue lines (space-inserting, hyphen-safe) → repair
   sentence/bullet/case-boundary glue → split `♦` items → intro vs effects.
5. Names title-cased for display; ids via `stableId` (DL-005); bundle via
   `bundleId`; provenance = exact pages + section path.

## End-to-end run (real book, local)

`node packages/profiles/tools/run-virtues.mjs <flow.json> <pdf> <out> --limit=3`

- **6/6 common virtues detected** in the section (0 false positives in 18 pages of flow).
- **3 exported** as schema-v1 `feature` entries: description + 2 effect items each,
  page-accurate provenance, tags `["virtue","common","lotr-core"]`.
- `validateBundle` → **valid**; id re-derivation across two passes → **stable**.
- Human read-through of the 3 outputs: grammatical, complete, correctly bulleted.

## Known limitations (carried forward, not blocking P04 exit)

| #   | Limitation                                                                                         | Class                                             | Fix lands in                                                  |
| --- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------- |
| L1  | Lower↔lower word glue survives ("Wheneveryou")                                                     | irreducible by regex; needs x-gap re-tokenization | P06 full pipeline (extraction layer, gap > threshold → space) |
| L2  | Analyzer's paragraph merge tolerance too small for this book's line spacing (blocks stay per-line) | profile compensates by re-gluing                  | P06 (per-book spacing profile)                                |
| L3  | Epigraph continuation misclassified as subhead                                                     | heuristic size-ratio classification               | acceptable: profile closes entries at headings either way     |

## Verification

- CI: 29/29 tests (new: 11 profile/text cases on a **synthetic** book-shaped flow —
  glued names, cross-page continuation, bullet splitting, section-end rejection,
  full schema validation of the produced bundle); typecheck/lint/format green.
- Local: real-book run above; diagnostics at `compendiums/p04/p04-diagnostics.json`.
