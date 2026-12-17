# P05 — Import module: adapter + minimal UI + duplicate-safe import (DONE)

Date: 2026-12-17. Module: `apps/foundry-module` (`tomeshare-import`, ES module, `esmodules: ["main.js"]`).
Deployed for the PoC to `Data/modules/tomeshare-import` (build output + sample bundle copied
manually; proprietary bundle text never enters the repo).

## What ships

- `src/main.js` — module entry:
  - `TomeShareImport.listBundles()` — lists `bundles/*.json` under the module directory
    (served at the app root) via a manifest probe, opens a choose+built-in `Application` dialog;
    each row offers an optional pack-slug override.
  - `runImport(file, packId)` — fetch + parse bundle, group entries by Foundry doc type via
    `@tomeshare/foundry-adapter` `kindToDocType`, find-or-create the world pack, compute a
    create/update/skip plan with `planImport` (P03/P04 stable IDs + content hashing), instantiate
    the system-specialized document class, `pack.importDocument`, then re-read the pack and
    verify the owned-document count against the plan (notification reports the mismatch, never
    silently).
  - `getDocumentClass(docName)` — v14 class resolution (see API notes), cached.
  - Debug/verification hook: `globalThis.__tomeshareImport(file, packSlug)`.
- All imported documents carry `flags.tomeshare` (v1): `schemaVersion`, `entryId`, `bundleId`,
  full `provenance` (book fingerprint/title, page ranges, sectionPath) and a human `source` line.
- `src/adapter.js` re-exports the adapter mapping used by the headless tests; `planImport` and
  the v1→Item5e mapping stay in `packages/foundry-adapter` (tested there, 42/42 green).

## v14/dnd5e API findings (live, world `tomeshare-dev`)

- **`CompendiumCollection.metadata.scope` no longer exists** and there is **no `p.scope` getter**.
  World packs are identified by `metadata.packageType === "world"`. (`createCompendium` still
  accepts `config.scope`, ignored.)
- **`game.documentClasses` is undefined** in the 14.371 client. Correct resolution path:
  `CONFIG[docName].documentClass` → `Item5e` (dnd5e registers there). Fallback
  `game.dnd5e.documents.Item5e` also works; `Item5e` is **not** a global.
- New packs created in-session are registered in `game.packs` immediately; a client reload is
  required only after code changes, not after `createCompendium`.
- `CompendiumCollection.createCompendium({type, label, name, path, ownership, config})` works as
  probed in P02.

## Verification (live, all via CDP against the running client, world `tomeshare-dev`)

1. First import of `lotr-core-virtues-sample.json` (P04 output, 3 schema-valid `feature`
   entries) into `world.tomeshare-p05-test`:
   `created 3, updated 0, skipped 0 (verified 3)`.
   Pack reports `documentClass=Item5e`; all 3 docs are `Item5e`, `type: "feat"`,
   names Confidence / Hardiness / Dour-Handed; `flags.tomeshare` complete with provenance
   (pp. 82, sectionPath `Virtues → Common virtues`).
2. Immediate re-import (duplicate-safety): `created 0, updated 0, skipped 3 (verified 3)` —
   no duplicates, no mutation.
3. Persistence: `Data/worlds/tomeshare-dev/packs/tomeshare-p05-test/` LevelDB contains all
   three documents (string-grepped `"name"` fields from `000003.log`).
4. Repo gates after final code state: `pnpm run lint` clean, `pnpm test` 42/42 green.

## Notes / follow-ups

- Pack label is created as `TomeShare (<slug>)`; slug comes from UI override → bundle `pack`
  field → `tomeshare-<bundleId[:8]>`.
- Verification re-read is O(pack) — acceptable at PoC scale; Phase 1 should sample or use
  index metadata instead.
- The choose dialog lists bundles by filename; a title/label column should come from the bundle
  itself (schema has `book.title`) in P06.
- Dev-world pack `world.tomeshare-p05-test` intentionally left in place as PoC evidence.
