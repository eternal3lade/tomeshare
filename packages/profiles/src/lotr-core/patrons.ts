/**
 * P31 patron extraction (Appendix, “Patrons” chapter): the Core Rulebook's
 * appendix presents six individuals under a sz24 `patrons` chapter opener,
 * each as an sz12 lowercase section header + quoted intro + stat-header
 * (sz13 name, `Medium/Small humanoid (…)` line, sz8 OCCUPATION…LANGUAGES
 * small line), an `ENCOUNTERING <X>` and an `<X> AS A PATRON` sz9 prose
 * run (each may continue as an sz8.5 block in the next column), and a
 * `FELLOWSHIP BONUS ADVANTAGE: …` sz7/sz8 box. The FAVOURED CALLINGS and
 * FELLOWSHIP POINTS values are printed once, in the STARTING PATRONS table
 * on p. 19 (PATRON | FAVOURED CALLINGS | FELLOWSHIP POINTS | …).
 *
 * Like the Keepers profile's sidebars(), the roster is a literal table of
 * printed anchors (the book is frozen; layout-anchored literals are the
 * proven pattern), and everything is emitted as one `feature` ContentEntry
 * per patron, tagged `patron` so the module's import stream sets
 * flags.tomeshare.patron and the creator surfaces it as a patron (same
 * shape as the Keepers “Celeborn and Galadriel” feat).
 */
import { stableId } from "@tomeshare/core";
import type { ContentEntry } from "@tomeshare/schema";
import type { FlowBlock, FlowPage } from "../flow.js";
import type { AssembleOpts } from "./assemble.js";

type Paragraph = { type: "paragraph"; text: string };

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

/** One printed appendix section, anchored by its literal printed blocks. */
type PatronSpec = {
  /** Printed display name (the sz13 stat-header text). */
  name: string;
  /** When the stat header prints a shorter name than the entry (Tom). */
  statName?: string;
  /** sz12 section opener, lowercase as the layout engine emits it. */
  header: string;
  /** `ENCOUNTERING …` prose prefix. */
  encountering: string;
  /** `… AS A(S) PATRON(S)` marker inside the prose. */
  asPatron: string;
  /** FELLOWSHIP BONUS ADVANTAGE box header (sz7 small, verbatim). */
  advantage: string;
  /** Lowercase substring identifying this patron's p.19 table row. */
  tableKey: string;
  /** Prose continuations: the layout engine splits a column mid-sentence
   * and the tail survives as an sz8.5 block elsewhere on the spread. */
  continuations: { text: string; to: "encountering" | "asPatron" }[];
};

const PATRONS: PatronSpec[] = [
  {
    name: "Balin, Son of Fundin",
    header: "balin, son of fundin",
    encountering: "ENCOUNTERING BALIN",
    asPatron: "BALIN AS A PATRON",
    advantage: "FELLOWSHIP BONUS ADVANTAGE: BALIN’S COUNSEL",
    tableKey: "balin",
    continuations: [{ text: "all he can about Moria", to: "asPatron" }],
  },
  {
    name: "Bilbo Baggins",
    header: "bilbo baggins",
    encountering: "ENCOUNTERING BILBO",
    asPatron: "BILBO AS A PATRON",
    advantage: "FELLOWSHIP BONUS ADVANTAGE: BILBO’S HOSPITALITY",
    tableKey: "bilbo baggins",
    continuations: [{ text: "with travellers and by writing", to: "asPatron" }],
  },
  {
    name: "Círdan the Shipwright",
    header: "círdan the shipwright",
    encountering: "ENCOUNTERING CÍRDAN",
    asPatron: "CÍRDAN AS A PATRON",
    // The analyzer merged this patron's two printed columns into one
    // block; the marker appears mid-text. Keep the block verbatim — the
    // page journals preserve the same flattened text.
    advantage: "FELLOWSHIP BONUS ADVANTAGE: THE SHIPWRIGHT’S FORESIGHT",
    tableKey: "círdan",
    continuations: [{ text: "Imladris seek the counsel", to: "asPatron" }],
  },
  {
    name: "Gandalf the Grey",
    header: "gandalf the grey",
    encountering: "ENCOUNTERING GANDALF",
    asPatron: "GANDALF AS A PATRON",
    advantage: "FELLOWSHIP BONUS ADVANTAGE: THE WISDOM OF THE GREY PILGRIM",
    tableKey: "gandalf the grey",
    continuations: [{ text: "when he sits in council", to: "encountering" }],
  },
  {
    name: "Gilraen the Fair",
    header: "gilraen the fair",
    encountering: "ENCOUNTERING GILRAEN",
    asPatron: "GILRAEN AS A PATRON",
    advantage: "FELLOWSHIP BONUS ADVANTAGE: GILRAEN’S FOLK",
    tableKey: "gilraen",
    continuations: [{ text: "Gilraen can be met", to: "encountering" }],
  },
  {
    name: "Tom Bombadil and Goldberry",
    // The printed stat header names only Tom ("Tom Bombadil", sz13.4).
    statName: "Tom Bombadil",
    header: "tom bombadil",
    encountering: "ENCOUNTERING TOM",
    asPatron: "TOM AND GOLDBERRY AS PATRONS",
    advantage: "FELLOWSHIP BONUS ADVANTAGE: MASTER OF WOOD, WATER AND HILL",
    // The table lists the pair under “Lady Goldberry and Tom Bombadil”.
    tableKey: "lady goldberry",
    continuations: [
      { text: "worth her concern", to: "encountering" },
      { text: "there is little in his realm", to: "asPatron" },
    ],
  },
];

