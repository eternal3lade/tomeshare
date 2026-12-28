/**
 * Build the Foundry module.
 *
 * `node build.mjs`             development Creator build → dist/
 * `node build.mjs --release`   paid distribution build → build/release/
 * `node build.mjs --free`      free distribution build → build/free/
 *
 * Output is what gets copied to Data/modules/tomeshare-import — never
 * committed (module.json + src are). Distribution builds alias
 * table-membership.js to the production reader, so the development-only
 * reader is never present in a shipped bundle.
 */
import { build } from "esbuild";
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = here;
const free = process.argv.includes("--free");
const paidRelease = process.argv.includes("--release");
if (free && paidRelease)
  throw new Error("--free and --release are mutually exclusive");
const release = free || paidRelease;
const dist = free
  ? join(root, "build", "free")
  : release
    ? join(root, "build", "release")
    : join(root, "dist");
const productionReader = join(root, "src", "table-membership.production.js");

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

const distributionReader = {
  name: "distribution-reader",
  setup(buildOptions) {
    if (!release) return;
    buildOptions.onResolve({ filter: /^\.\/table-membership\.js$/ }, () => ({
      path: productionReader,
    }));
  },
};

const options = {
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "chrome120",
  minify: false,
  sourcemap: release ? false : "linked",
  outdir: dist,
  define: {
    "process.env.NODE_ENV": '"production"',
    __TOMESHARE_DEVELOPMENT__: String(!release),
  },
  // Distribution readers are selected at build time. A release bundle never
  // contains the development reader or its development membership status.
  plugins: [distributionReader],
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

if (existsSync(join(root, "assets")))
  cpSync(join(root, "assets"), join(dist, "assets"), { recursive: true });
cpSync(join(root, "tomeshare.css"), join(dist, "tomeshare.css"));
cpSync(join(root, "module.json"), join(dist, "module.json"));
console.log("built apps/foundry-module →", dist);
