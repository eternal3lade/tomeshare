# P17–P19 importer safety audit

Starting point: `16a67e4`, clean `phase1-full-book`, `pnpm test` 447/447 (37 files). Local synthetic importer only; no deployed data or live world. Concurrent picker work is outside this audit.

## Findings before fixes

`stream.js` used separate preview, active-pack and orphan-pack filters. The first omitted orphan packs, the second retained remapped identities across packs, and the third ran inside each job before later verification. None checked persisted edits before deletion. Manifest library identity is independent of selection (transport v1), so absence alone cannot prove retirement.

Synthetic red runs reproduced all nine initial failures, including deletion of edited, locked and unstamped orphans, deletion despite a protected replacement, and success without confirmed document deletion. Further red cases reproduced ambiguous same-pack subtypes, a lost baseline between planning and update (snapshot intentionally masks that field), and a replacement changed during final verification.

## Fixes and limits

- Preview and apply use one world-pack filter. Reject duplicate identities within a pack regardless of Item subtype. Cross-pack remaps remain valid. Verify every active job before cleanup, compare the replacement again, and confirm each deletion by ID. Edited, locked, unverified or protected candidates are preserved and counted.
- Compare the baseline separately before updating. Keep checkpoint and hash formats unchanged.
- A single bundle remains authoritative for its own bundle ID unless the caller sets `opts.partial` or `input.partial`. Manifest runs only retire proven remaps; genuinely dropped IDs remain for manual review. A subset masquerading as an authoritative single bundle cannot be distinguished automatically. No new UI or wire field.
- Read checks are not server-side transactions. A different client can race the final read. No live world, deployment, process restart, or renderer performance acceptance attempted.

## Verification

`pnpm exec vitest run tests/auditImporter.test.ts` covers 13 cases including replay and partial-bundle retention. Targeted ESLint passed. The integrated run exposed a fixture conflict in `tests/import.test.ts`: the old gear page was inserted with identity flags only. Seed it through a prior synthetic journal import to prove an unedited baseline; do not authorize deletion solely by mapper version. That fixture is outside this audit's edit scope.
