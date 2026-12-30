// --- helpers -------------------------------------------------------------
// ALL-CAPS item-run preservation (P20): entry names such as run-in virtue
// headings survive in this book family only as separate ALL-CAPS text items;
// after line/block merging they are buried inside paragraph prose (see the
// item-level note in text-items.mjs and the P08 inventory report on the
// dropped text-line layer). Record consecutive ALL-CAPS items per line
// verbatim as `capsRuns` on body/small blocks — a raw structural fact with
// zero semantics (emphasis words are recorded too; size and section gating is
// the profile's job) so profiles can recover inline headings the merging
// hides. Display-splash letters spaced one item per glyph ("C H A P T E R")
// are not runs. CAP is ASCII + Latin-1 capitals, matching the profile lead
// regexes.
const CAP = "A-Z\\u00C0-\\u00D6\\u00D8-\\u00DE";
const CAPS_ITEM = new RegExp(
  `^[${CAP}][${CAP}0-9&+()'\\u2019-]*(?:[ \\u00A0]+[${CAP}0-9()&+'\\u2019-]+)*$`,
);
function isCapsRunText(joined) {
  if (joined.length < 3) return false;
  const tokens = joined.split(/[ \u00A0]+/);
  return !tokens.every((tok) => tok.length === 1);
}

function spacedLetters(items) {
  // joinItems differs from the legacy join(" ") only where adjacent sorted
  // items have a negative gap (a word split across items by tracking or
  // drop-caps). Requiring a single-glyph item keeps the pass scoped to
  // letter-spaced display lines and drop-cap titles, not ordinary kerned body
  // text with split words.
  const oneChar = items.some((i) => (i.str ?? "").trim().length === 1);
  if (!oneChar || items.length < 2) return false;
  const sorted = [...items].sort((a, b) => a.x - b.x);
  for (let k = 1; k < sorted.length; k++) {
    if (sorted[k].x - (sorted[k - 1].x + sorted[k - 1].w) < 0) return true;
  }
  return false;
}
// Letter-spaced decorative headings print each glyph (or short glyph run) as
// its own item; the plain join(" ") then bakes tracking spaces into the text
// ("T h e V"). Word spaces in these PDFs measure ~8pt at 16-24pt type while
// glyph tracking inside a word is ~0 or negative, so gap-based joining
// reconstructs words exactly where it fires. Gated by `spacedLetters` at the
// call site; ordinary lines keep the legacy behavior byte-for-byte.
function joinItems(items) {
  const ordered = [...items].sort((a, b) => a.x - b.x);
  let out = "";
  let prev = null;
  for (const i of ordered) {
    if (prev) {
      const gap = i.x - (prev.x + prev.w);
      out += gap >= 0 ? " " + i.str : i.str;
    } else out = i.str;
    prev = i;
  }
  return out;
}
export { joinItems, spacedLetters };
export { stripMarginFurniture };

