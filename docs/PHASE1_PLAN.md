# TomeShare Phase 1 · From one owned PDF to a usable Foundry library

**Historical execution plan · 2026-12-17 · baseline `706962a` · P20 closed.** Continue with [P21–P29 in the overall roadmap](ROADMAP.md).

## What a GM should be able to do

1. Select a local LOTR Core PDF, verify the edition and run a single documented extraction command without editing scripts. Review expected and actual coverage, warnings and source pages locally.
2. Choose the full book or selected sections. Preview required dependencies, destinations, proposed changes and conflicts before writing anything. Import into a clean world without hand-editing JSON, copying files into module source or touching a database.
3. Browse a linked book, drag supported options and equipment onto a character, open a usable NPC and roll supported attacks and random tables. Distinguish reference text from working mechanics at a glance.
4. Cancel, resume, restart Foundry and re-import corrections into the same library without duplicates or silent loss of GM edits. Get a useful local report when something needs attention.

**Release target:** one supported Core edition, one local extraction CLI and one installable content-free module. Target the Phase 0 test pair (Foundry 14.371 / dnd5e 6.1.2); retest before widening support. No promise of other PDFs, editions or systems. No guided builder, adventure conversion, cloud services, AI, DRM bypass, bundled book art, automatic translation or universal rules automation. See [roadmap](ROADMAP.md).

## Baseline and decisions to make

- [P01](P01_LAYOUT_REPORT.md) measured 240 PDF pages, 234 with embedded text, six image-only and two spreads. These are page counts, **not** an entry inventory. [P04](P04_PROFILE_REPORT.md) and [P06](P06_COMPLEX_CONTENT_REPORT.md) are samples, not coverage estimates.
- [Phase 0 audit](PHASE0_AUDIT.md) and [P07](P07_IMPORT_INTEGRITY.md) establish the starting point: stable identity, mixed packs, same-ID refresh and whole-document protection. They do not prove complete extraction, reliable bulk recovery, removal of omitted fields, live table persistence or full automation.
- **P08 scope decision:** freeze what each source unit must become before tuning profiles. Show the owner every proposed exclusion, reference-only downgrade and ambiguous case. A missing parser is not a valid exclusion.
- **P09 compatibility decision:** preserve v1 readers and identity vectors. Prefer a separately versioned transport manifest. Introduce a registered v2 if new kinds or semantics cannot safely fit v1. Record the choice and migration examples in the [decision log](DECISION_LOG.md) before dependent work.
- **P10 delivery decision:** default to a content-free module plus GM-created world packs. Resolve the older [P02 packaging question](P02_FOUNDRY_API_REPORT.md) by testing a clean install and restart. If the target requires portable generated packs, decide that explicitly before scaling; never ship populated packs with the software.
- **P20 release decision:** deliver evidence and known limits for review. A passing synthetic suite alone cannot authorize a full-book claim.

## How coverage is measured

Build a private, independently reviewed inventory from the local PDF, outline, printed contents, visual page sweep and explicit section boundaries. Do not generate expected counts from the parser under test. Give each source unit a local key, PDF page/half and printed page where available, section, parent, kind, expected output roles, dependencies, fidelity target, review state and exception reason. Keep titles and source text local. Track shared entries once and references separately. Version the inventory; explain every denominator change.

- **Page accounting:** classify every PDF page and both sides of spreads; distinguish content, navigation, front/back matter, decorative and unreadable. Inspect all image-only pages. A page with necessary rules requires local review or manual transcription, not a silent pass.
- **Unit coverage:** matched expected units meeting their assigned fidelity / all in-scope expected units. Report by section and kind, plus missing, unexpected, duplicated, split, merged and excluded units. A zero denominator is N/A. A journal containing a list does not satisfy an expected collection of native Items.
- **Output reconciliation:** map source keys to expected standalone documents, embedded children, journal sections and links separately. Compare against actual IDs and persisted fields after restart. Do not use a document count as a proxy for completeness.
- **Fidelity:** R = readable, linked reference with provenance; N = structured native document with correct sheet fields and usable placement; A = N plus an explicitly named mechanic exercised in Foundry. Assign a minimum per unit. Report each level separately. A descriptive attack is not a rolled attack.
- **Review:** check all identities, relationships, numerical fields, progression rows, dice ranges and flagged boundaries against independent local expectations. For prose, inspect first/last units per section, every layout exception and a reproducible 10% sample per remaining kind (round up, minimum one if present). A substantive error expands review to the entire affected rule/layout family. Publish sample size and defects, not a claim that every word was checked.

