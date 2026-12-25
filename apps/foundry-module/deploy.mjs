// Deploy the built module to a Foundry Data/modules directory and prove it is
// complete. A partial deploy (main.js refreshed, pdf.js left behind) shipped a
// pre-P26.3 extractor into the browser while Node ran the fixed pipeline — that
// stale half-deploy is what P27.1 was. So: copy everything, then verify hashes.
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const dist = join(root, "dist");
const argIdx = process.argv.indexOf("--target");
const target =
  argIdx > -1
    ? process.argv[argIdx + 1]
    : "C:/Users/Spenser/AppData/Local/FoundryVTT/Data/modules/tomeshare-import";

if (!existsSync(dist)) {
  console.error("no dist/ — run `node build.mjs` first");
  process.exit(1);
}
const files = readdirSync(dist).filter((f) => statSync(join(dist, f)).isFile());
if (!files.includes("main.js") || !files.includes("pdf.js")) {
  console.error(
    "dist/ is missing main.js or pdf.js — refusing to deploy a partial build",
  );
  process.exit(1);
}
mkdirSync(target, { recursive: true });
const sha = (p) =>
  createHash("sha256").update(readFileSync(p)).digest("hex").slice(0, 16);
let bad = 0;
for (const f of files) {
  copyFileSync(join(dist, f), join(target, f));
  const a = sha(join(dist, f));
  const b = sha(join(target, f));
  const ok = a === b;
  if (!ok) bad++;
  console.log(
    `${ok ? "ok  " : "FAIL"} ${f.padEnd(16)} ${a} ${ok ? "" : "!= " + b}`,
  );
}
console.log(
  bad
    ? `\n${bad} file(s) did not verify — deployment incomplete`
    : `\ndeployed ${files.length} files to ${target}`,
);
process.exit(bad ? 1 : 0);
