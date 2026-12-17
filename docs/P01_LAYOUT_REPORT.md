# P01 — Layout Analysis Report (local PDF only)

All findings below are structural facts about the user's local Core Rulebook PDF.
No extracted copyrighted prose is stored in this repository; full JSON + per-page
SVG overlays live in the local-only workspace (`TomeShare-workspace/diagnostics/`).

## Method

`packages/pdf/layout.mjs` (PDF.js v6, Node): per page → text items with
coordinates/sizes → spread split (width > 900pt halves) → gutter detection from
item x-center histogram (zero-run, both sides ≥ 25% of mass) → per-column line
grouping → body size = size carrying most characters → line classification
(heading ≥ 1.6×, subhead ≥ 1.15×, small, edge) → per-column reading order
(col asc, y desc) → paragraph join with dehyphenation → SVG overlay per half.

## Corpus facts (240 pages)

- 234/240 pages carry embedded text; 6 pages are image-only.
- Geometry: 612×791pt portrait; only 2 true spreads (pp. 2, 239 — cover/endpapers).
- Body text: 8.5pt (159 halves) and 8pt (41 halves). 181/242 halves are
  two-column (left col starts x≈52–77, right col x≈318; gutters detected).
- Paragraph reconstruction: 6,674 paragraphs / 577,866 chars joined.
  Hyphenated line-ends on 203 pages — dehyphenation applied during join.
- Running edges detected and countable (strippable): chapter-running heads on
  109 pp, plus section-running heads ("FELLOWSHIP PHASES" 61 pp, etc.).
- Ligatures arrive Unicode-safe — no de-ligation pass needed.
- Headings: 364 detected (33pt chapter titles, ~13.6pt section titles,
  ~12pt bold subheads). Section anchors located: virtues pp. 82–87, heroic
  cultures pp. 29–44, adversary sections later — sufficient for P04 targeting.

## PDF.js v6 verdict: SUFFICIENT for P0–P1 extraction

- Accurate content + coordinates + font sizes per text item; deterministic.
- Weaknesses handled: line grouping is ours (pdf.js emits raw items); column
  detection is ours (pdf.js has no layout model).
- Limitations (documented, accepted for P0):
  - TOC dot-leader pages: gutter detector misses (no clean zero-run); TOC
    pages excluded from extraction scope for P0.
  - Stat blocks/tables: lines interleave horizontally; table structure is NOT
    reconstructed yet (needed for P06 adversary — plan: x-band columnization
    per block, not full-page columns).
  - Drop caps render as separate items; joined as stray leading glyphs —
    strip via first-paragraph initial-cap rule in P04.

## Artifacts (local-only)

- `layout-full/layout.json` — per-page/column/heading/paragraph metrics, all 240 pp.
- `layout-full/overlay-<page>[L|R].svg` — colour-coded structural overlay per page.
