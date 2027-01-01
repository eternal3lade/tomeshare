# P03 — Versioned Intermediate Schema: Design & Verification

Date: 2026-12-17
Packages: `packages/schema` (validators), `packages/core/src/id.ts` (stable identity)
Policy record: DL-005 (identity), DL-007 (versioning). Dependency: zod 4.6.7 (MIT).

## What the schema is

A platform-independent, versioned contract between **extraction** (profiles reading
layout output, P04) and **targets** (foundry-adapter payloads, P05). It contains no
Foundry concepts — plain data validated by zod.

### Bundle envelope

```
{ schemaVersion: 1, bundleId, generatedAt, book{fingerprint,title?,edition?},
  entries[1..], warnings[] }
```

- `schemaVersion` dispatches to a registered validator; unknown versions **fail with an
  explicit error** listing supported versions (DL-007 — never silently down-parsed).
- v1 source (`src/v1.ts`) freezes at release; changes require v2 + explicit migration.

### Entry kinds (v1)

`journal · feature · species · class · subclass · background · adversary · table`

Chosen to cover Phase 0 scope: virtues → `feature`, heroic cultures → `background`,
adversaries → `adversary`, rules text → `journal`, random tables → `table`.
`class/subclass` carry id-refs so advancement graph edges survive extraction.

### Common entry shape

`id, name, summary[], body[], tags[], provenance, warnings[], automation`

- **id** — 16 hex chars from `stableId(bookFingerprint, kind, name)` (DL-005).
  Normalization is case-, diacritic-, punctuation-insensitive; apostrophes are elided
  without a word break ("Stout's" ≡ "Stouts"). The full algorithm is documented in
  `core/src/id.ts` so any future profile reproduces it.
- **provenance** — book fingerprint (SHA-256), page ranges, heading trail. Every entry
  must carry it (architecture rule).
- **warnings** — machine-readable codes + human message + optional page. Extraction
  never silently drops ambiguity; it records it.
- **automation** — `{enabled:false, payload:unknown[]}` by default. Gameplay automation
  (effects/activities) is opt-in and its payloads are **opaque to the schema**; the
  system adapter owns them. Descriptive content stays separable (architecture rule).

### Rich text model

Block-based: `heading(1–4) | paragraph | list | definition | quote | table`.
Text leaves are HTML from a documented restricted subset. Sanitization is enforced at
import by the adapter, **not** by the schema — the model stays portable across targets.

### Identity design note

`bundleId = hash(fingerprint, sorted entry ids)` — deterministic and order-independent.
Ids are deliberately **version-independent** (no schemaVersion input), so re-extracting
a book under v2 still deduplicates against v1 compendiums.

## Verification (all executed, CI green)

- `packages/schema/src/v1.test.ts` — 14 cases: valid bundle + default application;
  rejection of unknown kinds, malformed ids, missing/unknown `schemaVersion` (with
  explicit message); standalone entry validation; full block vocabulary acceptance and
  heading-range rejection; JSON Schema export is draft-2020-12.
- `packages/core/src/id.test.ts` — 7 cases: normalization equivalence classes
  (case/diacritics/punctuation/apostrophe elision), determinism, 16-hex format,
  kind/book sensitivity, order-independent bundleId, input rejection.
- `pnpm test` → 21 passed · `pnpm build` (tsc -b) · `pnpm lint` · `pnpm format:check` — all green.
- All fixtures synthetic; policy test untouched and passing.

## Deliberately NOT in v1

- Effects/activities structure (adapter-owned until P05 needs it).
- Image/icon references (Phase 1 per roadmap).
- Cross-book references and alias tables (DL-005 open concern).
- v1→vN migration functions (none until v2 exists).
