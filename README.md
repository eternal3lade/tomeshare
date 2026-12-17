# TomeShare

A Plutonium-style [Foundry VTT](https://foundryvtt.com/) module for **Lord of the Rings 5e** — but instead of pulling from the 5e Tools database, content is extracted from **PDFs the end user owns**.

## The idea

[Plutonium](https://github.com/Dysrey/plutonium) ships a curated data pipeline: it ingests 5e Tools JSON and builds Foundry compendia. TomeShare inverts the source of truth:

- **End user provides the PDFs** (core rules, expansions) under a license they hold.
- **Extraction** (rules text → structured item/actor data) happens per-user, on their machine, via a local toolchain.
- **TomeShare** provides the schema, extractors, pack-building tooling, and the Foundry module that consumes the generated packs.

This keeps us clear of redistributing copyrighted rule text in the repo, and keeps packs honest about provenance (every document records its source PDF + page).

## Relationship to arcana-eriador

`arcana-eriador` (local, closed) extracts from the free SRD-derived text of *Trials of Saruman*. TomeShare generalizes that pipeline: the same activity/advancement wiring (native dnd5e attacks, ItemChoice advancements, effect schemas) becomes a reusable, per-user generator.

## Architecture (planned)

```
tomeshare/
├── module/arcana-eriador-style module.json  # Foundry v14 manifest
├── extractor/                # PDF → structured JSON (per-user, local)
│   ├── sources/              # user drops owned PDFs here (gitignored)
│   └── schema/               # intermediate data contracts
├── scripts/                  # idempotent source fixers / generators
├── packs/                    # generated compendia (build output)
└── docs/                     # schema specs, license policy
```

## Status

- [x] Repo created
- [x] Project scaffold
- [ ] License/policy doc: what the user-supplied-PDF model permits us to ship
- [ ] Intermediate schema v0 (items, actors, advancements, provenance fields)
- [ ] PDF text extraction spike (target PDF TBD)
- [ ] First vertical slice: one weapon entry end-to-end (PDF page → live Foundry attack)

## Conventions

- All generator scripts are **idempotent** (re-running produces zero diffs).
- Compendium sources live as loose JSON under `_source/`; packing uses `fvtt` CLI.
- Live validation via headless Foundry + CDP (see arcana-eriador workflow).
