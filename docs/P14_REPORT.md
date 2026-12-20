# P14 Report — Equipment Row Detector and dnd5e Item Mapping

Date: 2026-12-20 · Branch: `phase1-full-book` · System: dnd5e 6.1.2 (live)

## Scope

1. A row detector that claims equipment table rows **only** from proven printed
   column schemas (no name guessing).
2. Extraction of equipment units from the real local flow, emitted as schema
   `kind:"equipment"` entries.
3. Mapping of those entries to native dnd5e Items (or journal references when
   mapping is not provable).

## Detector measurement (real flow, `extracts/p12/flow.json`)

| metric                            | value                                                |
| --------------------------------- | ---------------------------------------------------- |
| tables detected                   | 18                                                   |
| roll-suppressed tables            | 5                                                    |
| rows total / label rows / orphans | 450 / 100 / 6                                        |
| units extracted                   | 143                                                  |
| by category                       | weapon 19 · armor 9 · mount 3 · gear 88 · service 24 |

Detector warnings are reported, never silently repaired
(`value-column-carried-attributes: 19`, `sub-column-cell: 4`,
`unclaimed_row_band_blocks: 293` — the last counts row-band-font blocks that
are not anchored to a proven header schema; by design they stay unclaimed).

## Native mapping contract (dnd5e 6.1.2, live-probed)

Field shapes were determined by creating temporary Items against the running
system and reading them back — not from documentation — because v6 silently
drops unknown nested shapes instead of rejecting them.

- **Weapons** → `type:"weapon"`; flat damage
  `system.damage.{value, parts:[{types, number, denomination, bonus}]}`;
  property keys and printed range at **top level**
  (`system.properties:["fin",…]`, `system.range:{normal,long}`).
  The legacy nested `system.weapon.{properties,range}` object is dropped by v6.
- **Armor** → `type:"equipment"` with flat `system.armor:{value}`. v6 has **no
  `armor` item type** (creating one throws "Invalid … type armor"); its
  `equipment` type survives and the flat `armor.value` persists. Nested
  `properties.equip.category` is dropped and is therefore not emitted; the
  printed AC text, Dex cap, and category stay in
  `flags.tomeshare.structured`.
- Unproven rows (relative AC, unparseable damage, gear/service/mount) map to
  Journal references with warning codes — never to guessed Items.

Only unambiguous printed property tokens (fin/lgt/hvy/rch/lod/thr/amm) become
system keys; all other property text is deferred to structured flags with
`equipment.property-deferred`.

## Adapter outcome on the 143 units

Native Items 27 (weapon 19, armor→equipment 8); journal references 116;
missing-vs-zero kept distinct (`—` weight → `0`, absent weight → field
omitted). Determinism: mapping re-verified byte-identical on a second run
(143/143).

## Delivered

- `packages/profiles/src/equipment/{rules,entries}.ts` + tests (24)
- `packages/foundry-adapter/src/equipment.ts` + tests (12)
- Bundle deployed to `modules/tomeshare-import/bundles/p13-p14` (run
  `p13-p14-20261220`: 220 entries total, 143 equipment).
- Diagnostics (outside repo): `diagnostics/p14-audit/equipment-{rows-v1,mapping-v1}.*`

## Known gaps

- Equipment **category** (armor class, burden class beyond weight) has no
  verified v6 field; preserved printed in structured flags.
- Gear/service/mount rows intentionally remain references until a native
  carrier is verified.
- In-game end-to-end import of the new module build has not been re-run in
  the isolated `tomeshare-dev` client: the scratch headless browser now
  renders Foundry pages at a 500×320 viewport, below Foundry's minimum, so
  the live client could not load after a reload. Contract-level payloads are
  live-probed against dnd5e 6.1.2 (this file, §mapping contract); the full
  in-app import runs on the next interactive `tomeshare-dev` session.
