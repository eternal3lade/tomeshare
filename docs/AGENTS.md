# Agent Working Notes

Read first: `docs/ARCHITECTURE.md`, `docs/CONTENT_HANDLING_POLICY.md`, `PROJECT_STATUS.md`, `DECISION_LOG.md`.

Hard rules for any agent working in this repo:

1. **Never commit** PDFs, extracted book text, generated compendiums, or diagnostics containing copyrighted content. Proprietary data lives in the external workspace (`F:/Projects/TomeShare-workspace` or the path in `~/.tomeshare/config.json`).
2. Test fixtures must be synthetic and carry `"synthetic": true`. CI enforces this.
3. `packages/core|pdf|schema|profiles` must stay Foundry-free (no `foundry`/`game`/`CONFIG` globals). Adapter = pure data in/out.
4. Deterministic extraction only in the customer pipeline; no AI calls, no network calls.
5. Do not modify Foundry core, the dnd5e system, or existing production worlds (`trials-of-saruman`, `felgrim`, `spensers-game`). Testing happens in the isolated dev world `tomeshare-dev`.
6. Milestones are sequential (P00→P06). Work on feature branches; commit only after `pnpm lint && pnpm typecheck && pnpm test` pass. Update `PROJECT_STATUS.md` + `DECISION_LOG.md` in the same commit.
7. No hardcoded copyrighted descriptions in code or profiles — profiles encode structure/rules only.
8. Windows host: paths like `F:/...` native; git-bash tools need POSIX paths. `pnpm` via npm global.

Commands: `pnpm install` · `pnpm build` · `pnpm test` · `pnpm lint` · `pnpm typecheck`.