## Delivery sequence

Close milestones in order. Each section names the primary work area and the evidence required to advance. Prototype the import path early; repeat each content slice through extraction, mapping, live use and re-import rather than postponing integration to the end.

### P08 — Inventory and coverage baseline · profiles / QA

- Verify fingerprint and PDF-to-printed page offsets. Compare contents, visual pages and flow independently. Include multi-page records, sidebars, appendices, repeated names, irregular tables and art-only pages. Record uncertain classifications instead of guessing.
- Produce a private inventory, a synthetic inventory fixture and a count-only coverage report. Establish the priority of each gameplay mechanic and identify actual content families, including any not listed below. Measure baseline run time, output size and peak memory on the test host.
- **Exit:** 240/240 pages accounted for on the known file; every expected unit has a disposition and owning milestone. A synthetic missing unit, duplicate, unexpected unit and wrong output role each fail reconciliation. Resolve scope exceptions before freezing the baseline. Estimate remaining work from measured family counts and layout variants, not page count alone.

### P09 — Schema, identity and transport · schema / core

- Audit the eight existing kinds in [v1](../packages/schema/src/v1.ts) against P08. Define equipment, progression, choices, tables, activities, links, media references and source spans without embedding Foundry objects in extraction records. Keep source data distinct from optional adapter mechanics.
- Preserve existing IDs. Detect same-kind normalized-name collisions before output; resolve genuinely distinct records with an explicitly versioned, stable source key, never encounter order or page position alone. Distinguish shared references from duplicates. Reject unresolved collisions and unknown versions.
- Define a manifest with book/edition, profile, schema and mapper versions, stable library key, ordered chunk IDs, sizes, digests, entry IDs, dependency edges and counts. Separate library identity from selected bundle membership. Define mapper-only migration and stale-field review rules; do not automate deletions.
- **Exit:** round-trip old samples and new synthetic families, validate exported schemas, reject corrupt/mixed/duplicate inputs, and prove identical IDs across chunking, selection and ordering. Record the compatibility decision and migration tests.

### P10 — First usable end-to-end import · CLI / module

- Replace sample-specific invocation with one configurable local command supporting inspect, extract and validate. Check edition, permissions and external output location. Produce a local manifest, chunks and redacted summary. Accept previous v1 bundles through a compatibility path.
- Install a clean build in `tomeshare-dev`. Use a local file picker, explicit stable destination, GM-only dry run and per-kind counts. Verify prerequisites before writes. Prove a mixed example with a feature, journal, NPC and synthetic RollTable before expanding profiles.
- **Exit:** fresh installation, preview with zero writes, first import, usable table draw, identical replay and server restart all verified. Prove an invalid last chunk causes no writes. Set measurable time, memory and responsiveness budgets for P17 from this run and the P08 inventory. Resolve packaging here.

### P11 — Reading order and text integrity · PDF / profiles

- Recheck the [flow boundary](../packages/profiles/src/flow.ts) against the full corpus. Fix lost spaces with glyph-gap evidence, distinguish true hyphens from line breaks, handle wide headings, continued columns, captions, running edges, small print, callouts and table regions. Keep coordinates for local review.
- Implement explicit section starts/stops and continuation rules. Track unclaimed or multiply claimed blocks and differences from P08. Preserve original flow and corrections separately so changes are reproducible.
- **Exit:** synthetic PDFs cover each observed layout class; compare representative overlays and all flagged transitions locally. No unexplained lost or duplicated content regions. P04/P06 sample IDs remain stable and any changed text is reviewed.

### P12 — Character origins and features · profiles / adapter

- Expand all inventoried heroic cultures, backgrounds, common and culture-specific virtues, traits, proficiencies, rewards and related choices. Preserve restrictions and parent relationships. Keep the P06 culture journal and feature identities. Add a distinct linked native option only where its meaning and source support it; never silently convert a journal into an Item.
- **Exit:** reconcile every assigned unit and child, check duplicates from shared traits, open references and drag representative options from each supported family to a scratch character. Verify displayed effects separately from applied effects. Retest same-ID corrections and protected GM edits.

