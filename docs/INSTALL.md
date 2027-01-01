# TomeShare RC: local installation

The two ZIPs contain software only. Neither includes a book, edition profile data, generated library or Foundry installation. Use your own legally acquired, supported, text-based PDF. Keep PDFs, profiles, flows, reports, manifests and chunks private. Never attach them to issue reports. See `DEPENDENCIES.txt` and `licenses/` inside each ZIP.

## Verify and install

1. Compare each ZIP against the trusted `SHA256SUMS` before extracting. On PowerShell use `Get-FileHash *.zip -Algorithm SHA256`; in Git Bash use `sha256sum -c SHA256SUMS`. Stop on a mismatch.
2. For Foundry VTT 14 with dnd5e 6.x, stop the server. Extract the module ZIP into the user data `Data/modules/` directory. Check for `Data/modules/tomeshare-import/module.json` directly, not a second nested directory. Keep the browser PDF files beside the shipped code in their original paths.
3. Restart Foundry, enable TomeShare under Manage Modules in a disposable dnd5e world, then as GM open Settings → TomeShare. Import opens first. Use Bundles for server files, Library for imported books, and Settings for the default book, Help and Membership. Select your local PDF or use the bundle workflow below. Preview before writing, choose a fresh destination for the first test, then repeat the preview after restarting. Expect no new documents on identical replay. Do not use a production world for RC testing.

## Optional offline CLI (Windows x64)

Install x64 Node.js 22.13+ separately. Extract the entire CLI ZIP outside Foundry. No pnpm, repository or dependency download is needed. From inside `tomeshare-cli`, use PowerShell with an existing, writable private workspace **outside** the extracted installation. Replace the sample paths. The extraction step requires matching local profile data; the layout and inspection steps do not.

```powershell
$work = 'D:\Private\TomeShare'
$pdf = "$work\book.pdf"
$cli = 'packages/cli/dist/main.mjs'
node $cli
node packages/pdf/layout.mjs $pdf "$work\layout" --flow
node $cli inspect "$work\layout\flow.json" --pdf $pdf
node $cli extract --book lotr-core --edition one --pdf $pdf --flow "$work\layout\flow.json" --profile-data "$work\profile.json" --out $work
```

Validate the new run with `node $cli validate 'D:\Private\TomeShare\RUN\manifest.json'` (replace `RUN` with the actual subdirectory). Only on a private, access-controlled test host, copy the validated `manifest.json` and matching `chunks/` together into `Data/modules/tomeshare-import/bundles/my-book/` for the bundle picker. Files under modules may be accessible to clients. Keep originals elsewhere. Never copy the PDF or profile there.

## Upgrade and rollback

Finish or pause active work before shutdown. With Foundry stopped, back up the entire world including packs, the old module including private `bundles/`, and the old CLI outside the served tree. Verify you can restore the backup on an isolated instance. Replace directories, never overlay versions. Restore only your private bundle folders into the new module if needed. Restart, refresh clients and preview the same destination. Review updates, protected edits and removals before import. If verification fails, stop writes, shut down and restore the matching world and module together, then restart and check counts. Replacing code alone does not undo writes.

## Troubleshooting

- Missing button: check GM role, enabled module, directory nesting and server restart. For missing PDF worker errors, reinstall the complete matching ZIP and hard-refresh the client.
- Missing native dependency: check `node -p process.arch` returns `x64` on Windows and retain `node_modules` from the ZIP. Do not mix CLI versions.
- Empty flow or fingerprint mismatch: use the correct text-layer edition and regenerate the full flow from that exact PDF. No OCR or DRM bypass. For local diagnostics run `node packages/pdf/diagnose.mjs $pdf "$work\report.json"`.
- Missing chunks or validation errors: recopy one complete validated run. To resume a paused import, use the same input and destination. If locked, close competing GM tabs and retry on localhost or HTTPS. Report only versions, counts and redacted errors.

## Build and verify a candidate

From a reviewed Windows x64 checkout with Python 3.10+, Node and the repository-pinned pnpm, run `pnpm install --frozen-lockfile`, `pnpm build` and `pnpm -r licenses list --prod` first. Use a fresh external output path for every run:

```powershell
python tools/package-rc.py F:/Projects/TomeShare-workspace/release/rc1
python tools/package-rc-test.py F:/Projects/TomeShare-workspace/release/check1
```

For a distribution build, build it first and pass the matching packager option:

```powershell
pnpm --filter @tomeshare/foundry-module-app build:release
python tools/package-rc.py --module-build release F:/Projects/TomeShare-workspace/release/public1
```

The packager includes the complete module runtime, including CSS and assets, while excluding source maps. `--module-build free` selects the free distribution; the default remains the development `dist` build.

The test builds twice with the same inputs and toolchain, compares checksums and runs a synthetic extraction from the unpacked software. Only the ZIPs and `SHA256SUMS` are distribution candidates, never the test directory. Inspect them before release; this does not replace live Foundry acceptance or license review.
