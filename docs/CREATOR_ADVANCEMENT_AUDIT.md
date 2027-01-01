# Calling and subclass advancement audit

Local source audit, 2026-12-22. Base `16a67e4`, shared dirty tree (including untracked Creator and tests). Initial progression/feature subset: 13 passed. Fighting styles are a separate workstream. No deployment, world access or mapper bump.

## Evidence and changes

Parsed deployed lotr-core chunks through ContentEntrySchema, bundled current source in memory, mapped through mapEntries, and compared grant targets and levels with owner links and mapped feat advancements. Inspected installed dnd5e 6.1.2 Trait application, ordering and available choices. This verifies generated data, not sheet persistence or an interactive advancement run.

- Six callings, 60 rows and 12 subclasses. All six now start at current level 1 rather than 10 on direct drop; Creator already normalizes this. Each retains its level-3 subclass step and two source options. The printed progression remains in the description, not a system-enforced cap.
- 68 owner links → 68 grants; by level 1/2/3/5/6/7/9/10: 12/6/30/6/1/8/2/3. No unmatched level, missing feat or nested advancement in these targets. This tests extracted links, not completeness of extraction. No new ItemGrant or ItemChoice targets.
- Expertise was descriptive or table-only. Cross-checked local flow against both tables. Treasure Hunter 1/9 and Scholar 3/10 now each offer two picks at each listed level. Native expertise mode intersects skill and tool categories with actor proficiency 1, excluding untrained and already expert options; no arbitrary document picker. Treasure Hunter also gets the three-branch tool choice at 1.
- Bonus proficiency at 3 uses native upgrade mode: Forayer, Hunter, Healing and Lore produce four nodes with six fixed traits. Already proficient traits upgrade instead of being replaced. Conditional bonuses still require manual adjudication. The default adapter uses Hunting → Survival and Old Lore → History analogues, not custom system keys.
- Creator starting pools: eight crafts and two cultural pools of five and six. Hidden rows no longer silently narrow a stored pool. Native reservations and taken picks still suppress the pool.

## Integration and outstanding gaps

- Only Champion resolves a full starting skill choice with the default lookup. Pass `options.skillKeys` as argument three of `mapProgression` in map.ts and fingerprint the class/subclass inputs including the live dictionary in stream.js. Those files are outside this change. Direct mapper probe with real entries and a synthetic complete unique dictionary produced all six skill pools (12/12/6/9/9/6 options) plus Counsellor's two-of-six upgrade. Missing or collapsed keys fail closed. Verify actual CONFIG before claiming this path works in-game. Existing unchanged imports need targeted hash invalidation or a fresh destination.
- Treasure Hunter may lack enough trained options for starting Expertise until the skills path is wired. Verify same-level ordering and repeat picks on a fresh character. No permitted() change needed for the new Traits.
- No virtue or mixed craft/virtue advancement on 25 table rows. 31 virtue feats carry nested advancements; Creator checks future targets too. Do not bypass permitted(). Supporting this requires validating eligible same-pack options and explicitly accepting only safe nested leaf advancement types with source rechecks. Scholar’s later craft selections need a complete cross-entry pool and prior-choice tracking; slots alone are not grants. Eight craft feats have no nested advancements.
- Hunter's two embedded option lists lack separate resolved targets. Messenger unrestricted tool selection, Scholar's partially unresolved tool list, specific sword proficiencies, conditional effects, scaling, and narrative choices remain manual. Check upstream extraction for absent tier links: Chieftain lacks 3; Counsellor, Herald, Thane and Slayer lack 7. Do not invent grants from a generic subclass row.

Targeted verification: 24 tests across adapter/profile progression, Creator features and Creator advancement. Adapter no-emit typecheck and owned-file lint passed.