/** The six printed Callings (p. 100); the p.19 table only ever names these.
 * Ordered so the multi-word term wins before its prefix. */
const CALLING_RE =
  /treasure hunter|captain|champion|messenger|scholar|warden/gi;
const titleCase = (s: string) =>
  s
    .toLowerCase()
    .split(" ")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");

type Located = { page: number; block: FlowBlock };

/** The Patron chapter = between the sz24 `patrons` opener and the next
 * chapter opener (`landmarks`). */
function chapterBlocks(flow: readonly FlowPage[]): {
  blocks: Located[];
  warnings: { code: string; message: string }[];
} {
  const warnings: { code: string; message: string }[] = [];
  const ordered: Located[] = [];
  for (const { page, blocks } of [...flow].sort((a, b) => a.page - b.page))
    for (const block of blocks) ordered.push({ page, block });
  const start = ordered.findIndex(
    (l) =>
      l.block.kind === "heading" &&
      l.block.size >= 19 &&
      clean(l.block.text).toLowerCase() === "patrons",
  );
  if (start < 0) return { blocks: [], warnings: [] };
  // The chapter ends at the `Landmarks` chapter opener: everything on the
  // opener's page that reads after it (later column, or lower in the same
  // column — y increases upward) and every later page is excluded. This
  // keeps the last patron's own column on the shared page (col 0) intact.
  const opener = ordered
    .slice(start + 1)
    .find(
      (l) =>
        (l.block.kind === "heading" || l.block.kind === "subhead") &&
        l.block.size >= 12 &&
        clean(l.block.text).toLowerCase() === "landmarks",
    );
  if (!opener)
    return {
      blocks: ordered.slice(start),
      warnings: [
        ...warnings,
        {
          code: "patron-chapter-unbounded",
          message: "patron chapter has no Landmarks boundary",
        },
      ],
    };
  const after = (m: Located) =>
    m.page > opener.page ||
    (m.page === opener.page &&
      (m.block.col > opener.block.col ||
        (m.block.col === opener.block.col && m.block.y <= opener.block.y)));
  return {
    blocks: [
      ordered[start]!,
      ...ordered.slice(start + 1).filter((m) => !after(m)),
    ],
    warnings,
  };
}

/** p.19 STARTING PATRONS quick-reference: PATRON | FAVOURED CALLINGS |
 * FELLOWSHIP POINTS rows arrive as one sz8 col-0 block per row, the row's
 * columns already merged by the analyzer. */
function startingPatronTable(flow: readonly FlowPage[]) {
  const rows: { raw: string; key: string }[] = [];
  for (const { blocks } of flow) {
    if (!blocks.some((b) => clean(b.text).startsWith("STARTING PATRONS:")))
      continue;
    for (const b of blocks) {
      if (b.kind !== "body" || b.col !== 0 || b.size !== 8) continue;
      const raw = clean(b.text);
      rows.push({ raw, key: raw.toLowerCase() });
    }
  }
  return rows;
}

/** A lone signed/unsigned number standing alone in the row text — the
 * FELLOWSHIP POINTS column (no patron name or Calling contains digits). */
