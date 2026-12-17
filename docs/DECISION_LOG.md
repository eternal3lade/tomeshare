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

## DL-007 · 2026-12-17 · Accepted

**Context:** The intermediate schema (P03) will evolve while bundles and generated compendiums are in users' hands.
**Decision:** Bundles carry an integer `schemaVersion`; validators are registered per version; unknown versions are rejected with an explicit error (never silently down-parsed). No silent migration; migrations are explicit registered functions added with future versions. v1 lives in `packages/schema/src/v1.ts` and is frozen once released; changes require v2. Identity (DL-005) is version-independent: ids depend only on (fingerprint, kind, normalized name), so re-extraction under a newer schema preserves duplicate detection.
**Consequences:** Entry kinds in v1: journal, feature, species, class, subclass, background, adversary, table. Descriptive content uses a block-based rich text model; gameplay automation is opt-in with opaque payloads owned by the system adapter (never schema-validated). JSON Schema (draft-2020-12) is exported from the zod source for external tooling.

## DL-008 · 2026-12-17 · Accepted

**Context:** Profiles (book rules) must not depend on PDF.js internals, and extraction output must be reviewable and testable without the PDF.
**Decision:** The **flow contract** (`packages/profiles/src/flow.ts`) is the boundary: the local layout analyzer emits reading-order blocks (`heading|subhead|body|small` + x/y/size) per half-page; profiles consume only that. Flow output is written only to the external workspace (contains copyrighted text). Book-specific section boundaries (known start/end titles) live in the profile as explicit data, not heuristics.
**Consequences:** Profiles are pure functions over JSON — CI-testable with synthetic fixtures; a future non-PDF.js extractor only re-implements flow emission. Known irreducible gap: kerning-based lost spaces need x-gap re-tokenization in the extraction layer (tracked as P04 limitation L1).

## Open items

- O-1: PDF library final choice — PDF.js baseline per spec; alternatives (pdumka/pdfium, pdfplumber-equivalents, commercial SDKs) evaluated in P01 report before any change (DL-006 reserved).
- ~~O-2~~ RESOLVED 2026-12-17: exact Core Rulebook PDF located and used for the P01 full-book run (see P01 report; file stays in the external workspace).

## DL-009 · 2026-12-17 · Accepted

**Context:** P05 needed the import module to find existing world packs and instantiate system-specialized documents on the live 14.371 client; P02's assumptions (`metadata.scope`, `game.documentClasses`) turned out wrong.
**Decision:** World-pack detection uses `CompendiumCollection.metadata.packageType === "world"`. Document-class resolution order: `CONFIG[docName].documentClass` (authoritative; → `Item5e`), fallback `game.dnd5e.documents.<Class5e>`, never a global (`Item5e` is not a global). Packs are found-or-created by `collection === "world.<slug>"` and `documentName`; never recreated when present.
**Consequences:** No duplicate-pack errors on re-import; re-imports are no-ops (verified created 0 / skipped 3). If dnd5e changes its registration point, only `getDocumentClass` changes. `createCompendium`'s `config.scope` is accepted but ignored in v14 — do not rely on it.

## DL-010 · 2026-12-17 · Accepted

**Context:** P06 carries a heroic culture (features + relationships) and an adversary through the frozen v1 schema and a single bundle into multiple Foundry document types. Two gaps appeared: v1 `BackgroundEntry` had no place for feature/relationship structure, and a multi-type bundle died after its first document type because Foundry pack names are unique per world (`createCompendium` → "pack already exists").
**Decision:** (a) v1 is **extended additively, not versioned**: optional `skillProficiencies`/`toolProficiencies`/`features`/`relationships` on `BackgroundEntry`, all defaulting to empty — every pre-P06 bundle remains valid v1, and DL-007's "frozen v1" is interpreted as additive-only (breaking change ⇒ v2). (b) The import module maps one document type to the user-named pack (`Item`, the historical P05 choice) and creates suffixed packs (`<slug>-journalentry`, `<slug>-actor`) for any additional types. (c) Cultures import as JournalEntry + structured `flags.tomeshare` (features, relationships, proficiencies) — the mechanical dnd5e 6.x advancement model is deliberately deferred to Phase 1 rather than approximated.
**Consequences:** Bundles can express cross-entry structure (feature IDs) while staying system-agnostic; adapters that ignore the new fields still validate. Multi-type imports now need N packs — the UI names only the base slug and the suffix rule is documented in the P06 report. Additive-optional is now the standard evolution path inside a schema version; the export to JSON Schema keeps `additionalProperties` behavior unchanged.

## DL-011 · 2026-12-17 · Revision-aware imports

Keep v1 and stable IDs unchanged. Compare SHA-256 of the canonical validated entry against `contentHash`, not bundle membership. Compare persisted document state against `baselineHash` before refreshing. Exclude root `_stats` and neutralize the baseline itself. Refuse uncertain updates (ambiguous identity, missing baseline, local edits, incompatible embedded layout). Stamp only after the document write; interrupted writes without a baseline require review. See [P07](P07_IMPORT_INTEGRITY.md).
