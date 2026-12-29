/**
 * P32 "Ruins of Eriador" reference profile — the Landmarks chapter.
 *
 * The chapter opens with an sz25 `LANDMARKS` heading and presents twelve
 * landmarks as sz24 section heads (Weathertop and Mount Gram print their
 * drop-cap initial as a separate sz16 heading block on the same baseline,
 * which joinCaps() rejoins; Tindailin prints a " - an Elven Refuge" suffix
 * the entry name drops). Each landmark runs until the next sz24 heading;
 * its printed prose is emitted as one `journal` ContentEntry whose body is
 * split into sections on the book's own sz12/sz13 subheads (Background,
 * Locations, Schemes and Trouble, …). The RUMOUR feature box is part of the
 * landmark's body prose: wherever the printed text carries the box marker
 * (an sz9 body run opening with "RUMOUR ", or an sz12 "RUMOUR Background"
 * merged heading) a "Rumour" section marker precedes the box text. Merged
 * multi-column blocks are kept verbatim, like the lotr-core Círdan patron.
 * Actor stat blocks inside the chapter are owned by actors.ts — nothing is
 * emitted for them here.
 *
 * The roster is a literal table of printed anchors (the book is frozen;
 * layout-anchored literals are the proven pattern, cf. keepers/reference.ts
 * and lotr-core/patrons.ts): the chapter guard refuses any flow whose sz24
 * heading sequence does not agree with the twelve anchors.
 */
import { stableId } from "@tomeshare/core";
import type { Block, ContentEntry } from "@tomeshare/schema";
import type { Flow, FlowBlock, FlowPage } from "../flow.js";
import type { AssembleOpts } from "../lotr-core/assemble.js";

/** [printed heading anchor, entry name] in reading order. */
const LANDMARKS: [string, string][] = [
  ["The Old Dwarf-mines", "The Old Dwarf-mines"],
  ["The White Towers", "The White Towers"],
  ["The Tree of Sorrow", "The Tree of Sorrow"],
  ["The Shrouded Islets", "The Shrouded Islets"],
  // Printed heading carries the " - an Elven Refuge" subtitle.
  ["Tindailin", "Tindailin"],
  ["The Queen\u2019s Hall", "The Queen\u2019s Hall"],
  ["The Fields of Slaughter", "The Fields of Slaughter"],
  ["Weathertop", "Weathertop"],
  ["The Hill of the Sleeper", "The Hill of the Sleeper"],
  ["Mount Gram", "Mount Gram"],
  ["Fort Arlas", "Fort Arlas"],
  ["The Ranger-haven", "The Ranger-haven"],
];

/** The book's own in-landmark section markers (sz12 subheads). */
const SECTIONS = new Set([
  "Background",
  "Locations",
  "Schemes and Trouble",
  "Allies and Adversaries",
]);