const POINTS_RE = /(?:^|\s)(\+\d+|\d{1,2})(?=\s|$)/;
const POINTS_RE_G = /(?:^|\s)(\+\d+|\d{1,2})(?=\s|$)/g;

function parseCallings(raw: string, points: string | undefined): string[] {
  // The wrapped FAVOURED CALLINGS column can wrap the points value INSIDE
  // a two-word Calling (“Scholar, Treasure +2 Hunter”), so strip the
  // points token before matching to rejoin the column.
  const joined = points ? raw.replace(POINTS_RE_G, "") : raw;
  const found: string[] = [];
  for (const m of joined.matchAll(CALLING_RE)) found.push(titleCase(m[0]));
  return [...new Set(found)];
}

function parsePoints(raw: string): string | undefined {
  return raw.match(POINTS_RE)?.[1];
}

export function extractPatronEntries(
  flow: readonly FlowPage[],
  o: AssembleOpts,
): ContentEntry[] {
  const { blocks: chapter, warnings: chapterWarnings } = chapterBlocks(flow);
  if (!chapter.length) return [];
  const table = startingPatronTable(flow);
  const out: ContentEntry[] = [];
  for (const spec of PATRONS) {
    const warn = (code: string) =>
      warnings.push({ code, message: `${code}: ${spec.name}` });
    const warnings: { code: string; message: string }[] = [...chapterWarnings];
    const pages: number[] = [];
    const at = (l: Located) => pages.push(l.page);
    const lower = (t: string) => clean(t).toLowerCase();

    const headerIdx = chapter.findIndex(
      (l) =>
        l.block.kind === "subhead" &&
        l.block.size >= 12 &&
        l.block.size < 12.5 &&
        lower(l.block.text) === spec.header,
    );
    if (headerIdx < 0) {
      // Without the section opener nothing is trustworthy; drop silently
      // only if the whole chapter is gone, otherwise record a warning.
      warn("patron-section-missing");
      continue;
    }
    at(chapter[headerIdx]!);
    // Everything for this patron reads after its section opener.
    const section = chapter.slice(headerIdx + 1);

    // Stat header (sz13+ name → humanoid line → OCCUPATION small line).
    // Case-sensitive: the running column headers repeat the name lower-case
    // at sz13.79 and must not be mistaken for the stat header.
    const nameBlock = section.find(
      (l) =>
        l.block.kind === "subhead" &&
        l.block.size >= 12.5 &&
        l.block.size < 14.5 &&
        clean(l.block.text) === (spec.statName ?? spec.name),
    );
    if (!nameBlock) warn("patron-stat-header-missing");
    let statLine: string | undefined;
    let occupation: string | undefined;
    if (nameBlock) {
      at(nameBlock);
      const near = (
        pred: (b: FlowBlock) => boolean,
        maxDy: number,
      ): FlowBlock | undefined =>
        section
          .filter(
            (l) =>
              l.page === nameBlock.page &&
              l.block.col === nameBlock.block.col &&
              l.block.y < nameBlock.block.y &&
              nameBlock.block.y - l.block.y <= maxDy &&
              pred(l.block),
          )
          .sort((a, b) => b.block.y - a.block.y)[0]?.block;
      const humanoid = near(
        (b) =>
          b.kind === "body" &&
          b.size === 9 &&
          /^(\w+) humanoid \(/.test(clean(b.text)),
        30,
      );
      if (humanoid) statLine = clean(humanoid.text);
      const occ = near(
        (b) =>
          b.kind === "small" &&
          b.size === 8 &&
          clean(b.text).startsWith("OCCUPATION "),
        60,
      );
      if (occ) occupation = clean(occ.text);
      else warn("patron-occupation-missing");
    }

    // Prose: the sz9 ENCOUNTERING / AS A PATRON runs plus their sz8.5
    // tails (which the column flow scattered onto neighbouring columns).
    const body: Record<"encountering" | "asPatron", string | undefined> = {
      encountering: undefined,
      asPatron: undefined,
    };
    for (const l of section) {
      const t = clean(l.block.text);
      if (l.block.kind !== "body" || l.block.size !== 9) continue;
      if (t.startsWith(spec.encountering)) {
        // A single merged block can hold both runs (Círdan): the analyzer
        // interleaved the two printed columns line by line, so the marker
        // appears mid-text. Split the block verbatim at the marker.
        const markerAt = t.includes(spec.asPatron)
          ? t.indexOf(spec.asPatron)
          : -1;
        if (!body.encountering) {
          body.encountering = markerAt > 0 ? t.slice(0, markerAt).trimEnd() : t;
          at(l);
        }
        if (!body.asPatron && markerAt >= 0) body.asPatron = t.slice(markerAt);
      } else if (t.includes(spec.asPatron) && !body.asPatron) {
        body.asPatron = t;
        at(l);
      }
    }
    if (!body.encountering) warn("patron-encountering-missing");
    if (!body.asPatron) warn("patron-aspatron-missing");
    for (const cont of spec.continuations) {
      const l = section.find(
        (c) =>
          c.block.kind === "body" &&
          c.block.size > 8 &&
          c.block.size < 9 &&
          clean(c.block.text).startsWith(cont.text),
      );
      if (l && body[cont.to]) {
        body[cont.to] = body[cont.to] + " " + clean(l.block.text);
        at(l);
      } else if (!l) warn("patron-continuation-missing");
    }

    // The FELLOWSHIP BONUS ADVANTAGE box (sz7 header + sz8 body below it).
    let advantageHead: string | undefined;
    let advantageBody: string | undefined;
    const boxHead = section.find(
      (l) =>
        l.block.kind === "small" &&
        l.block.size === 7 &&
        clean(l.block.text) === spec.advantage,
    );
    if (boxHead) {
      at(boxHead);
      advantageHead = clean(boxHead.block.text);
      const boxBody = section
        .filter(
          (l) =>
            l.page === boxHead.page &&
            l.block.col === boxHead.block.col &&
            l.block.kind === "small" &&
            l.block.size === 8 &&
            l.block.y < boxHead.block.y &&
            boxHead.block.y - l.block.y <= 35 &&
            /^(\+\d+|\d+)\s/.test(clean(l.block.text)),
        )
        .sort((a, b) => b.block.y - a.block.y)[0];
      if (boxBody) {
        advantageBody = clean(boxBody.block.text);
        at(boxBody);
      } else warn("patron-advantage-body-missing");
    } else warn("patron-advantage-missing");

    // p.19 quick-reference row → FAVOURED CALLINGS / FELLOWSHIP POINTS.
    const row = table.find((r) => r.key.includes(spec.tableKey));
    let callings: string[] = [];
    let points: string | undefined;
    if (row) {
      points = parsePoints(row.raw);
      callings = parseCallings(row.raw, points);
      const boxVal = advantageBody?.match(/^(\+\d+|\d+)/)?.[1];
      if (boxVal && points && boxVal !== points) warn("patron-points-mismatch");
    } else warn("patron-table-row-missing");
    if (!points) points = advantageBody?.match(/^(\+\d+|\d+)/)?.[1];

    const paragraphs: Paragraph[] = [];
    if (statLine) paragraphs.push({ type: "paragraph", text: statLine });
    if (occupation) paragraphs.push({ type: "paragraph", text: occupation });
    for (const key of ["encountering", "asPatron"] as const)
      if (body[key]) paragraphs.push({ type: "paragraph", text: body[key]! });
    if (advantageHead)
      paragraphs.push({ type: "paragraph", text: advantageHead });
    if (advantageBody)
      paragraphs.push({ type: "paragraph", text: advantageBody });
    // Structured tail mirroring the Keepers patron feat description.
    if (callings.length)
      paragraphs.push({
        type: "paragraph",
        text: `FAVOURED CALLINGS: ${callings.join(", ")}`,
      });
    if (points)
      paragraphs.push({
        type: "paragraph",
        text: `FELLOWSHIP POINTS: ${points}`,
      });

    const tags = [
      "patron",
      ...(points !== undefined
        ? [`fellowship-bonus:${points.replace("+", "")}`]
        : []),
      ...callings.map((c) => `favoured-calling:${c}`),
      "lotr-core",
    ];
    out.push({
      id: stableId(o.fingerprint, "feature", spec.name),
      kind: "feature" as const,
      name: spec.name,
      summary: [],
      body: paragraphs,
      tags,
      provenance: {
        book: {
          fingerprint: o.fingerprint,
          title: o.bookTitle,
          edition: o.edition,
        },
        pages: [
          {
            start: Math.min(...pages),
            end: Math.max(...pages),
          },
        ],
        sectionPath: ["patron", spec.name],
      },
      warnings,
    } as unknown as ContentEntry);
  }
  return out;
}
