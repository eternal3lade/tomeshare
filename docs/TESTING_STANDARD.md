# Testing Standard

## Layers

1. **Unit (vitest)** — schema validation, ID derivation, duplicate detection, profile rules against **synthetic fixtures**. Run on CI, Windows, everywhere. No PDF, no Foundry.
2. **Synthetic-PDF (vitest)** — generated PDFs produced in-test (e.g. via a tiny PDF writer) exercise `packages/pdf` layout logic. Committed fixtures may not be real-book artifacts.
3. **Real-PDF (local only)** — `tools/diagnose.ts` against the user's actual PDFs; results stay in the external workspace. Never CI.
4. **Foundry integration (live)** — headless Foundry + CDP harness (proven workflow from arcana-eriador): import → verify documents in the `tomeshare-dev` world, drag-drop onto sheets, restart persistence. Evidence recorded in `PROJECT_STATUS.md`, never in pack files with book text.

## Rules

- Every milestone lands with failing-first tests where practical.
- A fixture file without `"synthetic": true` fails CI (policy test).
- Integration evidence = command + observed output, logged in PROJECT_STATUS.md.
- Flaky tests are bugs: fix or quarantine with a linked issue.