type Located = { page: number; block: FlowBlock };

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const dehyphen = (s: string) =>
  s
    .replace(/(\p{L}) +- +(?=\p{Ll})/gu, "$1")
    .replace(/- +(?=[a-z(])/g, "-")
    .trim();

function paragraph(text: string): Block {
  return { type: "paragraph", text };
}
function heading(level: number, text: string): Block {
  return { type: "heading", level, text };
}

/** Rejoin a landmark heading split by its drop-cap initial block. */
function joinCaps(flow: readonly FlowPage[]): Located[] {
  const ordered: Located[] = [];
  for (const { page, blocks } of flow)
    for (const block of blocks) ordered.push({ page, block });
  return ordered.map((l, i) => {
    const b = l.block;
    if (b.kind !== "heading" || b.size < 23 || !/^\p{Ll}/u.test(b.text))
      return l;
    // The drop cap prints as an sz16 single letter left of the heading on
    // the same baseline (Weathertop p.100, Mount Gram p.111).
    for (const prev of ordered.slice(Math.max(0, i - 40), i)) {
      const p = prev.block;
      if (p.kind !== "heading" || p.size < 12 || p.size >= b.size) continue;
      if (Math.abs(p.y - b.y) > 3) continue;
      if (!/^\p{Lu}$/u.test(p.text) || b.x - p.x > 60) continue;
      return { page: l.page, block: { ...b, text: p.text + b.text } };
    }
    return l;
  });
}

/** Landmark chapter = between the sz25 LANDMARKS opener and the Index. */
function chapterRange(ordered: Located[]): [number, number] | undefined {
  const start = ordered.findIndex(
    (l) =>
      l.block.kind === "heading" &&
      l.block.size >= 25 &&
      clean(l.block.text) === "LANDMARKS",
  );
  if (start < 0) return undefined;
  const rest = ordered.slice(start + 1);
  const end = rest.findIndex(
    (l) =>
      l.block.kind === "heading" &&
      l.block.size >= 24 &&
      clean(l.block.text) === "Index",
  );
  return [start, end < 0 ? ordered.length : start + 1 + end];
}

function record(
  o: AssembleOpts,
  pages: [number, number],
  name: string,
  tags: string[],
  body: Block[],
): ContentEntry {
  return {
    id: stableId(o.fingerprint, "journal", name),
    kind: "journal",
    name,
    tags,
    body,
    summary: [],
    links: [],
    warnings: [],
    automation: { enabled: false, payload: [] },
    provenance: {
      book: {
        fingerprint: o.fingerprint,
        title: o.bookTitle,
        edition: o.edition,
      },
      pages: endPage(pages),
      sectionPath: ["landmarks", name],
    },
  } as unknown as ContentEntry;
}
const endPage = (p: [number, number]) =>
  p[1] > p[0] ? [{ start: p[0], end: p[1] }] : [{ start: p[0] }];

/** One landmark's prose blocks, split on the book's own section markers. */
function bodyOf(items: Located[]): Block[] {
  const body: Block[] = [];
  for (const { block: b } of items) {
    if (b.kind === "heading") continue;
    const t = dehyphen(clean(b.text));
    if (!t) continue;
    if (b.kind === "subhead" && b.size >= 12 && b.size < 14) {
      // The RUMOUR box heading merges with the next section heading.
      const rumour = /^RUMOUR\b( .*|$)/.exec(t);
      if (rumour) {
        body.push(heading(2, "Rumour"));
        const rest = rumour[1]!.trim();
        if (SECTIONS.has(rest)) body.push(heading(2, rest));
        else if (rest) body.push(paragraph(rest));
        continue;
      }
      if (SECTIONS.has(t)) body.push(heading(2, t));
      else {
        // A box tail can merge onto the next section heading.
        const section = [...SECTIONS].find((s) => t.endsWith(" " + s));
        if (section) {
          body.push(paragraph(t.slice(0, -section.length).trim()));
          body.push(heading(2, section));
        } else body.push(heading(b.size >= 13 ? 3 : 2, t));
      }
      continue;
    }
    // Level tags and stat-line scaffolding are not landmark prose.
    if (b.kind === "subhead" && b.size < 11) continue;
    // The RUMOUR box: the analyzer merged its lines with the running
    // column, so the merged block survives under a Rumour marker.
    if (b.kind === "body" && b.size >= 8.5 && b.x < 110 && /^RUMOUR /.test(t))
      body.push(heading(2, "Rumour"), paragraph(t.slice("RUMOUR ".length)));
    else body.push(paragraph(t));
  }
  return body;
}

export function landmarkJournals(
  flow: Flow | readonly FlowPage[],
  o: AssembleOpts,
): ContentEntry[] {
  const pages = "flow" in flow ? flow.flow : (flow as readonly FlowPage[]);
  const ordered = joinCaps(pages);
  const range = chapterRange(ordered);
  if (!range) return [];
  const [from, to] = range;
  const chapter = ordered.slice(from, to);
  // Chapter guard: the sz24 heading sequence must agree with the anchors.
  const heads: { at: number; name: string }[] = [];
  for (const [i, l] of chapter.entries()) {
    const b = l.block;
    if (b.kind !== "heading" || b.size < 23) continue;
    const t = clean(b.text);
    const hit = LANDMARKS.find(
      ([anchor]) =>
        t === anchor ||
        t.startsWith(anchor + " ") ||
        t.startsWith(anchor + " -"),
    );
    if (hit) heads.push({ at: i, name: hit[1] });
    else if (i > 0 && t !== "Index") return [];
  }
  if (heads.length !== LANDMARKS.length) return [];
  if (heads.some((h, i) => h.name !== LANDMARKS[i]![1])) return [];
  // The analyzer can front the column blocks that print below a landmark
  // title (its RUMOUR box included) ahead of that title in the array —
  // on every such page here (p.100, p.111, p.119) the whole page belongs
  // to the landmark starting on it, so move the span boundary back to the
  // fronted blocks (anything above the title belongs to earlier content).
  const starts = heads.map((h) => {
    const head = chapter[h.at]!;
    let first = h.at;
    for (let j = h.at - 1; j >= 0; j--) {
      const l = chapter[j]!;
      if (l.page !== head.page) continue;
      if (l.block.y >= head.block.y - 3) continue; // above the title
      first = j;
    }
    return first;
  });
  return heads.map((h, i) => {
    const stop = i + 1 < heads.length ? starts[i + 1]! : chapter.length;
    const head = chapter[h.at]!;
    const items = chapter.slice(starts[i]!, stop);
    const seen = [...new Set(items.map((l) => l.page))].sort((a, b) => a - b);
    const span: [number, number] = [
      head.page,
      seen.length ? seen[seen.length - 1]! : head.page,
    ];
    return record(
      o,
      span,
      h.name,
      ["location", "gm-only", "landmark", "eriador"],
      bodyOf(items),
    );
  });
}
