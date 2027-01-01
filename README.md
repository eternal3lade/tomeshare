# TomeShare

Local-first tabletop RPG PDF → Foundry VTT compendium importer. Phase 0 proof of concept targets **The Lord of the Rings Roleplaying 5e** (user-supplied PDF) on **Foundry VTT 14 + dnd5e 6.1.2**.

Instead of pulling from a third-party rules database (cf. Plutonium + 5eTools), TomeShare extracts from **PDFs the end user legally owns**, entirely on their machine, and produces native Foundry compendiums with full source provenance.

Non-negotiables: all PDF processing local · no copyrighted content in this repository · deterministic extraction (no mandatory AI) · native Foundry documents and APIs · no modification of Foundry core, the dnd5e system, or existing production worlds.

**Start here:** `docs/PROJECT_STATUS.md` (current state), `docs/ARCHITECTURE.md`, `AGENTS.md` (working rules for humans and agents), `docs/CONTENT_HANDLING_POLICY.md`.

## Layout

```
packages/
  core/            extraction engine (Foundry-free)
  pdf/             PDF.js extraction + diagnostics
  schema/          versioned platform-independent content schema (zod)
  profiles/        book-specific extraction profiles (rules, not prose)
  foundry-adapter/ schema → Foundry document payloads (pure data)
apps/foundry-module/  the Foundry module UI + pack writer
tests/             synthetic-fixture tests (CI)
tools/             local-only utilities (diagnostics, overlays)
docs/              architecture, policies, decisions, status
```

Proprietary material lives outside the repo in the local workspace:
`F:/Projects/TomeShare-workspace/{sources,extracts,diagnostics,compendiums}`.

## Quick start (development)

```
pnpm install
pnpm build
pnpm test        # synthetic fixtures only — always safe to run
```

## Relationship to arcana-eriador

`arcana-eriador` (private, local) extracts from free SRD-derived Trials of Saruman text. TomeShare generalizes that pipeline into a reusable engine: the same native-activity/advancement wiring becomes a per-user generator driven by the user's own PDFs.
