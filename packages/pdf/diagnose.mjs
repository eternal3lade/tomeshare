// P01 diagnostic probe v0 — run with: node tools/diagnose.mjs <pdf> <out-report.json>
// Local-only utility. Prints statistics to stdout; full report stays in the workspace.
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { writeFileSync } from "node:fs";

const [pdfPath, outPath] = process.argv.slice(2);
if (!pdfPath || !outPath) {
  console.error("usage: diagnose.mjs <pdf> <out-report.json>");
  process.exit(2);
}

const doc = await getDocument({
  url: pdfPath,
  isEvalSupported: false,
  useSystemFonts: true,
}).promise;
const info = await doc.getMetadata().catch(() => null);
const report = {
  pdf: pdfPath,
  generatedAt: new Date().toISOString(),
  pdfVersion: info?.info?.PDFFormatVersion,
  producer: info?.info?.Producer,
  creator: info?.info?.Creator,
  title: info?.info?.Title,
  encrypted: info?.info?.IsAcroFormPortable === undefined ? null : undefined,
  numPages: doc.numPages,
  pages: [],
};

for (let p = 1; p <= doc.numPages; p++) {
  const page = await doc.getPage(p);
  const tc = await page.getTextContent();
  const items = tc.items.filter((i) => "str" in i && i.str.length > 0);
  const chars = items.reduce((n, i) => n + i.str.length, 0);
  const widths = items.map((i) => i.width);
  const heights = items.map((i) => Math.hypot(i.transform[2], i.transform[3]));
  const xs = items.map((i) => i.transform[4]);
  const viewport = page.view;
  const fontSet = [...new Set(items.map((i) => i.fontName))];
  const sample = items
    .map((i) => i.str)
    .join("")
    .replace(/\s+/g, " ")
    .slice(0, 60);
  report.pages.push({
    page: p,
    size: [viewport[2] - viewport[0], viewport[3] - viewport[1]],
    chars,
    textItems: items.length,
    fonts: fontSet.length,
    meanGlyphHeight: +(
      heights.reduce((a, b) => a + b, 0) / (heights.length || 1)
    ).toFixed(2),
    xMin: Math.round(Math.min(...(xs.length ? xs : [0]))),
    xMax: Math.round(Math.max(...(xs.length ? xs : [0]))),
    hyphenLineEnd: items.some((i) => /-\s*$/.test(i.str)),
    ligatureMarks: (sample.match(/ﬁ|ﬂ|ﬀ|ﬃ|ﬄ|‑|–|—/g) || []).length,
    sampleStarts: [sample.replace(/[^\x20-\x7e]/g, "·")], // ascii-folded, for stats only
  });
  page.cleanup();
  if (p % 50 === 0) console.log(`...${p}/${doc.numPages}`);
}

writeFileSync(outPath, JSON.stringify(report, null, 1));
const withText = report.pages.filter((p) => p.chars > 0).length;
const minChars = Math.min(...report.pages.map((p) => p.chars));
console.log(
  JSON.stringify(
    {
      numPages: doc.numPages,
      producer: report.producer,
      pdfVersion: report.pdfVersion,
      pagesWithText: withText,
      minCharsAnyPage: minChars,
      pagesUnder100Chars: report.pages.filter((p) => p.chars < 100).length,
      report: outPath,
    },
    null,
    1,
  ),
);
