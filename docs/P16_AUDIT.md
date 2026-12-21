# P16 independent audit · December 20, 2026

**Exit not met.** Against [P16](PHASE1_PLAN.md#p16--reference-book-tables-and-navigation--profiles--adapter--module), the integrated artifact closes its emitted navigation graph and covers the available text flow. Neither proves ownership of all required source units. The separate fresh artifact materially changes coverage and is not the input to the recorded live checks. Player isolation and server-restart persistence remain open.

## Evidence boundary

Offline, real external workspace, Node 26.12.1, HEAD `c06ae05` plus a changing working tree. No extraction, build, browser, import or server operation. Counts below are from existing chunks, the matching-fingerprint P12 flow, frozen P08 inventory and local compiled validator/adapter. Source review includes uncommitted files; neither HEAD nor the manifest mapper label (`dnd5e-p07-1` in both) pins the tested module build. Adapter source declares `1.9`. Do not transfer prior live results to a changed importer.

| Independently counted                   |      p16-integrated |     p16-fresh-audit |
| --------------------------------------- | ------------------: | ------------------: |
| Validated chunks / unique entries       |            26 / 606 |            27 / 640 |
| Features                                |                 118 |                 152 |
| Mapped documents, not stored documents  |                 640 |                 674 |
| Item / JournalEntry / Actor / RollTable | 179 / 412 / 27 / 22 | 213 / 412 / 27 / 22 |
| Required / optional journal links       |           693 / 675 |           733 / 675 |
| Missing required / optional targets     |               0 / 0 |               0 / 0 |
| Distinct required targets               |                 605 |                 639 |
| Manifest edges (different metric)       |                 809 |                 849 |
| Frozen matched / missing of 79          |             46 / 33 |              74 / 5 |
| CLI unexpected / ghosts                 |           539 / 560 |           545 / 566 |

**Do not confuse 640 fresh entries with 640 integrated documents.** Both have 143 equipment, 262 journals, 27 adversaries, 12 subclasses, 16 backgrounds, 6 classes and 22 tables. Mapping can yield multiple documents per entry. Eight `has-reference` craft annotations per run have no target by design (`packages/profiles/src/lotr-core/crafts.ts`, lines 260–267); they are not eight broken navigation links. Other relationship roles are not included in the journal count.

## Coverage and navigation

- Independent normalized-name join, integrated → fresh: culture 4/6 → 4/6, calling 6/6 → 6/6, craft 8/8 → 8/8, virtue 6/37 → 34/37, adversary 22/22 → 22/22. No multiple name hits. All six culture companion Items mapped in both runs, but only four parent names matched frozen units. Resolve the two identities and remaining virtue gaps by source occurrence before claiming omissions or accepting aliases. Neither unexpected nor ghost counts are a count of missing source units.
- [DL-012](DECISION_LOG.md) and `core-rulebook-p08-frozen-1` leave `referenceText`, equipment, reward, NPC and adventure pending. The 79 units do not enumerate required sections, examples, sidebars, appendices or grids. A source-side register with owner, disposition and page span is still needed for rules, GM, setting, journeys and fellowship material. No missing **emitted** target does not test absent records or absent edges.
- Both: 1 index, 11 chapter hubs including front matter, 222 distinct physical page journals. All 2,835 nonblank flow blocks matched page-body text in order, zero mismatched pages. No nonblank flow on 209–210 or 218/221, consistent with exclusions. This checks flow → journal, not PDF → flow or semantic reading order.
- `reference.ts:49–105` groups by 25-point openers and uses the first heading for a page label. Canonical links follow source spans, not mentions. `map.ts:96–117` supplies page anchors and page-based sort. `references.js` builds document UUIDs, not section-fragment links. Multiple sections on one page have no separately demonstrated navigation; same-page sort ties and folder order after replay need checks. Pages without outgoing canonical links: 127 → 118; these are review candidates, not automatic defects.

## Tables

Both runs: 28 static grids (259 rows), 22 rollable tables (204 rows/results). Dice: 12 × 1d12, 3 × 1d6, 5 × 1d20, 2 × 1d3. Across 268 attainable table/total pairs, exactly one inclusive hit each; no out-of-domain endpoints, empty result text or width/weight mismatch found. This is not a live draw test.

`reference-tables.ts:18–36,167–205` requires contiguous ranges to promote a grid. Consequently the passing domain check selects for regular tables. Review intentional gaps/overlaps and missed grids independently. One static header on p. 56 matched a die-token screen. Six static and twelve rollable grids have at least one row whose cell count differs from header width. There is one trailing body block across static grids and three across rollables. These are structural flags, not proof of lost cells or notes. Compare printed headers, merged cells, continuation rows, notes and result text before accepting fidelity.

## Import and live evidence

- Source review: `apps/foundry-module/src/stream.js` registers targets before writes, warns on unavailable optional references and rejects missing required ones before pack creation. IDs precede link writes, allowing cycles. Inspect the verification path before `stamp` alongside `references.js` and `revisions.js`. This supports the design, not a tested guarantee of zero writes on incomplete input. Exercise a missing required target, optional omission, recreated target, cycle and failed read-back against the exact candidate build; confirm no premature baseline.
- [Project status](PROJECT_STATUS.md) reports two destinations, 640 unchanged per replay, 1,368 resolved links and 22 successful draws per destination, plus a retained ID on revision/restoration. **Reported, not independently observed.** External `tools/p16-local.mjs` loads integrated chunks and local dist in memory; its write argument overrides the preview comment. `p16-check.mjs` checks destination prefix and UUID resolution, draws once per table and sums collection sizes. That does not compare each UUID to its intended entry, prove initial emptiness, or compare all stored row IDs across restarts. `p16-revision.mjs` checks one row in the second destination. None was executed here.
- Private journal/table defaults and GM permission guards are not player-session evidence. An empty non-GM sample cannot pass. Verify permitted and denied links as actual GM/player, including direct restricted targets. Capture clean second-destination pre-state and target identity parity. After an authorized server restart compare page/result IDs, ranges, weights, revisions, links, permissions and unchanged replay. A reconnect is insufficient.

## Reproduction (read-only)

From repository root in Git Bash, set `W` to the external workspace. Use existing builds; do not run the browser scripts. The CLI output is filtered to avoid paths, keys and text.

```bash
export W=../TomeShare-workspace
for d in p16-integrated p16-fresh-audit; do
  node packages/cli/dist/main.js validate "$W/runs/$d/lotr-core-one-20261220" \
    --inventory "$W/inventory/core-rulebook-p08-frozen-1.json" |
    node -e 'let x=JSON.parse(require("fs").readFileSync(0)); console.log(x.ok,x.chunks,x.entries,x.edges,x.coverage.summary,x.coverage.ghosts)'
done
```

Independent recount recipe (no reliance on summary files):

1. Parse every `chunks/*.json` per run, flatten `entries`, check length against `new Set(entries.map(e=>e.id)).size`. Group by kind and tags `index`, `chapter`, `page`, `reference-table`. For document counts use `validateBundle(bundle).data.entries` from `packages/schema/dist/index.js` before `flatMap(e=>mapEntries(e,bundle.bundleId))` from `packages/foundry-adapter/dist/map.js`; raw JSON omits defaults. Group by `documentType`.
2. For each frozen `units[]` row count entries with equal `name.toLowerCase().replace(/[^a-z0-9]/g,'')`, grouped by inventory family, then check kinds and companion parents (`flags.tomeshare.entryId` ending `:culture`). Treat name hits as candidates only. Count `reference` and `optional` separately in `links`, anti-join each target to the ID set and cross-check mapped `flags.tomeshare.references`.
3. In `extracts/p12/flow.json` compare `fingerprint` to manifest `book.fingerprint`. Sort `flow` numerically by page then half; group nonblank block texts by page without trimming stored values. Compare each ordered array exactly to `body.map(b=>b.text)` for its page-tagged journal at `provenance.pages[0].start`.
4. For each reference table compare every `body[0].rows` width to `body[0].header.length`, sum `body.length-1`, screen static headers with `/\bd\d+/i`. For each `1dN` count results satisfying `min <= total <= max` for every integer 1 through N; check bounds, nonblank text and `weight === max-min+1` separately. Keep all source text, IDs and diagnostics outside the repository.
