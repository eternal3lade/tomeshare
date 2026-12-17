# P01–P06 audit · 2026-12-17

Baseline `acd2e6d`: 66 tests. Audit: 96 tests across nine files. CI now builds the deployable module; lint includes production adapter and application sources.

- P01: unify flow and diagnostic paragraph assembly. Preserve line boundaries with spaces, keep letters when joining hyphenated words, measure consecutive baselines and assign seam text once. Synthetic PDF tests exercise the CLI.
- P02: align NPC skills, fractional challenge ratings, biography, speeds and table result fields with the target system. Preserve attack descriptions. Tests cover mapping, not gameplay automation.
- P03: validate ID inputs, unique entries, provenance, page order and positive weights. Fixed vectors protect existing hashes. Previously accepted inconsistent records now fail validation.
- P04: retain complete standalone names. Local PDF pages 78–95: six virtues detected, three exported, stable IDs.
- P05: validate bundles and preflight all destinations before writes. Reject locked or incompatible packs. Report per-pack counts and check individual identities after import. This is not transactional: an unexpected server failure can leave partial writes.
- P06: separate foreign headings from culture content, exclude prose from adversaries, handle glued stats and internal action headings. Local PDF pages 28–46 and 148–166: one culture with nine traits and three features, one adversary with five traits and two attacks. Both samples passed schema validation without profile warnings.

## Live verification

Foundry 14.371 / dnd5e 6.1.2, `tomeshare-dev`, rebuilt module import function. Fresh `tomeshare-audit04` and `tomeshare-audit06` destinations: six Items, one single-page JournalEntry and one NPC across four packs. NPC biography populated, HP 60, CR 3, two structured attacks. Second pass skipped all eight with no creates or updates. Original proof packs were not targeted.

## Limits

Bundle IDs represent membership, not text revisions. The importer skips an existing entry with the same bundle ID even if the text changed. Use a fresh pack for extraction comparisons. A future refresh policy should distinguish source changes from manual GM edits. This run did not test full-book coverage, server restart, persisted RollTables or attack automation.