### P13 — Callings and progression · profiles / adapter

- Map inventoried class and subclass equivalents, level tables, grants, prerequisites and choices. Distinguish fixed grants from alternatives. Build links by stable logical ID, not display name. Preserve unsupported choices as explicit reference instructions pending disposition.
- **Exit:** compare every progression row to its local expectation. For each distinct progression pattern exercise initial selection, a grant, a choice and a later level where present. Check no double grants on re-import. Do not claim automatic leveling for manual steps.

### P14 — Equipment and treasure · profiles / adapter

- Parse weapons, armour, gear, valuables and other inventoried item families. Join table rows to explanatory prose, keep variant identity, units, costs, damage, properties and restrictions. Distinguish missing from zero. Route non-item rewards to their P12 owner.
- **Exit:** reconcile source rows and variants; verify each item subtype on a scratch sheet. Exercise equipping, armour changes and supported weapon rolls. Reject speculative conversions; require an explicit disposition for incompatible currencies or mechanics.

### P15 — Adversaries and other actors · profiles / adapter

- Expand all stat-block families, including variants and non-hostile actors where present. Validate abilities, defensive values, HP, movement, senses, skills, fractional CR, traits, actions, reactions and attacks. Preserve custom mechanics in readable form. Implement only activities whose inputs are independently verified.
- **Exit:** compare every required stat and child count. Open, place and roll representative attacks and damage for every supported pattern. Repeat with corrected text, changed child layout and a GM edit; stable children retain IDs, ambiguous changes are protected. Include automated round-trip tests for Actor children.

### P16 — Reference book, tables and navigation · profiles / adapter / module

- Cover remaining rules, GM material, setting, journeys, fellowship procedures, examples, sidebars and appendices according to P08. Build chapter/section navigation, stable folder order, page anchors and links to canonical records. Distinguish static grids from random tables. Preserve headers, notes, ranges and weights.
- Resolve logical links to real document IDs after creation. Handle cycles and missing optional targets explicitly. For partial imports include required dependencies or stop before writing. Verify access as GM and player so player links cannot expose restricted content. Finalize managed baselines only after link writes are verified.
- **Exit:** no missing required links or unowned in-scope units. Check dice-domain boundaries, intentional overlaps and gaps, live draws, stored result IDs, revised results and restart persistence. Test links through a clean second destination, not only cached UUIDs.

### P17 — Bounded imports and recovery · core / module

- Stream manifest chunks with bounded reads, bounded writes and indexed existing-document lookup. Avoid reading every pack document into memory. Validate the complete input in a read-only pass; recheck each chunk digest on use. Bind checkpoints to world, library, manifest digest, destination and mapping version.
- Support progress, cancellation between batches, retry and resume. Track planned, written, linked, baseline-stamped and verified states. On uncertain acknowledgement, read back by identity before retrying. Never bless an unknown partial write as the GM's baseline. Quarantine conflicts. Reject stale checkpoints, block overlapping runs and document the single-writer limit.
- **Exit:** test full inventory and a synthetic workload at ten times its entry count, including a large individual document. Record throughput, peak memory, batch size and cancel latency against P10 budgets. Interrupt before/after create, during child update, link and stamp; reload and reconcile. No duplicate writes, hidden failures, lost edits or unbounded queue growth. Document backup and restore; resume is not rollback.

### P18 — GM review and safe revisions · module / UX

- Provide section selection, dependency preview, destinations, progress, conflict reasons, local source-page lookup and an exportable redacted summary. Distinguish new, unchanged, changed, GM-edited, legacy, ambiguous, missing-from-source and failed records. Explain mapper-only differences and omitted fields; never silently remove data or overwrite a local edit.
- Provide a non-destructive comparison path in a separate library. Block incompatible or locked destinations and unauthorized users. Make preview invalidation explicit when source or destination changes. Keep user corrections outside version control and validate them on every run.
- **Exit:** GM completes full, partial, corrected and interrupted flows without console access. Reconstruct documents between runs; metadata-only changes do not cause false conflicts, real edits remain protected. Wrong world, malformed input and unauthorized attempts write nothing. Escape untrusted text and test malformed paths, oversized input and hostile markup.

