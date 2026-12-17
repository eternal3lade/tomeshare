# P07 · Import integrity and revision management

Use the same explicit destination slug for each revision. The default slug follows bundle membership, so a different selection can otherwise target a new pack. Use localhost or HTTPS for Web Crypto.

## Live test · 2026-12-17

Foundry 14.371 / dnd5e 6.1.2, isolated world `tomeshare-dev`, `tomeshare-p07-verified` packs. The local P06 sample was changed in memory with a synthetic paragraph on every entry, without changing bundle or entry IDs.

1. Import five documents into three packs. Repeat: zero writes.
2. Rename one Item as GM. Import revised source: four updates, one protected edit. All five IDs survived. The four unedited documents contained the correction; the edited Item retained its name and original text.
3. Repeat and reconnect: no additional writes. One journal page and five embedded NPC traits remain. An earlier diagnostic pack (`tomeshare-p07-check`) demonstrated that missing child IDs append duplicates; it is not acceptance evidence.

## Boundaries

Protection is per document, not field merging. For conflicts, compare with a fresh pack rather than overwriting the original. No automatic deletions, rollback, concurrent writer guarantee or migration of legacy baselines. Updates are Foundry patches, not replacements: omitted fields may persist. A mapper-only change does not change the source digest. Live coverage excludes RollTables.
