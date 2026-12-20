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

- **Weapons** → `type:"weapon"`; damage in the compendium's own shape
  `system.damage.base:{number, denomination, bonus, types, …}` — this is the
  field v6 derives rolls from; flat `damage.{value, parts}` is accepted but
  **inert**. Property keys at **top level** (`system.properties:["fin",…]`);
  printed range as `system.range:{value, long, units:"ft"}` (v6 renamed the
  normal range to `value`; `{normal, long}` silently drops the normal value).
  The legacy nested `system.weapon.*` object is dropped entirely.
- **Round-trip verified from real bundle payloads** (mapper → `Item.create` →
  read-back → delete, live dnd5e 6.1.2): melee weapon
  (`damage.base` 1d4 bludgeoning, `["lgt"]`, price 1 gp, weight 2 lb), ranged
  weapon (Great Bow `range {150/600 ft}`, `["amm","hvy"]`), armor
  (`type:"equipment"`, `armor.value 17`, 20 gp, 60 lb) — all fields persist,
  zero leftovers. Dry-run import of the full p13-p14 bundle: 220 entries →
  226 planned documents, no errors.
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
- Item rolls from an actor (attack → damage activity chain) have not been
  exercised; the mapping persists all fields v6 derives rolls from, but the
  playability gate (roll onto a fresh character) remains open until the
  interactive `tomeshare-dev` session.