// Margin furniture (P26.3): this book family prints feature bullets
// (standalone dashes) and marginal glyphs (short lowercase words) in
// the margin band left of the body indent. Y-grouping sorts them
// into body lines ("their AC includes - their", "shared a language.
// earth"). An item that carries no neighbor within 2x its own font
// size on its baseline band is margin furniture, not text. Only
// body-sized punctuation and lowercase words are candidates — display
// letters, uppercase headings, and every word with a normal neighbor
// keep their place.
function stripMarginFurniture(colItems) {
  const sizeBy = new Map();
  for (const i of colItems)
    sizeBy.set(i.size, (sizeBy.get(i.size) ?? 0) + (i.str?.length ?? 0));
  const body = [...sizeBy.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
  // Text-start clusters, weighted by characters. Pages can hold
  // several real regions (stat table + sidebar); a word only counts
  // as margin if it sits left of EVERY supported region.
  const xStart = new Map();
  for (const o of colItems) {
    const t = (o.str ?? "").trim();
    if (t.length > 2) {
      const b = Math.round(o.x / 20) * 20;
      xStart.set(b, (xStart.get(b) ?? 0) + t.length);
    }
  }
  const clusters = [...xStart.entries()]
    .filter(([, support]) => support >= 30)
    .map(([b]) => b)
    .sort((a, b) => a - b);
  return colItems.filter((it) => {
    const s = (it.str ?? "").trim();
    const punct = /^[-–—·•‧▪]+$/u.test(s);
    const word = /^[a-z][a-z'’]{1,11}$/u.test(s);
    if (!s || (!punct && !word) || it.size > body * 1.2) return true;
    // Left of every supported text region: margin furniture.
    if (
      clusters.length &&
      clusters.every((c) => c > it.x + (it.w ?? 0) + body * 1.5)
    )
      return false;
    // A dash with no baseline neighbor is ornament, never prose.
    if (!punct) return true;
    const reach = 2 * Math.max(it.size, 1);
    for (const o of colItems) {
      if (o === it || !(o.str ?? "").trim()) continue;
      if (Math.abs(o.y - it.y) > 6) continue;
      const gap =
        it.x + it.w <= o.x
          ? o.x - (it.x + it.w)
          : it.x <= o.x + o.w
            ? it.x - (o.x + o.w)
            : -1;
      if (gap < reach) return true;
    }
    return false;
  });
}

export { lineGroups, isCapsRunText, CAPS_ITEM };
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
    // Separated punctuation items ("Intel" + "-", "(Recharge 6)" + ".") sit
    // on the same baseline; a naive join(" ") bakes a space into the word
    // ("para - lysed", "(Recharge 6) .") and defeats hyphen-join and heading
    // parsing downstream. Attach leading punctuation tight.
    let text = "";
    for (const i of l.items) {
      const s = i.str;
      if (text && (/^[-.,;:!?)\]…]/.test(s) || /[-]$/.test(text))) text += s;
      else text += (text ? " " : "") + s;
    }
    l.text = text;
    l.x0 = Math.min(...l.items.map((i) => i.x));
    l.x1 = Math.max(...l.items.map((i) => i.x + i.w));
    l.size = Math.max(...l.items.map((i) => i.size));
    // consecutive ALL-CAPS items on this line, in x order (see header note)
    l.caps = [];
    let openRun = null;
    for (const i of l.items) {
      const t = (i.str ?? "").replace(/\s+/g, " ").trim();
      if (t.length > 0 && CAPS_ITEM.test(t)) {
        if (openRun) {
          openRun.parts.push(t);
          openRun.size = Math.max(openRun.size, i.size);
          openRun.x = Math.min(openRun.x, i.x);
        } else {
          openRun = { parts: [t], size: i.size, x: i.x, y: l.y };
          l.caps.push(openRun);
        }
      } else openRun = null;
    }
    l.caps = l.caps
      .filter((r) => isCapsRunText(r.parts.join(" ")))
      .map((r) => ({ text: r.parts.join(" "), size: r.size, x: r.x, y: r.y }));
  }
  return lines;
}

