# Decision Log

## Creator · 2026-12-27 · Sheet checkpoints and equipment

Keep the automatic core checkpoint at Features: native advancement needs the actual actor to determine eligible features. Finish grants only the active equipment branch. Ignore draft-only actor timestamps, not sheet content; an outside edit must stop automatic application and require explicit confirmation to retry.

## Creator · 2026-12-27 · Advancement and choice handling

Keep native advancement validation and completion hooks. Scope required trait choices to Creator managers, and only request automatic application for features with deterministic outcomes. Stage feature picks by source until forward navigation. Extract Core patrons in the browser using the existing profile, not by scanning journals or hardcoding names.

## DL-015 · 2026-12-22 · Accepted — P21 offline composition

`main.js` is the free root. `with-creator.js` adds the unlocked wizard for development. Keep `creator-review`, `creator-details` and `creator-styles` shared for native advancement and gameplay; compile background, feature and gear metadata in `enrich-*`. No flag, mapper, manifest or identity migration. The two builds are alternatives, not two installable modules. Do not distribute the default development build as free-only. Defer authorization and distribution choice to P28.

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

## DL-012 · 2026-12-17 · Accepted — P08 scope and frozen expected counts

**Context:** Full-book extraction needs an independently verified inventory as the coverage denominator, not the extractor's own output. The generic seed over-captured (2,801 candidates). Owner scope decisions: reference text → searchable journals (option 1); image-only pages, chapter-opening art (incl. pp. 218/221, vision-verified art plates) and the Eriador maps are skipped.
**Decision:** Expected counts come from `profile-inventory.mjs` strict structural detectors, cross-checked against the book's own index: cultures 6, callings 6, crafts 8 (exact index matches), virtues 37, adversaries 22 (structurally verified). Families without a reliable structural detector at this stage (equipment, rewards, named NPCs, reference text) are recorded as explicit **pending** with their owning milestone — never silently omitted. Frozen as `core-rulebook-p08-frozen-1`, signed off by the owner 2026-12-17. Entry names like virtues exist in the PDF **only as separate ALL-CAPS text items**; paragraph merging loses them, so inventory detection reads raw items (`packages/pdf/text-items.mjs`).
**Consequences:** Reconcile has a trustworthy denominator (79 units + pending families); P09+ coverage reports must show pending families as N/A, not 100%.

## DL-013 · 2026-12-17 · Accepted — P09 schema, identity and transport

**Context:** P10+ needs equipment, progression, choices, activities, links, media references, source spans and collision-safe identity without a breaking schema change.
**Decision:** (a) v1 extended additively (DL-010 path): `equipment` entry kind; `provenance.sourceKey {version,key}`; `links`/`choices` on all entries (default empty); `class.progression`; `adversary.activities`; `table` result `range`; `image` block with normalized rect. Old bundles validate unchanged. (b) Identity: `stableId` untouched; collisions of same-kind normalized names require explicit `sourceKey` — the lexicographically first key keeps the plain v1 id (no churn), others get deterministic `keyedId`s; unkeyed collisions are **rejected**, never ordered/page-position disambiguated; records sharing a sourceKey are one shared reference. (c) Transport: a **separately versioned** manifest (`manifestVersion`, independent of `schemaVersion`) carries ordered chunks (ids, digests, bytes, entry ids), dependency edges and counts; library identity (`libraryKey`) depends only on (fingerprint, book, edition) — chunking, selection and ordering never change it. Mapper-only migrations stay out of the schema; no automated deletions.
**Consequences:** Old samples and new synthetic families validate against one schema version; import selection can expand dependency-closed chunk subsets from one manifest; profile authors must supply sourceKeys wherever same-name records genuinely differ.

## DL-014 · 2026-12-20 · Accepted — P17 import integrity and progress

**Context:** P17 live acceptance found 116 false equipment replays, verification mismatches during journal linking, quadratic checkpoint snapshots, and no user-visible progress during a long import.
**Decision:** Apply the mapper revision salt only to entries whose mapped document is a native Item; source-only journal representations keep the P11 source-only content hash, and no existing baselines are reset to conceal this. Verification of a v14 page link compares a projection excluding `pages[0]._stats.modifiedTime` (root `_stats` remains excluded); other writes retain full state comparison. Durable checkpoints use bounded per-entry writes plus an atomic commit header, created only on first write. `importWithProgress` renders a body-level, ARIA-labelled progress control with monotonic percent (validation 0–25, write/link 25–98, verification 99, success-only 100) and a Pause control.
**Consequences:** Repeated imports converge to zero writes without losing genuine mapper upgrades; interrupted work can be resumed or safely reported as protected without duplicating documents. Live renderer-memory, true process restart and content-type acceptance remain gated by `docs/P17_MANUAL.md` until owner sign-off.

## DL-015 · 2026-12-27 · Accepted — scoped Creator choice validation

**Context:** The Creator persists answers for every selected step. Validating one step against the complete answer map rejected valid answers from earlier steps as unknown choices, blocking forward navigation after Background.

**Decision:** `validateChoices` validates only the steps represented by the supplied choice groups; answers for other Creator steps remain persisted but are outside that validation pass.

**Consequences:** Required, unknown, duplicate, and cross-group checks still apply within the active step, while saved answers from earlier selections no longer block later steps or silent advancement.

## DL-016 · 2026-12-27 · Accepted — import selects the game system; the first import enables its sheet rules

**Context:** The import dialog listed books flat. More game systems are planned, each potentially needing different character-sheet changes, and today the native LOTR sheet rules were only a manual world toggle unrelated to what was actually imported.

**Decision:** `books.js` declares a `SYSTEMS` registry (id, name, `sheetMode`); every book names its `system`. The import dialog leads with the system dropdown and only lists that system's books (preselected while exactly one system is supported or matches the world's last import). A successful non-dry-run import of a registered book stamps the world setting `tomeshare-import.system`; `nativeLotrActive` reads that stamp (the manual `nativeLotr` toggle remains a supported legacy path). Sheet rules therefore take effect on the next world load, and the completion box says so explicitly.

**Consequences:** A fresh world becomes a LOTR5e world by importing a LOTR5e book — no hidden settings step. Future systems add a `SYSTEMS` entry plus their own install branch keyed on `sheetMode`; the dialog, filtering, and stamping need no further change. Worlds keep one active system stamp; a different system's book replaces it on import.

**rc.41 · Reload reminder (supersedes DL-016 notification condition):** Show the F5 prompt at the top of every successful import dialog. A matching world setting does not prove the client has reloaded.

**rc.42 · Character Creator:** Use the native `header-control` class so a one-pixel movement during a click does not redirect the click to the sheet header. Verified with a synthetic character on a Foundry ApplicationV2 frame in Edge.
