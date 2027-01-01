# P06 — Complex content: heroic culture + adversary (DONE)

Date: 2026-12-17. Scope per ROADMAP: **one** heroic culture (features + relationships) and
**one** adversary (stats/traits/attacks), extracted from the real book, validated against the
frozen v1 schema, and imported live into Foundry 14.371 + dnd5e 6.1.2. All copyrighted text
stays in the external workspace (`TomeShare-workspace/diagnostics/p06-run/`); this document
describes structure and counts only.

## What shipped

- `packages/profiles/src/lotr-core/heroic-culture.ts` — profile over the flow contract; the
  culture section list and end-boundary titles are profile data (DL-008). Parses the cultural
  traits block (lead: text pairs), embedded cultural features, background suggestions, quotes,
  typical-names paragraphs. Warnings are structured, never silent spillover.
- `packages/profiles/src/lotr-core/adversaries.ts` — adversary profile: stat-block line parser
  (type/AC/HP/speed/skills/senses/languages/CR), ALL-CAPS item leads for traits and attacks
  (tolerates recharge parentheticals and segment-final lead splits), single-entry selection.
- v1 **additive extension** (DL-010): `BackgroundEntry` gains optional
  `skillProficiencies`, `toolProficiencies`, `features` (content-ID refs), `relationships`
  (typed, optionally entry-linked). Defaults are empty, so all P04/P05 bundles remain valid v1.
- `packages/foundry-adapter/src/map.ts` — real mappings for both kinds (was pass-through stubs):
  background → `JournalEntry` page with rendered sections + structured data in flags;
  adversary → `Actor` (npc) with mechanical fields, trait items, full stat block in biography,
  attacks in flags for machine round-trip.
- `apps/foundry-module/src/main.js` — pack-per-document-type fix (DL-010): a multi-type bundle
  previously aborted after the first doc type because Foundry pack names are unique per world.
  Item entries keep the user-named slug; other doc types use suffixed packs
  (`<slug>-journalentry`, `<slug>-actor`). Single-type (P04/P05) imports are unchanged.
- `packages/profiles/tools/run-p06.mjs` — e2e runner (workspace-only outputs).

## Real-book run (structure only)

Selected: 1 culture (pp. 30–32 of the book pagination; 3 pages) and 1 adversary (1 page).

- Culture: 16 body blocks (quotes/intro/description/names/traits), 9 cultural traits parsed,
  3 embedded features extracted as standalone v1 `feature` entries with their own stable IDs,
  1 background suggestion, 2 skill + 1 tool proficiency lines, 4 typed relationships
  (3 → feature entry IDs, 1 named background). 0 profile warnings.
- Adversary: 6 ability scores; AC/HP/speed/skills/senses/languages/CR stat lines; 5 traits;
  2 attacks with to-hit and damage strings. 0 profile warnings.
- Bundle: 5 entries (3 feature, 1 background, 1 adversary), `validateBundle` → valid, stable
  IDs per DL-005. Diagnostics: `p06-diagnostics.json` (workspace).

## dnd5e 6.x NPC field findings (live-probed, supersede v4-era guesses)

`system.details.cr` is a **plain number** (not `{value}`); `system.attributes.ac.override` is
the flat AC number; `system.attributes.movement.speeds` is a **numeric** ft mapping
(a string like `"30 ft."` fails the Duration field); `system.attributes.senses.ranges` is a
numeric mapping (`darkvision: 120`), passive Perception is a plain number. Probe path:
`CONFIG.Actor.dataModels.npc.schema.fields` (there is no nested `system` key at the data-model
level; `properties` metadata does not exist on system models).

## Import verification (live, CDP → client, world `tomeshare-dev`)

Fresh import into `tomeshare-p06-test`:

- `world.tomeshare-p06-test` (Item): 3 `Item5e` feats, all `flags.tomeshare` flagged.
- `world.tomeshare-p06-test-journalentry`: 1 `JournalEntry`, 1 page, 4,087 chars of rendered
  sections (traits, proficiencies, feature sections, suggested backgrounds); flags carry the 3
  feature IDs, 4 relationships, and the proficiency lists (machine round-trip).
- `world.tomeshare-p06-test-actor`: 1 `Actor5e` (npc): abilities 16/12/16/8/10/10, AC 18,
  HP 60, walk 30, darkvision 120, CR 3, 5 embedded trait items, attacks structured in flags.
- Persistence: LevelDB logs under `worlds/tomeshare-dev/packs/` contain the biography HTML,
  trait text and page content (grep-verified, same method as P05).
- Duplicate-safety: immediate re-import created 0, updated 0 (skip path; counts unchanged).

## Limitations (documented, not defects)

- Mechanical background advancement (dice pools, skills granted on a sheet) is not modeled —
  the culture arrives as a journal + flags; a dnd5e 6.x advancement bridge is Phase 1 work.
- Attack/damage strings are verbatim prose in flags (`flags.tomeshare.structured`), not
  parsed into dnd5e 6.x damage/activity objects; safe for round-trip, not for automation.
- `system.details.biography.value` was written but the probe read `bioLen: 0` via a stale
  path; the on-disk pack confirms the biography HTML exists.