export async function readFlow(doc, { onlyPages, writeOverlay, onPage } = {}) {
  const emitFlow = !writeOverlay;
  const flow = [];
  const results = [];
  const pageList =
    onlyPages ?? Array.from({ length: doc.numPages }, (_, i) => i + 1);
  const headerVotes = new Map(); // normalized text -> page count

  // Document-level body size: art-heavy pages can inflate the per-page
  // weighted mode with decorative type, so the display-class floor below is
  // computed over the whole document, not page by page.
  let globalBodySize = 0;
  if (emitFlow) {
    const globalChars = new Map();
    for (const pno of pageList) {
      const page = await doc.getPage(pno);
      const tc = await page.getTextContent();
      for (const it of tc.items) {
        if (!("str" in it) || !it.str.trim()) continue;
        const s =
          Math.round(Math.hypot(it.transform[2], it.transform[3]) * 2) / 2;
        if (s < 4) continue;
        globalChars.set(s, (globalChars.get(s) ?? 0) + it.str.length);
      }
      page.cleanup();
    }
    globalBodySize =
      [...globalChars.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
  }

  for (const pno of pageList) {
    const page = await doc.getPage(pno);
    const [x0, y0, x1, y1] = page.view;
    const W = x1 - x0,
      H = y1 - y0;
    const isSpread = W > 900;
    const tc = await page.getTextContent();
    // P27.3: some covers embed the same text layer twice (Core back cover,
    // PDF p.240, draws every line a second time at identical coordinates).
    // The line merger emits those pairs side by side, doubling the blurb.
    // Drop byte-identical duplicate items (same string at the same
    // position); genuinely repeated words sit at different x/y and are
    // never touched.
    const seenItems = new Set();
    const items = [];
    for (const i of tc.items) {
      if (!("str" in i) || !i.str.trim().length) continue;
      const ix = i.transform[4] - x0;
      const iy = i.transform[5] - y0;
      const size =
        Math.round(Math.hypot(i.transform[2], i.transform[3]) * 10) / 10;
      const key =
        i.str + "|" + ix.toFixed(2) + "|" + iy.toFixed(2) + "|" + size;
      if (seenItems.has(key)) continue;
      seenItems.add(key);
      items.push({ str: i.str, x: ix, y: iy, w: i.width, size });
    }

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
      const halfItems = items.filter(
        (i) =>
          i.x >= (off === 0 ? -1 : off) &&
          i.x < (off + HW === W ? W + 1 : off + HW),
      );

      // --- column detection FIRST, from raw item x-centers (not merged lines)
      const pts = halfItems
        .filter((i) => i.w > 5 && i.str.trim().length > 0)
        .map((i) => ({
          m: i.x + i.w / 2 - off,
          y: i.y,
          x0: i.x - off,
          x1: i.x + i.w - off,
        }));
      let columns = [off, off + HW];
      if (pts.length > 30) {
        const hist = new Array(40).fill(0);
        for (const p of pts) {
          const b = Math.max(0, Math.min(39, Math.floor((p.m / HW) * 40)));
          hist[b]++;
        }
        const total = pts.length;
        const BIN = HW / 40;
        // A narrow real text column (stat-block sidebar, pull quote) can hold
        // well under a quarter of a page's items, so balance alone misses it
        // and one lineGroups pass then interleaves both columns line-by-line.
        // Secondary evidence: both sides sit on >=6 distinct baselines with
        // >=8 items, and no single item crosses the candidate gutter.
        const altOk = (at, runLen) => {
          const g0 = at * BIN - 2;
          const g1 = (at + runLen) * BIN + 2;
          if (pts.some((p) => p.x0 < g0 && p.x1 > g1)) return false;
          const rows = (side) =>
            new Set(
              pts
                .filter((p) =>
                  side === "L" ? p.x1 <= (at + runLen) * BIN : p.x0 >= at * BIN,
                )
                .map((p) => Math.round(p.y / 3)),
            ).size;
          const n = (side) =>
            pts.filter((p) =>
              side === "L" ? p.x1 <= (at + runLen) * BIN : p.x0 >= at * BIN,
            ).length;
          return (
            Math.min(n("L"), n("R")) >= 8 && Math.min(rows("L"), rows("R")) >= 6
          );
        };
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
            const strong = left >= total * 0.25 && right >= total * 0.25;
            const alt =
              strong ||
              (left >= total * 0.1 &&
                right >= total * 0.1 &&
                altOk(at, runLen));
            if (!alt) continue;
            const score = Math.min(left, right) * runLen * (strong ? 1e6 : 1);
            if (score > bestScore) {
              bestScore = score;
              split = ((at + runLen / 2) / 40) * HW + off;
            }
          } else run = 0;
        }
        // P35: two side-by-side stat boxes (or prose beside a box) still fail
        // the histogram test when anything spans their gutter — a wide centered
        // display title, or an ability-score row that reaches past the column
        // edge — and a margin narrower than two histogram bins never registers
        // as empty at all. Fall back to real item edges: propose empty runs
        // >= 6pt wide, reject a candidate when a BODY-sized item crosses it
        // (display-sized spanners are titles, not columns), and require the
        // same >=8 items / >=6 baselines support on both sides.
        if (split < 0) {
          const bigSize = (globalBodySize || 0) * 1.15;
          // Display-size items (page titles spanning both columns) are not
          // evidence of a single column — they would hide every real gutter
          // in a max-x1 sweep. Ignore them; columns are proved by body type.
          const sized = halfItems
            .filter(
              (i) =>
                i.w > 5 &&
                i.str.trim().length > 0 &&
                !(globalBodySize && i.size >= bigSize),
            )
            .map((i) => ({
              x0: i.x - off,
              x1: i.x + i.w - off,
              y: i.y,
              size: i.size,
            }));
          let gA = 0,
            gB = 0,
            bestSpan = 0;
          const byX = [...sized].sort((p, q) => p.x0 - q.x0);
          let sweep = -1;
          for (const it of byX) {
            if (sweep > 0 && it.x0 - sweep >= 6) {
              const g0 = sweep,
                g1 = it.x0;
              if (g1 - g0 <= HW * 0.18) {
                const crossed = sized.filter(
                  (p) => p.x0 < g0 - 1 && p.x1 > g1 + 1 && p.size < bigSize,
                );
                const side = (s) =>
                  sized.filter((p) => (s === "L" ? p.x1 <= g0 : p.x0 >= g1));
                const rows = (arr) =>
                  new Set(arr.map((p) => Math.round(p.y / 3))).size;
                const sup = side("L"),
                  sup2 = side("R");
                if (
                  crossed.length === 0 &&
                  sup.length >= 8 &&
                  sup2.length >= 8 &&
                  rows(sup) >= 6 &&
                  rows(sup2) >= 6 &&
                  g1 - g0 > bestSpan
                ) {
                  bestSpan = g1 - g0;
                  gA = g0;
                  gB = g1;
                }
              }
            }
            if (it.x1 > sweep) sweep = it.x1;
          }
          if (bestSpan >= 6) split = (gA + gB) / 2 + off;
        }
        // The run-midpoint can sit inside the left column's right edge when
        // justified lines end close to the gutter; nudge the boundary to the
        // midpoint of the true empty space so near-boundary items (hyphens,
        // punctuation) stay with their column.
        if (split > 0) {
          const sr = split - off;
          let lEdge = 0,
            rEdge = HW;
          for (const p of pts) {
            if (p.m < sr) lEdge = Math.max(lEdge, p.x1);
            else rEdge = Math.min(rEdge, p.x0);
          }
          if (rEdge > lEdge + 4) split = (lEdge + rEdge) / 2 + off;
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
      // P35b: letter-spaced display titles arrive as separate items per
      // glyph ("part" + "3"), and a page-wide title can sit astride a
      // detected gutter (p.32 "part 3:", p.70 "mordor-orcs!"). Chain
      // display-class items sharing a baseline within a couple of glyph
      // widths; a chain that would be split across columns is kept whole
      // on the side where it visually starts.
      const forcedCol = new Map();
      if (columns.length > 2 && globalBodySize) {
        const disp = halfItems
          .filter(
            (i) => i.size >= globalBodySize * 1.15 && i.str.trim().length > 0,
          )
          .sort((a, b) => a.x - b.x);
        const used = new Set();
        for (const a of disp) {
          if (used.has(a)) continue;
          used.add(a);
          const chain = [a];
          let edge = a.x + a.w;
          for (const b of disp) {
            if (used.has(b) || Math.abs(b.y - a.y) > 2) continue;
            if (b.x - edge <= Math.max(a.size, b.size) * 2.2) {
              chain.push(b);
              used.add(b);
              edge = Math.max(edge, b.x + b.w);
            }
          }
          const home = colOf({ x: Math.min(...chain.map((i) => i.x)), w: 1 });
          if (chain.some((i) => colOf(i) !== home))
            for (const i of chain)
              forcedCol.set(i, Math.min(nCols - 1, Math.max(0, home)));
        }
      }
      const perCol = Array.from({ length: nCols }, () => []);
      for (const i of halfItems) {
        const c =
          forcedCol.get(i) ?? Math.min(nCols - 1, Math.max(0, colOf(i)));
        perCol[c].push(i);
      }
      for (const arr of perCol)
        arr.splice(0, arr.length, ...stripMarginFurniture(arr));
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

      // A missed gutter can put a title and unrelated prose on one row.
      // Split only at a wide gap with a strong size step, or between
      // distant display runs. Rebuild geometry and caps from each side.
      const displaySize = (globalBodySize || bodySize) * 2.4;
      for (let n = lines.length - 1; n >= 0; n--) {
        const line = lines[n];
        if (line.size < bodySize * 1.15) continue;
        if (line.size < bodySize * 1.5 && !spacedLetters(line.items)) continue;
        const parts = [[]];
        for (const i of line.items) {
          const prev = parts.at(-1).at(-1);
          if (prev) {
            const gap = i.x - prev.x - prev.w;
            const high = Math.max(prev.size, i.size);
            const low = Math.min(prev.size, i.size);
            if (
              (gap > 2 * high && high >= 1.4 * low) ||
              (gap > high * 0.6 && low >= displaySize)
            )
              parts.push([]);
          }
          parts.at(-1).push(i);
        }
        if (parts.length > 1) {
          const rebuilt = parts.flatMap((part) => lineGroups(part, 3));
          for (const l of rebuilt) l.col = line.col;
          lines.splice(n, 1, ...rebuilt);
        }
      }

      // P25.0: letter-spaced decorative display type ("T h e V" +
      // "ineyards of G l auria" — glyph-run items with tracking, titles that
      // straddle the column boundary on one baseline). Two narrow passes, both
      // restricted to lines ≥ 2.4x body size: re-join words from item gaps,
      // then re-merge same-band same-size fragments. The Core Rulebook has no
      // lines in that size class with a letter-spacing signature, so ordinary
      // books pass through untouched (regression-tested byte-identical).
      for (const l of lines) {
        if (l.size >= bodySize * 1.15 && spacedLetters(l.items))
          l.text = joinItems(l.items);
      }
      {
        const big = lines.filter((l) => l.size >= displaySize);
        const consumed = new Set();
        for (const a of big) {
          if (consumed.has(a)) continue;
          const band = big.filter(
            (b) =>
              b.col !== a.col &&
              Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1) <= a.size * 0.6 &&
              !consumed.has(b) &&
              Math.abs(b.y - a.y) <= 1 &&
              Math.abs(b.size - a.size) <= 2,
          );
          if (!band.length) continue;
          const cluster = [a, ...band].sort((m, n) => m.x0 - n.x0);
          if (!cluster.some((c) => spacedLetters(c.items))) continue;
          const merged = { ...a };
          merged.items = cluster
            .flatMap((c) => c.items)
            .sort((m, n) => m.x - n.x);
          merged.text = joinItems(merged.items);
          merged.x0 = Math.min(...cluster.map((c) => c.x0));
          merged.x1 = Math.max(...cluster.map((c) => c.x1));
          merged.size = Math.max(...cluster.map((c) => c.size));
          merged.y = Math.max(...cluster.map((c) => c.y));
          merged.col = Math.min(...cluster.map((c) => c.col ?? 0));
          merged.caps = cluster.flatMap((c) => c.caps ?? []);
          for (const c of band) consumed.add(c);
          lines[lines.indexOf(a)] = merged;
        }
        for (let i = lines.length - 1; i >= 0; i--)
          if (consumed.has(lines[i])) lines.splice(i, 1);
      }

      // classify lines
      const classified = lines.map((l) => {
        const ratio = bodySize > 0 ? l.size / bodySize : 1;
        let kind = "body";
        if (ratio >= 1.6 && l.text.length < 80)
          kind =
            ratio >= 3 && [...l.text.trim()].length === 1 ? "small" : "heading";
        else if (ratio >= 1.15 && l.text.length < 60) kind = "subhead";
        else if (l.size < bodySize - 0.4) kind = "small";
        const relY = l.y / H;
        if (relY > 0.94 || relY < 0.06) kind = "edge";
        if (kind === "edge") {
          const norm = l.text.replace(/\d+/g, "#").replace(/\s+/g, " ").trim();
          if (norm.length > 3)
            headerVotes.set(
              norm,
              (headerVotes.get(norm) ?? new Set()).add(pno),
            );
        }
        return { ...l, kind };
      });

      // reading order: column asc, then y desc
      classified.sort((a, b) => a.col - b.col || b.y - a.y);
      classified.forEach((l, i) => (l.order = i));

      // Use the same paragraphs for diagnostics and flow. Keep the first
      // baseline for output, but measure gaps from the preceding line.
      const blocks = [];
      const paras = [];
      let previous = null;
      for (const l of classified) {
        const prose = l.kind === "body" || l.kind === "small";
        if (
          prose &&
          previous?.kind === l.kind &&
          previous.col === l.col &&
          previous.y - l.y < l.size * 2.2
        ) {
          const block = blocks.at(-1);
          const left = block.text.trimEnd();
          const right = l.text.trimStart();
          block.text =
            /\p{L}-$/u.test(left) && /^\p{L}/u.test(right)
              ? left.slice(0, -1) + right
              : `${left} ${right}`;
          if (block._caps && l.caps.length) block._caps.push(...l.caps);
        } else if (l.kind !== "edge") {
          const block = {
            kind: l.kind,
            col: l.col,
            y: Math.round(l.y),
            x: Math.round(l.x0 - off),
            size: l.size,
            text: l.text,
          };
          if (prose) block._caps = l.caps.length ? [...l.caps] : [];
          blocks.push(block);
          if (prose) paras.push(block);
        }
        previous = l;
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
        flow.push({
          page: pno,
          half: halves.indexOf(off),
          width: HW,
          height: H,
          bodySize,
          blocks: blocks.map(({ _caps, ...b }) =>
            _caps && _caps.length
              ? {
                  ...b,
                  capsRuns: _caps.map((r) => ({
                    text: r.text,
                    size: r.size,
                    x: Math.round((r.x - off) * 10) / 10,
                    y: Math.round(r.y * 10) / 10,
                  })),
                }
              : b,
          ),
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

        writeOverlay(
          `overlay-${pno}${halves.length > 1 ? (halves.indexOf(off) === 0 ? "L" : "R") : ""}.svg`,
          svg,
        );
      }
    }
    results.push(pageOut);
    page.cleanup();
    onPage?.(pno, doc.numPages);
  }
  const repeated = [...headerVotes.entries()]
    .filter(([, s]) => s.size >= 3)
    .map(([t, s]) => ({ pattern: t.slice(0, 70), pages: s.size }))
    .sort((a, b) => b.pages - a.pages)
    .slice(0, 25);
  return { results, flow, repeated };
}
