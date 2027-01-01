# Content Handling Policy

1. User supplies legally acquired PDFs. TomeShare never redistributes them.
2. **Never committed / never uploaded:** source PDFs, extracted copyrighted text, generated proprietary compendiums, diagnostic reports containing copyrighted content.
3. Everything proprietary stays in the local workspace (default `F:/Projects/TomeShare-workspace`, outside git): `sources/`, `extracts/`, `diagnostics/`, `compendiums/`.
4. Committed test fixtures are **synthetic only** and mechanically marked (`"synthetic": true`); a CI test enforces this.
5. GitHub Actions CI runs synthetic fixtures only; CI has no PDF, no token to any external RPG data service.
6. Repository contains: engine code, schema, profiles (rules/structure, not rulebook prose), generic placeholder icons.
7. DRM/access restrictions of the PDF are respected; no DRM bypass or stripping.
8. Generated compendiums are derivative works created **by and for the user** on their machine; the module ships no pre-extracted proprietary content.

Unresolved (tracked): exact wording of the user-facing licence statement; whether diagnostic reports may show short quoted fragments to the user in local UI (allowed — local only) and in bug reports (opt-in, with warning that fragments may contain copyrighted text).