### P19 — Icons, local assets and translation hooks · module / adapter

- Ship generic icons with recorded provenance; allow optional local user assignments. Validate type, size, safe relative path and missing-file fallback. No automatic book-art export or remote fetching. Keep local asset mappings stable through module upgrades.
- Externalize UI strings. Define a local translation overlay keyed by source ID, field and source revision. Preserve canonical identity, numbers, dice, links and original text. Warn on stale translations. Keep overlay changes distinct from source changes and GM edits.
- **Exit:** clean offline install has no missing icons. Test a custom asset, invalid path and fallback. Switch a synthetic second locale on and off; verify unchanged IDs, intact mechanics, stale-overlay warning and safe re-import. No proprietary media or translated book text in the distribution.

### P20 — Independent full-book acceptance and release candidate · QA / release

- Freeze versions. Run from an empty external output directory and a clean module install. Compare two extractions ignoring declared volatile metadata only. Import the full book into fresh isolated destinations; restart the server, reconnect, read back documents, children, links and managed fields. Repeat partial selection, corrections, interrupted resume and legacy import.
- Require an independent coverage review against the frozen P08 inventory, not an importer self-check. Check player visibility, searchable navigation, sheet use and named mechanics. Compare a fresh import to an upgraded library and explain every difference. Re-run P17 budgets on the final build.
- Deliver the content-free module and CLI build, checksums, dependency/license inventory, installation and upgrade instructions, backup/restore drill, troubleshooting, support matrix and count-only acceptance report. Inspect archive contents and network behavior. Keep real outputs and raw logs local.
- **Exit:** all release criteria below pass. Record exact commit, CI run, package hashes, environment, commands, limitations and review disposition. A failed gate leaves the candidate unreleased.

## Release criteria and evidence

- [ ] Every page classified; 100% of frozen in-scope units meet their assigned R/N/A targets by kind. No unreviewed exclusions, unresolved required fields, unexplained extras, duplicate IDs or broken required links. List approved exceptions separately.
- [ ] Deterministic reruns, valid schemas, provenance on every record, legacy compatibility and explicit failures for unsupported editions. No silent substitutions or invented mechanics.
- [ ] Clean install and server restart preserve expected records, child identities, links and tested behavior. An unchanged replay produces zero document writes; an eligible correction updates only intended records. GM edits and uncertain matches remain untouched.
- [ ] Full-scale and stress runs meet recorded budgets. Recovery tests pass or stop safely with actionable conflicts. No claim of atomic rollback or concurrent-editor safety.
- [ ] No book data in Git, CI, distributed software or external services. Only local Foundry communication during use. Review package contains aggregate counts and synthetic examples only.
- [ ] Zero open blockers: data loss, privacy leak, silent corruption, required coverage gaps, unusable promised mechanics or unrecoverable import failure. Cosmetic issues need an owner and disposition.

## Working rules and handoff

Follow [architecture](ARCHITECTURE.md), [content policy](CONTENT_HANDLING_POLICY.md), [testing standard](TESTING_STANDARD.md) and [working notes](AGENTS.md). `packages/pdf` emits flow; profiles consume flow, never PDF.js. Core and schema stay Foundry-free; the adapter maps data; only the module uses Foundry APIs. Keep source PDFs, text, generated libraries, inventory, local overrides and diagnostics outside the repository under `F:/Projects/TomeShare-workspace`. Use `tomeshare-dev` only. Preserve P05–P07 evidence packs and use new test slugs. Never edit production worlds or system files.

For each milestone: write a failing synthetic case, implement, run the relevant local checks, then `pnpm typecheck && pnpm test && pnpm build && pnpm lint && pnpm format && pnpm format:check`. Inspect the diff for proprietary data. Record the sanitized command, observed counts, remaining failures and next action in `docs/PXX_*.md` and [project status](PROJECT_STATUS.md); log durable decisions, review, verify CI for the exact commit. A planned test is not evidence.

**First work packet, once authorized:** P08 only. Build the synthetic inventory comparison first, prove it detects omissions, then inventory the known PDF locally and present the proposed scope, counts, unknowns and revised effort estimate. Do not expand profiles to make the baseline match existing output.
