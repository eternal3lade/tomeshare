# P15 actor audit — 2026-12-20

Compared the local P15 c run to the frozen P08 inventory by trimmed, case-folded name. All 22 expected names present, 5 additional names, 27 distinct actors. 26 have numeric AC, HP and CR; one is table-driven. Baseline: 341 tests passing.

Mapper 1.7 loses size, promotes conditional damage clauses to unconditional defenses (9 actors), and assigns IDs to traits and reactions but not attack items. Additive re-imports also need collision checks against retained child IDs.

Mapper 1.8 maps size and normalizes the British spelling of paralyzed (3 actors). Only complete unconditional clauses become native defenses. Conditional clauses remain in the biography for manual adjudication. Attack items have deterministic IDs. Re-import refuses additions colliding with old or newly assigned IDs.

Replayed the extracted chunks twice through the built adapter: 27 deterministic actor payloads, 142 unique-within-actor children, 79 activities. Checked extracted ability values, numeric AC/HP/CR, sizes, child counts and conditional physical defenses. Build, typecheck, lint, formatting and 344 tests passed. This compares mapping to extracted data, not a new PDF transcription or live compendium update.
