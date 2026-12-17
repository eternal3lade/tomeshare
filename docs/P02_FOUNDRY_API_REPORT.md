# P02 — Isolated Foundry Verification World: API Surface Findings

Date: 2026-12-17
World: `tomeshare-dev` (isolated dev world, dnd5e 6.1.2, Foundry VTT 14)
Method: headless Edge (CDP) + WebSocket join as GM, synthetic probe documents only.
All probes used synthetic content; no proprietary text entered the world or this repo.

## Environment harness

- Headless Edge with `--remote-debugging-port`, driven by `cdp_drive.js` (CDP → page
  `Runtime.evaluate` → `foundry.game.socket` callback join → in-world `eval`).
- The bundled Electron Chromium cannot join (client rejects older Chromium builds);
  Edge 159+ works and is the supported harness for in-world probes.

## Verified API surface (Foundry 14 + dnd5e 6.1.2)

### Document creation (all via static class methods, GM client)

| Operation                                                         | Result                                                                                                                                               |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Item.create({type:"feat"}, {temporary:true})`                    | OK (id assigned; remains in client collection — delete explicitly)                                                                                   |
| `Actor.create({type:"npc"}, {temporary:true})`                    | OK                                                                                                                                                   |
| `JournalEntry.create({pages:[{type:"text",text:{content}}]})`     | OK; page class resolves to system subclass `JournalEntryPage5e`, HTML round-trips                                                                    |
| `Folder.create({type, packaging:"world"}, {pack:"world.<name>"})` | OK — folders can be created directly inside a compendium pack                                                                                        |
| `RollTable5e.create(...)`                                         | **Returned `undefined`** in this build via both static paths — roll-table output should be treated as unsupported pending a re-test (see Open items) |

Notes:

- `game.<collection>.create()` (WorldCollection convenience) is **gone** in v14 — always use the Document statics.
- v14 world data uses a **folder-per-collection LevelDB** on disk (`data/<collection>/` as an LSM store), not NeDB `.db` files. Do not hand-edit world data files.

### Compendium packs

- System packs are readable: `game.packs.get("dnd5e.items")`, `getIndex()` → 885 index entries with `_id/name/type/uuid`. Read API is exactly what a browser-based "browse system content" feature needs.
- **World pack creation (the importer output path):**
  ```js
  await CompendiumCollection.createCompendium({
    name: "my-pack",
    label: "My Pack",
    type: "JournalEntry",
    ownership: { PLAYER: "OBSERVER", ASSISTANT: "OWNER" }, // enum NAMES, not numbers
  });
  ```
  - Required metadata fields (from `World.schema.fields.packs.element` at runtime):
    `name`, `label`, `type` (a DocumentType name), `ownership`, `flags`.
    `system`/`path`/`package` are filled in server-side. `types`/`entityTypes` are **not** v14 fields.
  - Gotcha: numeric ownership values (`PLAYER: 0`) fail validation with an opaque
    `Invalid Compendium Pack Data` error; the enum name strings pass.
- **Pack write path:** `pack.createDocuments()` is **gone**. v14 writes documents into packs with:
  ```js
  const doc = new JournalEntry({ ...unsaved synthetic data... });
  await pack.importDocument(doc);   // persists into the pack; nothing leaks to the world directory (1 stray observed came from an earlier world-side create, not this call)
  ```
- **Pack read path:** `getIndex()` then `getDocument(id)` — full document with embedded pages restored; page `text.content` HTML verified intact.
- **Pack folders:** `Folder.create(..., {pack: "world.<name>"})` works; `pack.folders` reflects them.
- **Pack teardown:** instance `pack.deleteCompendium()` removes the pack (contents included). No static `CompendiumCollection.deleteCompendium`, no `pack.deleteDocument(id)`, no `deleteAll()` on world collections — iterate `.contents` and `.delete()` each.

### dnd5e 6.1.2 specifics

- `game.dnd5e.config.advancementTypes` registry present with 9 classes (AbilityScoreImprovement,
  ActiveFeatureConfiguration, ClassFeatureConfig, Feature, FeatureChoice, ItemGrant, Size, Spell, StatProgression)
  — the advancement pipeline is the correct target for class/subclass/background feature payloads.
- `CONFIG.Item.typeLabels` enumerates all item subtypes (feat/class/subclass/background/race/…);
  `CONFIG.Actor.typeLabels` includes `npc`, `character`.
- System document subclasses (`Item5e`, `Actor5e`, `JournalEntryPage5e`) resolve automatically from
  plain `Document.create`/`new Document` calls — the extraction engine can emit plain schema objects.

## Conclusions for the extraction engine

1. A generated compendium is producible **headlessly through client APIs**: create world pack → `new Document(data)` → `importDocument`. No server file writing, no `.db` hand-editing.
2. Output format = the system's own Document schema objects (plain JSON). This validates the P01→P03 plan of emitting schema-shaped records from extracted text.
3. Journal pages accept arbitrary HTML content — extracted prose can be emitted as sanitized HTML directly.
4. The pack metadata `type` is per-pack (one document type per pack), matching the SRD-style split we would generate (items pack, journal pack, tables pack separately).

## Open items (carry to P03)

- Re-test RollTable creation (returned `undefined` twice; not yet explained).
- Pack creation requires a GM client; production packaging must therefore ship as a **module** (static `packs` in `module.json`), using world packs only as the dev/preview flow.
- Decide folder organization policy inside generated packs (folders work; sort values need a stable scheme).
