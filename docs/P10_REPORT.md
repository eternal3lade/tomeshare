# P10 Report — first usable end-to-end import

Date: 2026-12-17 · Branch: `phase1-full-book` · Plan: [PHASE1_PLAN.md](PHASE1_PLAN.md) P10

## P07–P10 audit — live acceptance pending

- P07: preview reports protected edits and incompatible embedded IDs. A failed baseline check stops further writes; it does not roll back earlier writes.
- P08: pending families are N/A. Frozen adversary/npc and culture/culture labels accept their schema representations (adversary and background) only within those families. No frozen inventory edits.
- P09: stricter ID collision handling, dependency edges, chunk ownership and closure. Shared references retain identity.
- P10: the CLI and importer compare chunk book metadata to the manifest. Synthetic importer tests verify a corrupt final chunk causes zero writes.

## Local workflow

Use a fresh, absolute, writable directory outside the repository. Regenerate legacy flows without a PDF fingerprint. Omit `--library-key` for automatic derivation. The commands are `inspect`, `extract`, `validate`; there is no `pack` command.

```sh
node packages/pdf/layout.mjs "$pdf" "$out" --flow
node packages/cli/dist/main.js inspect "$out/flow.json" --pdf "$pdf"
node packages/cli/dist/main.js extract --book lotr-core --edition one --pdf "$pdf" --flow "$out/flow.json" --out "$out" --profile-data "$profile" --inventory "$inventory"
node packages/cli/dist/main.js validate "$runDir" --inventory "$inventory"
```

## GM playtest — existing P10 packs

The GM verified canvas placement, a synthetic RollTable draw with results, and the sampled NPCs’ AC, HP, CR, abilities, speed and passive perception. The culture journals displayed correctly. These observations do not certify every entry.

- Dry run closed silently because the successful report went to the console. Require visible destination and action counts without writes.
- Adversary actions were text only. Require clickable attack and damage rolls with correct totals and damage types, not just a populated biography.
- Keep culture journals. Require a separate droppable option tested on a fresh character: check movement, size, skills, languages and proficiencies, restrict virtue choices to eligible options and verify no duplicate grants on replay.

## Evidence and limits

Local full-PDF smoke test with one additional synthetic table: 61 entries, 3 chunks, 27 edges. Transport validation passed. Of 79 frozen units, 29 matched by name and compatible kind, 50 missing; 32 outputs lacked inventory names, including the test table. Five incomplete-score warnings need review. Matching is not proof of text fidelity.

Before signing off P10, verify the clean installation, picker, preview, mixed import, draw, replay and restart in isolated Foundry data. Record P17 performance budgets per the plan. Do not set a default world in the normal desktop configuration.
