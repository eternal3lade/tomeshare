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
const dist = join(root, "dist");

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

await build({
  entryPoints: [join(root, "src", "main.js")],
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "chrome120",
  minify: false,
  sourcemap: "linked",
  outfile: join(dist, "main.js"),
  // Foundry globals are page globals; adapter resolves from the workspace package.
  external: [],
  define: { "process.env.NODE_ENV": '"production"' },
});

cpSync(join(root, "module.json"), join(dist, "module.json"));
console.log("built apps/foundry-module →", dist);
