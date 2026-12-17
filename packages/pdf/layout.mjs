// P01 layout analyzer — local-only structural analysis of a user PDF.
// node packages/pdf/layout.mjs <pdf> <out-dir> [--pages 1-12,40]
// Outputs: <out-dir>/layout.json (structured regions) and <out-dir>/overlay-<page>.svg (structural overlay)
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { mkdirSync, writeFileSync } from "node:fs";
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
const flow = [];

const doc = await getDocument({
  url: pdfPath,
  isEvalSupported: false,
  useSystemFonts: true,
}).promise;

// --- helpers -------------------------------------------------------------
function lineGroups(items, yTol) {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const it of sorted) {
    const y = it.y;
    let cur = lines.at(-1);
    if (!cur || Math.abs(cur.y - y) > yTol) {
      cur = { y, items: [] };
      lines.push(cur);
    }
    cur.items.push(it);
  }
  for (const l of lines) {
    l.items.sort((a, b) => a.x - b.x);
    l.text = l.items.map((i) => i.str).join(" ");
    l.x0 = Math.min(...l.items.map((i) => i.x));
    l.x1 = Math.max(...l.items.map((i) => i.x + i.w));
    l.size = Math.max(...l.items.map((i) => i.size));
  }
  return lines;
}

const results = [];
const pageList =
  onlyPages ?? Array.from({ length: doc.numPages }, (_, i) => i + 1);
const headerVotes = new Map(); // normalized text -> page count

