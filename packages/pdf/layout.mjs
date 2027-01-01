import { readFlow } from "./flow.mjs";
// P01 layout analyzer — local-only structural analysis of a user PDF.
// node packages/pdf/layout.mjs <pdf> <out-dir> [--pages 1-12,40]
// Outputs: <out-dir>/layout.json (structured regions) and <out-dir>/overlay-<page>.svg (structural overlay)
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { createHash } from "node:crypto";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [pdfPath, outDir, ...flags] = process.argv.slice(2);
if (!pdfPath || !outDir) {
  console.error("usage: layout.mjs <pdf> <out-dir> [--pages 1-12,40]");
  process.exit(2);
}
mkdirSync(outDir, { recursive: true });
const pi = flags.indexOf("--pages");
const pagesArg =
  pi >= 0
    ? flags[pi + 1]
    : (flags.find((f) => f.startsWith("--pages="))?.slice(8) ??
      flags.find((f) => /^\d/.test(f)));
function parseRanges(s) {
  if (!s) return null;
  const out = [];
  for (const part of s.split(",")) {
    if (part.includes("-")) {
      const [a, b] = part.split("-").map(Number);
      for (let i = a; i <= b; i++) out.push(i);
    } else out.push(Number(part));
  }
  return out;
}
const onlyPages = parseRanges(pagesArg);
const emitFlow = flags.includes("--flow");

const data = new Uint8Array(readFileSync(pdfPath));
const fingerprint = emitFlow
  ? createHash("sha256").update(data).digest("hex")
  : undefined;
const doc = await getDocument({
  data,
  isEvalSupported: false,
  useSystemFonts: true,
}).promise;

const { results, flow, repeated } = await readFlow(doc, {
  onlyPages,
  writeOverlay: emitFlow
    ? undefined
    : (name, svg) => writeFileSync(join(outDir, name), svg),
  onPage(pno) {
    if (pno % 20 === 0) console.log(`...${pno}`);
  },
});
writeFileSync(
  join(outDir, "layout.json"),
  JSON.stringify({ pages: results, repeatedEdges: repeated }, null, 1),
);
if (emitFlow) {
  writeFileSync(
    join(outDir, "flow.json"),
    JSON.stringify({ fingerprint, flow }, null, 1),
  );
}
console.log(
  JSON.stringify(
    {
      analyzed: results.length,
      spreads: results.filter((r) => r.spread).length,
      repeatedEdges: repeated.length,
      sample: results.slice(0, 2).map((r) => ({
        p: r.page,
        spread: r.spread,
        cols: r.halves[0].columns.length - 1,
        heads: r.halves.reduce((n, h) => n + h.headings.length, 0),
      })),
    },
    null,
    1,
  ),
);
