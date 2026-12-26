// Low-level text-item reader: per-item {page, x, y, size, text, fontName}
// straight from PDF.js — before any paragraph merging. Needed because
// bold ALL-CAPS entry names survive only as separate items.
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

export async function textItems(pdfPath, pageFrom, pageTo) {
  const doc = await getDocument({
    url: pdfPath.startsWith("file:")
      ? pdfPath
      : "file:///" + pdfPath.replace(/\\/g, "/"),
    disableFontFace: true,
    useSystemFonts: false,
    isEvalSupported: false,
  }).promise;
  const out = [];
  for (let p = pageFrom; p <= pageTo; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent({ includeMarkContent: false });
    for (const it of tc.items) {
      const text = (it.str || "").trim();
      if (!text) continue;
      out.push({
        page: p,
        x: it.transform[4],
        y: it.transform[5],
        size: Math.hypot(it.transform[2], it.transform[3]),
        text,
        fontName: it.fontName,
      });
    }
  }
  await doc.cleanup();
  return out;
}
