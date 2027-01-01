/**
 * P34 "Trials of Saruman" journal assembler.
 *
 * The book prints six chapters, each opening with an sz37 two-line chapter
 * heading and dividing into six parts introduced by an sz15.4 "PART n:"
 * kicker beside an sz24 part title (the Gladden Fields interlude uses an
 * sz14 "INTERLUDE:" kicker; The Ithil-Stone closes with an unnumbered
 * sz24 "Aftermath"). Inside a part, the sz12 subheads are the table-of-
 * contents sections.
 *
 * Journal hierarchy (as agreed for this book):
 *   chapter  -> compendium folder
 *   part     -> one journal entry (intro/chapter-preface text as its first page)
 *   section  -> one journal page inside the part entry (level-2 headings)
 * The Introduction is imported as one entry (its sz24 sections become
 * pages); the Shadow-Score appendix as one entry; the extracted map images
 * (rendered by the extractor sidecar into the flow) become their own
 * entries. The Index, the worksheets, and the OGL back matter are skipped.
 *
 * Block ownership is geometric: on any page, a block belongs to the entry
 * whose anchor band (the kicker/title at the top of a part) sits above it
 * with the highest y; blocks above a page's anchor band belong to the
 * previous entry (left-column prose above a same-page "PART n" band). The
 * analyzer's flow order is only used to order blocks inside an entry.
 *
 * Actor stat blocks belong to actors.ts and rollable tables to tables.ts:
 * nothing under ~8.45pt (stat/table/credit text) is emitted here, and
 * headings ≥13pt (stat names) or chapter/part scaffolding headings are
 * skipped.
 *
 * The chapter/part roster is a literal table of printed anchors (the book
 * is frozen; layout-anchored literals are the proven pattern, cf.
 * eriador/reference.ts). Section anchors are detected at runtime from the
 * book's own sz12 subheads, with a correction map for the handful of
 * headings the analyzer merged with adjacent prose.
 */
import { stableId } from "@tomeshare/core";
import type { Block, ContentEntry } from "@tomeshare/schema";
import type { Flow, FlowBlock, FlowPage } from "../flow.js";
import type { AssembleOpts } from "../lotr-core/assemble.js";

const TAG = "trials-of-saruman";

type AnchorKind = "chapter" | "part" | "appendix" | "maps";
type Anchor = {
  folder: string;
  name: string;
  page: number;
  at: AnchorKind;
};

