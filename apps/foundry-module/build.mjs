/**
 * Build the Foundry module: bundle main.js + the adapter package into dist/.
 * Output (dist/) is what gets copied to Data/modules/tomeshare-import —
 * never committed (module.json + src are).
 */
import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = here;
const free = process.argv.includes("--free");
const dist = free ? join(root, "build", "free") : join(root, "dist");

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

const options = {
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "chrome120",
  minify: false,
  sourcemap: "linked",
  outdir: dist,
  define: { "process.env.NODE_ENV": '"production"' },
};
await build({
  ...options,
  entryPoints: {
    main: join(root, "src", free ? "main.js" : "with-creator.js"),
  },
  external: ["./pdf.js"],
});
await build({
  ...options,
  entryPoints: [join(root, "src", "pdf.js")],
  alias: { "node:crypto": join(root, "src", "pdf-hash.js") },
});
cpSync(
  join(
    root,
    "../../packages/pdf/node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs",
  ),
  join(dist, "pdf.worker.js"),
);

cpSync(join(root, "module.json"), join(dist, "module.json"));
console.log("built apps/foundry-module →", dist);
