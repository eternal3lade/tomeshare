# P17 · Step 5 — GM field checklist

Blank worksheet, not a test result. Copy it to the private workspace for each build. Mark each check **pass / fail / blocked / not run**, with inspected/expected counts. A missing sample is not a pass. Automated tests and the [synthetic benchmark](P17_REPORT.md) do not measure live Foundry, prove restart persistence or exercise character sheets.

## Prepare

- [ ] Use only `tomeshare-dev`, one GM writer across all devices. Arrange an authorized server restart and a separate player login. Take a restorable world backup with the world closed. To roll back, stop the instance and restore the whole backup; resume does not undo writes.
- [ ] Record date, Foundry/dnd5e/browser versions, deployed module build, mapper version, manifest digest, library, chunks, entries and expected documents per pack. Count validated `mapEntries()` outputs, not source entries. Keep IDs, traces, screenshots and source comparisons outside Git.
- [ ] In **Settings → TomeShare Import**, select the full manifest and an explicit fresh slug A. Confirm `world.<slug>` (Items) and `-journalentry`, `-actor`, `-rolltable` packs are absent. **Preview (dry run)**: compare the plan with expectations; confirm no packs or documents were written.

## Manual performance and recovery

Use a stopwatch or timestamped recording. Start at **Import** and stop after the last pack summary and removal of the progress control. Include validation, links and verification. Record each run separately; equality misses a strict target.

- [ ] **Full <300 s:** import A uninterrupted. Record ___ s, ___ entries/s, chunks, batch size if observable, stalls and per-pack created/updated/skipped/protected. Confirm progress advances and the UI responds. Match all planned documents with no duplicates or unexplained skips.
- [ ] **Identical <60 s:** before editing anything, import the same file to A again. ___ s. Require zero creates, updates and protected records; all expected documents unchanged. Check IDs, not just the skipped total.
- [ ] **Importer delta <512 MiB:** for each run monitor the isolated client renderer's memory footprint in browser Task Manager. Record metric, sampling interval, idle baseline ___ MiB immediately before Import, peak ___ MiB through completion, peak minus baseline ___ MiB. Report server memory separately. Flag noisy or unmeasured peaks as inconclusive; absolute benchmark RSS is not this delta.
- [ ] **Cancel <2 s:** use a second confirmed-empty slug B. During active writes click **Pause**. Time from click to paused notice and settled writes: ___ s. Record phase/chunk and verified count. Confirm no further changes while paused; partial documents may remain.
- [ ] Reload in the same browser profile and origin without clearing storage. Re-import the identical manifest to B. Compare with A by entry identity and child counts; require no duplicate grants, pages, results or embedded Items. Links must resolve inside B, not A. Record conflicts; never force an overwrite to finish.
- [ ] Separately label the 10× synthetic workload and large-document evidence. Record actual scale, throughput, peak delta and pause latency. If only a mock run exists, leave live stress testing unverified.

## GM play checks by type

Use fresh disposable characters and world copies, not edits to A. Compare with the local source and reopen sheets after each test. The expectations below follow `packages/foundry-adapter/src/map.ts` (`mapEntries`, mapper 1.9) and its companion mappers. **Native** describes generated data, not proof that dnd5e applies it. Record manual rules separately from broken automation.