/** Every journal entry the book produces, in reading order. */
const ENTRIES: Anchor[] = [
  { folder: "Front Matter", name: "Endpaper Maps", page: 2, at: "maps" },
  { folder: "Front Matter", name: "Introduction", page: 9, at: "chapter" },
  {
    folder: "Chapter 1 — The Beast of Dunland",
    name: "Part 1: Raiders from Dunland",
    page: 25,
    at: "chapter",
  },
  {
    folder: "Chapter 1 — The Beast of Dunland",
    name: "Part 2: Journey to Crow Hall",
    page: 28,
    at: "part",
  },
  {
    folder: "Chapter 1 — The Beast of Dunland",
    name: "Part 3: The Lord of Crow Hall",
    page: 32,
    at: "part",
  },
  {
    folder: "Chapter 1 — The Beast of Dunland",
    name: "Part 4: The Search for the Beast",
    page: 36,
    at: "part",
  },
  {
    folder: "Chapter 1 — The Beast of Dunland",
    name: "Part 5: The Eordscrafa",
    page: 40,
    at: "part",
  },
  {
    folder: "Chapter 1 — The Beast of Dunland",
    name: "Part 6: The Judgements of Gorsad",
    page: 43,
    at: "part",
  },
  {
    folder: "Chapter 2 — The Sea-Prince of the Shore",
    name: "Part 1: Word from the Shore",
    page: 45,
    at: "chapter",
  },
  {
    folder: "Chapter 2 — The Sea-Prince of the Shore",
    name: "Part 2: Todden, the Village by the Sea",
    page: 50,
    at: "part",
  },
  {
    folder: "Chapter 2 — The Sea-Prince of the Shore",
    name: "Part 3: The Ancient Tower",
    page: 54,
    at: "part",
  },
  {
    folder: "Chapter 2 — The Sea-Prince of the Shore",
    name: "Part 4: On Wings of Storm",
    page: 58,
    at: "part",
  },
  {
    folder: "Chapter 3 — The Disaster of the Gladden Fields",
    name: "Part 1: The House of Chimneys",
    page: 61,
    at: "chapter",
  },
  {
    folder: "Chapter 3 — The Disaster of the Gladden Fields",
    name: "Part 2: In Pursuit",
    page: 64,
    at: "part",
  },
  {
    folder: "Chapter 3 — The Disaster of the Gladden Fields",
    name: "Part 3: The Rescue of Arcinyas",
    page: 67,
    at: "part",
  },
  {
    folder: "Chapter 3 — The Disaster of the Gladden Fields",
    name: "Interlude: Mordor-Orcs!",
    page: 70,
    at: "part",
  },
  {
    folder: "Chapter 3 — The Disaster of the Gladden Fields",
    name: "Part 4: The Harper’s Hall",
    page: 72,
    at: "part",
  },
  {
    folder: "Chapter 3 — The Disaster of the Gladden Fields",
    name: "Part 5: Escape from Moria",
    page: 75,
    at: "part",
  },
  {
    folder: "Chapter 4 — There Let Them Lie Until the End",
    name: "Part 1: Intrigue in Bree",
    page: 79,
    at: "chapter",
  },
  {
    folder: "Chapter 4 — There Let Them Lie Until the End",
    name: "Part 2: Spies on the Road",
    page: 82,
    at: "part",
  },
  {
    folder: "Chapter 4 — There Let Them Lie Until the End",
    name: "Part 3: Counsel in Orthanc",
    page: 84,
    at: "part",
  },
  {
    folder: "Chapter 4 — There Let Them Lie Until the End",
    name: "Part 4: A Forest of Ghosts",
    page: 86,
    at: "part",
  },
  {
    folder: "Chapter 4 — There Let Them Lie Until the End",
    name: "Part 5: The Tomb of the Admiral",
    page: 95,
    at: "part",
  },
  {
    folder: "Chapter 4 — There Let Them Lie Until the End",
    name: "Part 6: Aftermath",
    page: 99,
    at: "part",
  },
  {
    folder: "Chapter 5 — The Quest of Moria",
    name: "Part 1: A Favour for a Neighbour",
    page: 101,
    at: "chapter",
  },
  {
    folder: "Chapter 5 — The Quest of Moria",
    name: "Part 2: The Tale of the Dwarves",
    page: 104,
    at: "part",
  },
  {
    folder: "Chapter 5 — The Quest of Moria",
    name: "Part 3: To Moria",
    page: 107,
    at: "part",
  },
  {
    folder: "Chapter 5 — The Quest of Moria",
    name: "Part 4: In the Long Dark",
    page: 109,
    at: "part",
  },
  {
    folder: "Chapter 5 — The Quest of Moria",
    name: "Part 5: The Crypt of the Smiths",
    page: 113,
    at: "part",
  },
  {
    folder: "Chapter 5 — The Quest of Moria",
    name: "Part 6: Escaping Moria",
    page: 117,
    at: "part",
  },
  {
    folder: "Chapter 6 — The Ithil-Stone",
    name: "Part 1: The Final Summons",
    page: 119,
    at: "chapter",
  },
  {
    folder: "Chapter 6 — The Ithil-Stone",
    name: "Part 2: The Journey East",
    page: 124,
    at: "part",
  },
  {
    folder: "Chapter 6 — The Ithil-Stone",
    name: "Part 3: The Crossing of Ithilien",
    page: 131,
    at: "part",
  },
  {
    folder: "Chapter 6 — The Ithil-Stone",
    name: "Part 4: The Morgul Vale",
    page: 135,
    at: "part",
  },
  {
    folder: "Chapter 6 — The Ithil-Stone",
    name: "Aftermath",
    page: 145,
    at: "part",
  },
  {
    folder: "Appendices",
    name: "Saruman’s Shadow Score",
    page: 147,
    at: "appendix",
  },
  {
    folder: "Front Matter",
    name: "Regional Map of Eriador and the Land Between",
    page: 150,
    at: "maps",
  },
];

/** Entry pages whose content stops before this page (Index, worksheets). */
const HARD_END: Record<number, number> = { 9: 25, 145: 146, 147: 148 };

/**
 * Printed section headings the analyzer merged with neighbouring prose,
 * keyed by "page:printed-prefix" -> correct title (applied to the cleaned,
 * lowercased heading).
 */
