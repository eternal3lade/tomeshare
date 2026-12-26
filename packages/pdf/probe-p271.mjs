// P27.1 probe: run the CURRENT repo pipeline (packages/pdf/flow.mjs + repo pdfjs-dist)
// over the full Keepers PDF and write the flow to the workspace, so p.129 text can be
// compared against the fixed/flow.json golden the Dec-24 verified import consumed.
import { readFileSync, writeFileSync } from "node:fs";
import {
  getDocument,
  GlobalWorkerOptions,
} from "pdfjs-dist/legacy/build/pdf.mjs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
const require = createRequire(import.meta.url);
const pkg = require.resolve("pdfjs-dist/legacy/build/pdf.worker.mjs");
GlobalWorkerOptions.workerSrc = pathToFileURL(pkg).href;
const PDF =
  "C:/Users/Spenser/Downloads/The_Lord_of_the_Rings_Roleplaying_FL_Keepers_of_the_Elven_rings.pdf";
const OUT =
  "F:/Projects/TomeShare-workspace/P25-keepers/p271-probe-keepers-flow.json";
const { readFlow } = await import("./flow.mjs");
const data = new Uint8Array(readFileSync(PDF));
const doc = await getDocument({ data, isEvalSupported: false, verbosity: 0 })
  .promise;
let n = 0;
const { flow } = await readFlow(doc, {
  onPage: () => {
    n++;
    if (n % 20 === 0)
      console.log("page", n, new Date().toISOString().slice(11, 19));
  },
});
writeFileSync(OUT, JSON.stringify({ fingerprint: null, flow }, null, 1));
console.log("WROTE", OUT, "pages", flow.length);
process.exit(0);