- [ ] **Cultures:** open the species journal and drop its `:culture` race Item. Check size, speed, recognized skills, languages and proficiencies. Choose a non-first eligible virtue where offered; verify only the chosen feat appears. Review `flags.tomeshare.structured.manual` for unresolved traits.
- [ ] **Backgrounds:** compare the journal with the `:background` Item. Check fixed grants and pick-one skill/tool pools separately. Confirm alternatives are not all granted. Check unmapped proficiencies and narrative benefits manually.
- [ ] **Virtues and other features:** find common and cultural examples, check citation and complete description, then add to a character. These are general `feat` Items; granting one does not implement its effects, restrictions or resource tracking.
- [ ] **Callings:** compare journal and `:native` class Item. Drop onto a blank character; record starting level, hit die, HP, proficiencies and choices. Advance via the sheet and check level-specific grants exactly once. **Known risk:** `progression.ts` writes valid printed `maxLevel` to current `system.levels`, otherwise 1. Report a high starting level or skipped prompts; do not silently correct it.
- [ ] **Subclasses:** compare the journal and `:native` subclass with the parent class identifier. At the mapped subclass level select an eligible option, advance again and check its grants. Verify resolved choices offer the correct count and pool; adjudicate unmapped options manually.
- [ ] **Crafts:** open the craft feat and verify instructions and source references. Resolve crafting costs, time and outcomes manually. Targetless `has-reference` annotations are not clickable journal links.
- [ ] **Equipment:** equip a weapon and armor on a copy. Check damage dice/type, properties, range, price, weight and AC change; try attack and damage rolls. Record missing activities separately from stored damage data. Check gear, services, mounts and uncertain rows as journal references, not invented Items.
- [ ] **Adversaries:** copy an NPC into the world. Compare six scores, size, AC, HP, CR, movement, senses, skills and defenses. Roll supported melee/ranged attacks and damage; compare modifiers, dice and types. Check embedded traits, actions and reactions against biography. Apply conditional defenses and prose-only riders manually, never as blanket bonuses.
- [ ] **Journals:** search for an index, chapter, page and static reference table. Follow index → chapter → page. Compare heading, citation, column order, row alignment, sidebars and page boundaries. Check rules, journeys, fellowship, setting and GM material for omissions or spillover. A readable grid need not be rollable.
- [ ] **RollTables and rewards:** for each emitted RollTable check formula, nonblank results, ranges and weights against source. Check every attainable total for missing or overlapping rows; draw on a copy and compare the selected row. A text result does not award inventory automatically.
- [ ] **Links and access:** as GM follow required and available optional journal links and advancement UUIDs to the intended pack **and entry**, not just a document that opens. Missing required targets are failures; log optional warnings separately. As a real player open an allowed target and try restricted journals, tables and GM-only packs via search and direct links. Require denial without content leakage and no importer control.

**Coverage caveat:** [P16 audit](P16_AUDIT.md) found different integrated and fresh inputs. Fresh name matches were 4/6 cultures and 34/37 virtues. Check identities by page before calling these omissions or aliases. The frozen inventory is partial; clean links cannot prove missing source material was imported.

## Separate checklist — server restart persistence

- [ ] Before shutdown save per-pack indexes and read back documents individually. Record entry → document IDs, revisions/baselines, child IDs and counts, table ranges/weights, link targets and permissions. Save the test character's level, grants and choices. In B only, mark one disposable document with a harmless GM edit and record its prior baseline.
- [ ] Confirm other users are out. Have the authorized operator stop and start the **Foundry server process**. Record stop/start evidence. A tab refresh, rejoin or world reload is insufficient. If unavailable, mark blocked.
- [ ] Rejoin before any re-import. Fetch fresh indexes and documents; compare the snapshot including page, result and NPC Item IDs. Reopen the character, repeat a roll, table draw on a copy, link checks and player allow/deny tests. Verify the B edit survived.
- [ ] Repeat identical import to A in <60 s with all unchanged. Replay B separately: confirm the edited record is protected, not overwritten or silently re-baselined. Recheck child identities and destination-local links. Remove only authorized disposable test copies and log out.

## Failure or blocked-check template

```text
Check / status / severity / date:
Build / mapper / Foundry / dnd5e / browser / role:
Run label / manifest digest / destination / type / private record alias:
Starting state / exact actions / phase and chunk / restart evidence:
Expected behavior or strict target:
Observed behavior / inspected vs expected / counts / timing / memory method and delta:
Impact (lost edit, duplicate, wrong grant, exposure, etc.) / reproducibility:
Private evidence location / containment or restore / retest needed:
```