const FIXES: Record<string, string> = {
  "13:seeking saruman’s aid but the two": "Seeking Saruman’s Aid",
  "15:meeting saruman the wise": "Meeting Saruman the Wise",
  "39:toirl as": "Toirlas",
  "43:many endings": "Many Endings",
  "48:the poison of the beithir": "The Poison of the Beithir",
  "99:schemes and troubles": "Schemes and Troubles",
};

/** Word-level repairs for letter-spaced / space-broken printed headings. */
const REPAIRS: [RegExp, string][] = [
  [/\bhill s\b/g, "hills"],
  [/\bwel comes\b/g, "welcomes"],
  [/\bpl an\b/g, "plan"],
  [/\bbl ack\b/g, "black"],
  [/\bgl adden\b/g, "gladden"],
  [/\bdunl and\b/g, "dunland"],
  [/\brum o ur\b/g, "rumour"],
];

const LOWER = new Set([
  "a",
  "an",
  "and",
  "at",
  "but",
  "by",
  "for",
  "from",
  "in",
  "of",
  "on",
  "the",
  "to",
  "until",
]);

const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

/** Title-case a (repaired, lowercased) printed heading. */
function titleCase(t: string): string {
  const words = t.split(/\s+/).filter(Boolean);
  return words
    .map((w, i) => {
      if (/^t\.a\.$/.test(w)) return "T.A.";
      // A lowercased particle after a section break (em dash) starts a new
      // title run and stays capitalized.
      const afterBreak = i > 0 && /[—–]/.test(words[i - 1]!);
      if (
        !afterBreak &&
        i > 0 &&
        i < words.length - 1 &&
        LOWER.has(w.replace(/[’!?.]/g, ""))
      )
        return w;
      // Capitalize hyphenated compounds ("sea-prince" -> "Sea-Prince"),
      // but not interior particles.
      return w
        .split("-")
        .map((seg, j) =>
          i === 0 || j === 0 ? cap(seg) : LOWER.has(seg) ? seg : cap(seg),
        )
        .join("-");
    })
    .join(" ");
}

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const dehyphen = (s: string) =>
  s
    .replace(/(\p{L}) +- +(?=\p{Ll})/gu, "$1")
    .replace(/- +(?=[a-z(])/g, "-")
    .trim();
const repair = (s: string) => {
  let t = clean(s).toLowerCase();
  for (const [re, to] of REPAIRS) t = t.replace(re, to);
  return t;
};

function paragraph(text: string): Block {
  return { type: "paragraph", text };
}
function heading(level: number, text: string): Block {
  return { type: "heading", level, text };
}

type Located = { page: number; block: FlowBlock };

const isHeading = (b: FlowBlock) =>
  b.kind === "heading" || b.kind === "subhead";

/** Guard: the anchor heading the roster claims, at the page it claims. */
function anchorBlock(e: Anchor, ordered: Located[]): Located | undefined {
  if (e.at === "maps") return undefined;
  return ordered.find(({ page, block }) => {
    if (page !== e.page || !isHeading(block)) return false;
    const t = clean(block.text).toLowerCase();
    switch (e.at) {
      case "chapter":
        return block.size >= 36;
      case "part":
        return (
          (block.size >= 14 &&
            block.size < 16 &&
            /^part \d|^interlude/.test(t)) ||
          (block.size >= 23 && block.size < 25 && /^aftermath/.test(t))
        );
      case "appendix":
        return block.size >= 23 && block.size < 25 && /shadow score/.test(t);
    }
  });
}

/**
 * Section subheads inside one entry's owned blocks, in reading order.
 * sz12 starts a section; a same-column block 8-16pt below an accepted
 * section continues its title — continuations up to sz13.5 are joined only
 * when fully lowercase (stat names like "Ranger of Ithilien" print
 * capitalized and must never join). Returns index ranges each owns.
 */
function sectionsIn(
  items: Located[],
): { title: string; start: number; end: number }[] {
  const marks: { parts: string[]; fix?: string; at: number }[] = [];
  for (let i = 0; i < items.length; i++) {
    const { page, block } = items[i]!;
    if (!isHeading(block)) continue;
    if (block.size < 11.9 || block.size > 13.5) continue;
    const t = repair(block.text);
    if (!t || t.length > 90) continue;
    const startsSection = block.size <= 12.6;
    if (!startsSection) {
      // Only a lowercase continuation (…in T.A. 3000) joins; anything
      // capitalized at this size is a stat heading.
      const prev = marks[marks.length - 1];
      if (!prev || !/^[^A-Z]*$/.test(block.text)) continue;
      const prevAt = items[prev.at]!;
      if (
        page === prevAt.page &&
        Math.abs(prevAt.block.x - block.x) <= 14 &&
        prevAt.block.y - block.y >= 8 &&
        prevAt.block.y - block.y <= 16
      )
        prev.parts.push(block.text);
      continue;
    }
    const fix = Object.entries(FIXES).find(
      ([k]) =>
        k.startsWith(`${page}:`) && t.startsWith(k.slice(k.indexOf(":") + 1)),
    )?.[1];
    const prev = marks[marks.length - 1];
    if (prev) {
      const prevAt = items[prev.at]!;
      if (
        page === prevAt.page &&
        Math.abs(prevAt.block.x - block.x) <= 14 &&
        prevAt.block.y - block.y >= 8 &&
        prevAt.block.y - block.y <= 16
      ) {
        prev.parts.push(block.text);
        continue;
      }
    }
    marks.push({ parts: [block.text], fix, at: i });
  }
  const titled = marks.map((m) => ({
    title: m.fix ?? titleCase(m.parts.map((x) => repair(clean(x))).join(" ")),
    at: m.at,
  }));
  return titled.map((m, k) => ({
    title: m.title,
    start: m.at,
    end: k + 1 < titled.length ? titled[k + 1]!.at : items.length,
  }));
}

/** Convert owned (non-heading) blocks to paragraph/h3 blocks. */
function bodyOf(items: Located[], minSize = 8.45): Block[] {
  const out: Block[] = [];
  for (const { block: bl } of items) {
    if (isHeading(bl)) {
      // Stat names and scaffolding are owned by actors/tables; anything
      // sz<13 that reaches here is a genuine inline subhead — h3.
      if (bl.size < 13) out.push(heading(3, titleCase(repair(bl.text))));
      continue;
    }
    if (bl.size < minSize) continue; // stat / table / credit scaffolding
    const t = dehyphen(clean(bl.text));
    if (t) out.push(paragraph(t));
  }
  return out;
}

function record(
  o: AssembleOpts,
  name: string,
  folderPath: string[],
  pages: { start: number; end?: number }[],
  sectionPath: string[],
  body: Block[],
): ContentEntry {
  return {
    id: stableId(o.fingerprint, "journal", name),
    kind: "journal",
    name,
    tags: [TAG],
    body,
    summary: [],
    links: [],
    warnings: [],
    automation: { enabled: false, payload: [] },
    folderPath,
    splitPages: true,
    provenance: {
      book: {
        fingerprint: o.fingerprint,
        title: o.bookTitle,
        edition: o.edition,
      },
      pages,
      sectionPath,
    },
  } as unknown as ContentEntry;
}

/** Self-contained map images the extractor attached to flow pages. */
function imagesIn(pages: readonly FlowPage[], a: number, b: number) {
  const out: { page: number; name: string; dataUrl: string }[] = [];
  const seen = new Set<number>();
  for (const p of pages) {
    if (p.page < a || p.page >= b || !p.images) continue;
    for (const im of p.images) {
      if (seen.has(p.page)) continue;
      seen.add(p.page);
      out.push({ page: p.page, name: im.name, dataUrl: im.dataUrl });
    }
  }
  return out;
}

const imageBlock = (im: {
  name: string;
  page: number;
  dataUrl: string;
}): Block[] => [
  heading(2, im.name),
  { type: "image", page: im.page, alt: im.name, dataUrl: im.dataUrl },
];

/** The Introduction splits its sz24 heads into pages (Shadow: sz12). */
function majorSections(
  items: Located[],
  range: [number, number],
): { title: string; start: number; end: number }[] {
  const marks: { title: string; at: number }[] = [];
  for (let i = 0; i < items.length; i++) {
    const { block } = items[i]!;
    if (!isHeading(block) || block.size < range[0] || block.size > range[1])
      continue;
    const t = repair(block.text);
    if (!t) continue;
    marks.push({ title: titleCase(t), at: i });
  }
  return marks.map((m, k) => ({
    title: m.title,
    start: m.at,
    end: k + 1 < marks.length ? marks[k + 1]!.at : items.length,
  }));
}

/** Merge overlapping section detectors into one ordered range list. */
function mergeRanges(
  lists: { title: string; start: number; end: number }[][],
): { title: string; start: number; end: number }[] {
  const by = new Map<number, string>();
  for (const list of lists)
    for (const s of list) if (!by.has(s.start)) by.set(s.start, s.title);
  const starts = [...by.keys()].sort((a, b) => a - b);
  return starts.map((start, k) => ({
    title: by.get(start)!,
    start,
    end: k + 1 < starts.length ? starts[k + 1]! : Number.MAX_SAFE_INTEGER,
  }));
}

export function journals(
  input: Flow | FlowPage[],
  o: AssembleOpts,
): ContentEntry[] {
  const flow = Array.isArray(input) ? { flow: input } : input;
  const pages = flow.flow;

  const ordered: Located[] = [];
  for (const p of pages)
    for (const b of p.blocks) ordered.push({ page: p.page, block: b });

  // Resolve every anchor up front: missing anchors mean wrong edition.
  const entries = ENTRIES.filter((e) => e.at !== "maps");
  const anchored = entries.map((e) => {
    const hit = anchorBlock(e, ordered);
    if (!hit)
      throw new Error(
        `Trials of Saruman journal anchor missing at p.${e.page} (${e.name}).`,
      );
    return { e, anchor: hit };
  });

  // Geometric ownership: each block belongs to the entry whose anchor band
  // sits on or above it (same page, y >= anchor y handled via "block.y <=
  // anchor.y"; a block strictly above the page's highest anchor belongs to
  // the previous entry). Blocks before the first entry are unowned.
  const owned: Located[][] = entries.map(() => []);
  for (const loc of ordered) {
    let owner = -1;
    for (let i = 0; i < anchored.length; i++) {
      const a = anchored[i]!.anchor;
      if (
        loc.page > a.page ||
        (loc.page === a.page && loc.block.y <= a.block.y)
      )
        owner = i;
      else break;
    }
    if (owner < 0) continue;
    const hard = HARD_END[anchored[owner]!.e.page];
    if (hard !== undefined && loc.page >= hard) continue;
    owned[owner]!.push(loc);
  }

  const out: ContentEntry[] = [];
  for (const e of ENTRIES) {
    if (e.at === "maps") {
      const [a, b] = e.page === 2 ? [2, 4] : [150, 151];
      const imgs = imagesIn(pages, a, b);
      if (!imgs.length) continue; // flow carried no image payloads
      out.push(
        record(
          o,
          e.name,
          [e.folder],
          [{ start: a, end: b - 1 }],
          [e.folder, e.name],
          imgs.flatMap(imageBlock),
        ),
      );
      continue;
    }
    const items = owned[entries.indexOf(e)]!;
    const sections =
      e.page === 9
        ? // The Introduction mixes sz24 and sz12 section headings.
          mergeRanges([sectionsIn(items), majorSections(items, [23.5, 24.5])])
        : e.at === "appendix"
          ? majorSections(items, [11.9, 12.6])
          : sectionsIn(items);

    // The Shadow-Score appendix is entirely size-8 table prose — the only
    // entry where the small-text floor is lowered.
    const floor = e.at === "appendix" ? 7 : 8.45;
    const body: Block[] = [];
    let pos = 0;
    for (const s of sections) {
      body.push(...bodyOf(items.slice(pos, s.start), floor));
      body.push(heading(2, s.title));
      pos = s.start + 1;
    }
    body.push(...bodyOf(items.slice(pos), floor));
    // Maps printed inside this entry's page range: embed as a final page.
    const lastPage = items.reduce((m, l) => Math.max(m, l.page), e.page);
    const imgs = imagesIn(pages, e.page, lastPage + 1);
    if (imgs.length) body.push(...imgs.flatMap(imageBlock));

    if (!body.some((bl) => bl.type === "paragraph"))
      throw new Error(`Empty Trials of Saruman journal body: ${e.name}.`);
    out.push(
      record(
        o,
        e.name,
        [e.folder],
        lastPage > e.page
          ? [{ start: e.page, end: lastPage }]
          : [{ start: e.page }],
        [e.folder, e.name],
        body,
      ),
    );
  }
  if (out.length < ENTRIES.length - 2)
    throw new Error(
      `Incomplete Trials of Saruman journal extraction: ${out.length}/${ENTRIES.length} entries.`,
    );
  return out;
}
