# Architecture

## Goals

- All PDF processing happens **locally** (user machine). No uploads, no external services.
- Extraction engine is **independent of Foundry APIs** — Foundry is one output target among possible future ones.
- Deterministic pipeline; no mandatory AI inference.

## Layers

```
PDF file (user-owned, local)
   │ packages/pdf          PDF.js text+coords extraction, fingerprinting, diagnostics
   ▼
raw layout model (blocks, lines, spans, fonts)
   │ packages/profiles     book-specific recognition + section rules (LOTR Core first)
   ▼
intermediate schema       packages/schema (versioned, zod-validated, platform-independent)
   │ packages/core         orchestration, stable IDs, duplicate detection
   ▼
packages/foundry-adapter  schema → native Foundry document payloads (pure data, testable in node)
   │
   ▼
apps/foundry-module       thin UI + pack writer inside Foundry v14 / dnd5e 6.1.2
```

Rules:

- `core`, `pdf`, `schema`, `profiles` must not import Foundry globals (`foundry`, `CONFIG`, `game`, …).
- `foundry-adapter` produces plain JSON document payloads; Foundry-specific calls live only in `apps/foundry-module`.
- Every intermediate record carries source provenance (book fingerprint, page) and extraction warnings.
- Descriptive content is separated from optional gameplay automation (activities/effects) by schema flag.

## Stable identity

Content IDs derive from `(book fingerprint, content type, normalized name)` — deterministic hashes, so repeated imports detect duplicates and never churn IDs.

## Decided, see DECISION_LOG.md: DL-001…DL-005.
