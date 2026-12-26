# P20 — real PDF replay and frozen inventory

**Blocked on five inventory identities.** Evidence: `F:/Projects/TomeShare-workspace/p20-proof-hGBRk9/` (working tree based on `16a67e4f32e01cb24406bdcd99621c8ad9b15bd7`, not release sign-off). Concurrent PDF code edits were observed during development. The reported pair passed the before/after input and build snapshot check. Rerun on freeze.

## Rerun (Git Bash, installed workspace dependencies)

```bash
cd F:/Projects/TomeShare &&
pnpm exec tsc -b --force &&
pnpm exec eslint tools/p20-proof*.mjs &&
node --test tools/p20-proof.test.mjs &&
node tools/p20-proof.mjs
```

Keep the build idle. The driver prints a fresh `F:/Projects/TomeShare-workspace/p20-proof-XXXXXX` directory. Inputs relative to that workspace's parent of the run directory:

- `sources/The Lord of the Rings Roleplaying - Core Rulebook.pdf`
- `inventory/core-rulebook-p08-frozen-1.json` (SHA-256 pinned in driver)
- `profile-data/lotr-core-one.json`

`freeze.json` records actual hashes. Each side runs full layout with `--flow`, real extract and manifest+chunks validation with inventory. Exact arguments, exit codes and streams: `{A,B}-{layout,extract,validate}.json`. No cached flow or synthetic tables. Exit 0 requires deterministic validated output, no gaps and no unexpected journal exceptions. Exit 1 with `result.json` means inspect failed gates; no result means incomplete proof. Keep all run files private.

## Comparison

Both: 240 PDF pages in order, 640 entries, 27 chunks, 849 edges, validation OK. All 31 relative files compared; 29 raw differences, zero normalized differences. See `{A,B}-files.json` for both SHA-256 inventories. Layout and flow are byte-identical. No sorting of entries, filtering of unknown files or removal of nested timestamps.

Only volatile fields: top-level manifest/chunk `generatedAt` (canonical ISO), summary `timing.totalMs` and `timing.peakRssMb`, and invocation-specific absolute `runDir`/`manifest` in CLI JSON. Each raw chunk digest and byte count is checked first; replace only the dependent manifest digest with the normalized chunk hash. Require exact pretty-JSON serialization before normalization. Compare extract JSON to its summary, validation JSON after path verification, layout stdout and all stderr, plus independent coverage reports. No live Foundry writes or playability claims.

## Independent join

Read raw entries from manifest chunks, not CLI coverage. Trim and lowercase only; require exactly one same-name candidate with the expected kind and tag. No alias credits. Zero-based frozen `units` indices below are all missing matches, not necessarily missing source content. Resolve against occurrences before accepting aliases.

| Family    | Kind / tag                  | Matched | Gap indices | Extra candidates |
| --------- | --------------------------- | ------: | ----------- | ---------------: |
| Culture   | background / heroic-culture |     4/6 | 1, 5        |                2 |
| Calling   | class / calling             |     6/6 | —           |                0 |
| Craft     | feature / craft             |     8/8 | —           |                0 |
| Virtue    | feature / virtue            |   34/37 | 20, 46, 47  |                6 |
| Adversary | adversary / adversary       |   22/22 | —           |                5 |

74/79 matched; no duplicate or wrong-kind/tag hits. Of 566 unmatched outputs, 13 are candidates in frozen families. Extras are reported, not failures. Equipment, reward, npc, referenceText and adventure lack frozen denominators. This is not a whole-book completeness percentage.

## Journal audit

Offline adapter on schema-parsed entries: 323 journal-producing entries, including 262 journal sources and 34 Item companions (16 backgrounds, 12 subclasses, 6 classes). Of 143 equipment entries, 116 produce Items. All journal-only equipment exceptions by zero-based `mapping` index:

- Services (24): 27, 34, 47, 56, 99, 102, 106, 166, 181, 224, 239, 240, 242, 385, 415, 416, 436, 442, 455, 463, 490, 543, 550, 563.
- Mounts (3): 257, 345, 387.
- Unexpected: none. Only service and mount equipment references are allowed.

`A-coverage.json` and `B-coverage.json` contain complete named lists with keys or IDs and mapper warnings. Inspect locally (replace the root after rerun):

```bash
cd F:/Projects/TomeShare-workspace/p20-proof-hGBRk9
node -e 'const r=require("./A-coverage.json");for(const k of ["gaps","extras","exceptions","unexpected"])console.table(r[k])'
```