for (const pno of pageList) {
  const page = await doc.getPage(pno);
  const [x0, y0, x1, y1] = page.view;
  const W = x1 - x0,
    H = y1 - y0;
  const isSpread = W > 900;
  const tc = await page.getTextContent();
  const items = tc.items
    .filter((i) => "str" in i && i.str.trim().length > 0)
    .map((i) => ({
      str: i.str,
      x: i.transform[4] - x0,
      y: i.transform[5] - y0,
      w: i.width,
      size: Math.round(Math.hypot(i.transform[2], i.transform[3]) * 10) / 10,
    }));

  const halves = isSpread ? [0, W / 2] : [0];
  const pageOut = {
    page: pno,
    spread: isSpread,
    width: W,
    height: H,
    halves: [],
  };

  for (const off of halves) {
    const HW = isSpread ? W / 2 : W;
    const halfItems = items.filter((i) => i.x >= off - 1 && i.x < off + HW + 1);

    // --- column detection FIRST, from raw item x-centers (not merged lines)
    const centers = halfItems
      .filter((i) => i.w > 5 && i.str.trim().length > 0)
      .map((i) => i.x + i.w / 2 - off);
    let columns = [off, off + HW];
    if (centers.length > 30) {
      const hist = new Array(40).fill(0);
      for (const m of centers) {
        const b = Math.max(0, Math.min(39, Math.floor((m / HW) * 40)));
        hist[b]++;
      }
      const total = centers.length;
      let bestScore = -1,
        split = -1,
        run = 0,
        at = -1;
      for (let i = 3; i < 36; i++) {
        if (hist[i] === 0) {
          run++;
          if (run === 1) at = i;
          const end = i + 1;
          const isEnd = end >= 36 || hist[end] > 0;
          if (!isEnd) continue;
          const runLen = run;
          run = 0;
          if (runLen < 2) continue;
          const left = hist.slice(0, at).reduce((a, b) => a + b, 0);
          const right = hist.slice(at + runLen).reduce((a, b) => a + b, 0);
          if (left >= total * 0.25 && right >= total * 0.25) {
            const score = Math.min(left, right) * runLen;
            if (score > bestScore) {
              bestScore = score;
              split = ((at + runLen / 2) / 40) * HW + off;
            }
          }
        } else run = 0;
      }
      if (split > 0) columns = [off, split, off + HW];
    }
    const colOf = (i) => {
      const m = i.x + i.w / 2 - off;
      for (let c = 1; c < columns.length - 1; c++)
        if (m < columns[c] - off) return c - 1;
      return columns.length - 2;
    };

    // --- line-group per column, then merge line lists with col tags
    const nCols = Math.max(1, columns.length - 1);
    const perCol = Array.from({ length: nCols }, () => []);
    for (const i of halfItems) {
      const c = Math.min(nCols - 1, Math.max(0, colOf(i)));
      perCol[c].push(i);
    }
    const lines = [];
    perCol.forEach((colItems, ci) => {
      for (const l of lineGroups(colItems, 3)) {
        l.col = ci;
        lines.push(l);
      }
    });

    // body size = font size carrying the most CHARACTERS (weighted mode)
    const charBySize = new Map();
    for (const l of lines) {
      if (l.size < 4) continue;
      const k = Math.round(l.size * 2) / 2;
      charBySize.set(k, (charBySize.get(k) ?? 0) + l.text.length);
    }
    const bodySize =
      [...charBySize.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;

    // classify lines
    const classified = lines.map((l) => {
      const ratio = bodySize > 0 ? l.size / bodySize : 1;
      let kind = "body";
      if (ratio >= 1.6 && l.text.length < 80) kind = "heading";
      else if (ratio >= 1.15 && l.text.length < 60) kind = "subhead";
      else if (l.size < bodySize - 0.4) kind = "small";
      const relY = l.y / H;
      if (relY > 0.94 || relY < 0.06) kind = "edge";
      if (kind === "edge") {
        const norm = l.text.replace(/\d+/g, "#").replace(/\s+/g, " ").trim();
        if (norm.length > 3)
          headerVotes.set(norm, (headerVotes.get(norm) ?? new Set()).add(pno));
      }
      return { ...l, kind };
    });

    // reading order: column asc, then y desc
    classified.sort((a, b) => a.col - b.col || b.y - a.y);
    classified.forEach((l, i) => (l.order = i));

    // paragraph join (simple): consecutive same-col body/subhead lines, dehyphenate
    const paras = [];
    let cur = null;
    for (const l of classified) {
      if (l.kind === "body" || l.kind === "small") {
        if (cur && cur.col === l.col && cur.y - l.y < l.size * 2.2) {
          cur.text =
            cur.text.replace(/(\w)-\s*$/, "") + l.text.replace(/^\s+/, "");
        } else {
          cur = {
            col: l.col,
            y: l.y,
            x0: l.x0,
            x1: l.x1,
            size: l.size,
            text: l.text,
          };
          paras.push(cur);
        }
      } else cur = null;
    }

    pageOut.halves.push({
      offsetX: off,
      bodySize,
      columns,
      lineCount: lines.length,
      headings: classified
        .filter((l) => l.kind === "heading" || l.kind === "subhead")
        .map((l) => ({
          text: l.text.slice(0, 80).replace(/[^\x20-\x7e]/g, "·"),
          size: l.size,
          y: Math.round(l.y),
          x: Math.round(l.x0 - off),
          kind: l.kind,
        })),
      paraCount: paras.length,
      paraChars: paras.reduce((n, p) => n + p.text.length, 0),
    });

    // reading-order flow blocks (full text — goes only to flow.json, workspace-local)
    if (emitFlow) {
      const blocks = [];
      let curFlow = null;
      for (const l of classified) {
        if (l.kind === "edge") continue;
        if (l.kind === "body" || l.kind === "small") {
          if (
            curFlow &&
            curFlow.kind === (l.kind === "small" ? "small" : "body") &&
            curFlow.col === l.col &&
            curFlow.y - l.y < l.size * 2.2
          ) {
            curFlow.text =
              curFlow.text.replace(/(\w)-\s*$/, "") +
              l.text.replace(/^\s+/, "");
          } else {
            curFlow = {
              kind: l.kind,
              col: l.col,
              y: Math.round(l.y),
              x: Math.round(l.x0 - off),
              size: l.size,
              text: l.text,
            };
            blocks.push(curFlow);
          }
        } else {
          blocks.push({
            kind: l.kind,
            col: l.col,
            y: Math.round(l.y),
            x: Math.round(l.x0 - off),
            size: l.size,
            text: l.text,
          });
          curFlow = null;
        }
      }
      flow.push({
        page: pno,
        half: halves.indexOf(off),
        width: HW,
        height: H,
        bodySize,
        blocks,
      });
    }

    // SVG overlay for this half
    if (!emitFlow) {
      let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(HW)}" height="${Math.round(H)}"><rect width="100%" height="100%" fill="#101418"/>`;
      for (const c of columns.slice(1, -1))
        svg += `<line x1="${c - off}" y1="0" x2="${c - off}" y2="${H}" stroke="#444" stroke-dasharray="4"/>`;
      for (const l of classified) {
        const col =
          l.kind === "heading"
            ? "#f66"
            : l.kind === "subhead"
              ? "#fa0"
              : l.kind === "edge"
                ? "#66f"
                : l.kind === "small"
                  ? "#0aa"
                  : "#4f4";
        svg += `<rect x="${l.x0 - off}" y="${H - l.y - l.size}" width="${Math.max(1, l.x1 - l.x0)}" height="${l.size + 1}" fill="${col}" opacity="0.65"/>`;
      }
      let n = 0;
      for (const l of classified) {
        const label =
          l.kind === "heading" || l.kind === "subhead" || n++ % 12 === 0;
        if (label)
          svg += `<text x="${l.x0 - off}" y="${H - l.y - 2}" font-size="10" fill="#fff" stroke="#000" stroke-width="2.5" paint-order="stroke">${l.order}</text>`;
      }
      svg += "</svg>";
      const tag = halves.length > 1 ? `${pno}a` : `${pno}`;
      const suffix = halves.indexOf(off) === 0 ? "" : "";
      void suffix;
      writeFileSync(
        join(
          outDir,
          `overlay-${pno}${halves.length > 1 ? (halves.indexOf(off) === 0 ? "L" : "R") : ""}.svg`,
        ),
        svg,
      );
      void tag;
    }
  }
  results.push(pageOut);
  page.cleanup();
  if (pno % 20 === 0) console.log(`...${pno}`);
}

const repeated = [...headerVotes.entries()]
  .filter(([, s]) => s.size >= 3)
  .map(([t, s]) => ({ pattern: t.slice(0, 70), pages: s.size }))
  .sort((a, b) => b.pages - a.pages)
  .slice(0, 25);

writeFileSync(
  join(outDir, "layout.json"),
  JSON.stringify({ pages: results, repeatedEdges: repeated }, null, 1),
);
if (emitFlow) {
  writeFileSync(join(outDir, "flow.json"), JSON.stringify({ flow }, null, 1));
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
