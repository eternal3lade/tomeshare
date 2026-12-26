# Dependency Licenses

Compatibility requirement: proprietary commercial distribution. Permissive licenses only (MIT, ISC, Apache-2.0, BSD). Copyleft (GPL/AGPL) dependencies are not allowed in shipped code.

| Dependency                 | License         | Role                                        | Status                                        |
| -------------------------- | --------------- | ------------------------------------------- | --------------------------------------------- |
| typescript                 | MIT             | build                                       | OK                                            |
| vitest                     | MIT             | dev/test                                    | OK                                            |
| eslint + typescript-eslint | MIT             | dev                                         | OK                                            |
| prettier                   | MIT             | dev                                         | OK                                            |
| pnpm                       | MIT             | tooling                                     | OK                                            |
| zod ^4.6.7                 | MIT             | runtime schema validation (packages/schema) | OK — in `dependencies` of @tomeshare/schema   |
| pdfjs-dist (planned, P01)  | Apache-2.0      | PDF text extraction                         | OK (Apache notice must ship in app about box) |
| Foundry VTT                | Foundry License | host runtime, not a code dependency         | user-installed                                |
| dnd5e system               | Apache-2.0      | host system, not bundled                    | user-installed                                |

Review procedure: `pnpm licenses list` before each release; add new rows here first; no new dependency enters `packages/*` without a row here.
