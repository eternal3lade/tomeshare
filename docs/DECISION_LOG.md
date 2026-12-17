# Decision Log

Format: DL-nnn · date · status (Accepted/Superseded by …) · context → decision → consequences.

## DL-001 · 2026-12-17 · Accepted

**Context:** Need local-first monorepo with strong typing and fast iteration on Windows.
**Decision:** Node ≥22, pnpm workspaces, TypeScript-first, Vite for the module app, Vitest for tests, ESLint flat config + Prettier. GitHub Actions CI with synthetic fixtures only.
**Consequences:** Windows paths need care in scripts; CI must never see proprietary data (enforced by fixture marker test + .gitignore).

## DL-002 · 2026-12-17 · Accepted

**Context:** User requires PDFs stay local; repo must be clean for a commercial product.
**Decision:** Proprietary workspace lives **outside** the repo (`F:/Projects/TomeShare-workspace`): `sources/ extracts/ diagnostics/ compendiums/`. `**/*.pdf` is git-ignored repo-wide.
**Consequences:** Zero risk of accidental copyrighted commits; tooling needs a workspace-path config (default derived, overridable).

## DL-003 · 2026-12-17 · Accepted

**Context:** Foundry coupling must not leak into the engine (future multi-VTT goal).
**Decision:** `packages/{core,pdf,schema,profiles}` have zero Foundry imports; `foundry-adapter` is pure data→data; only `apps/foundry-module` touches Foundry globals.
**Consequences:** Adapter payloads are unit-testable in node; live verification is a separate integration layer (headless Foundry + CDP).

## DL-004 · 2026-12-17 · Accepted

**Context:** Extraction must be deterministic and explainable.
**Decision:** No mandatory AI in the customer pipeline. Profiles encode rules; every record carries provenance + warnings.
**Consequences:** Some content needs manual fallback paths; quality bar is set by diagnostics/overlays (P01).

## DL-005 · 2026-12-17 · Accepted

**Context:** Stable identity across re-imports.
**Decision:** Content IDs = hash(book fingerprint + type + normalized name). Compendium entries carry the ID; duplicates detected before write.
**Consequences:** Renames in future book editions create new IDs — acceptable; tracked as a later concern (alias table).

## Open items

- O-1: PDF library final choice — PDF.js baseline per spec; alternatives (pdumka/pdfium, pdfplumber-equivalents, commercial SDKs) evaluated in P01 report before any change (DL-006 reserved).
- O-2: Which of the user's PDFs is the exact Core Rulebook edition — pending file location.
