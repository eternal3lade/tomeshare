/**
 * P32 "Ruins of Eriador" rollable tables — the two printed dice tables.
 *
 * "Wise-women Disposition" (p.105, right column, header sz7
 * `D12 DISPOSITION` under the THE WISE-WOMEN box): five sz8 rows, each a
 * single block "<range> <disposition>".
 *
 * "Lost in Mount Gram" (p.116, left column, header sz7
 * `D20 RESULT DESCRIPTION`): ten sz8 rows. The RESULT column wrapped into
 * one to three lines and the analyzer merged the two printed columns
 * line-by-line, so each row block is "<range> <result-head> …<result
 * tail>…" with the result tail spliced into the middle of the description
 * ("hundreds of Remains Dwarves", "the PlayerPit heroes", "with a Footpad
 * DC 15"). Rows are re-joined from the flow with printed anchor literals
 * per row — the book is frozen and layout-anchored literals are the
 * proven pattern (cf. lotr-core/patrons.ts PATRONS, keepers/reference.ts
 * items): each row names its leading result words and the literal
 * fragments to cut out of the merged description (removed at their last
 * occurrence). A row whose anchors do not match verbatim drops the whole
 * table, so a different book yields nothing.
 */
import { stableId } from "@tomeshare/core";
import type { Block, ContentEntry } from "@tomeshare/schema";
import type { Flow, FlowBlock, FlowPage } from "../flow.js";
import type { AssembleOpts } from "../lotr-core/assemble.js";

type RowSpec = {
  min: number;
  max: number;
  /** Leading result words directly after the printed range. */
  lead?: string;
  /** Result words the line merge spliced into the description. */
  embedded?: string[];
};
type TableSpec = {
  name: string;
  /** The sz7 printed header, verbatim. */
  header: string;
  faces: number;
  /** Printed column labels (after the dice column). */
  columns: string[];
  rows: RowSpec[];
};

// en-dash as printed in the ranges.
const DASH = "\u2013";
const TABLES: TableSpec[] = [
  {
    name: "Wise-women Disposition",
    header: "D12 DISPOSITION",
    faces: 12,
    columns: ["Disposition"],
    rows: [
      { min: 1, max: 3 },
      { min: 4, max: 6 },
      { min: 7, max: 9 },
      { min: 10, max: 11 },
      { min: 12, max: 12 },
    ],
  },
  {
    name: "Lost in Mount Gram",
    header: "D20 RESULT DESCRIPTION",
    faces: 20,
    columns: ["Result", "Description"],
    rows: [
      { min: 1, max: 2, lead: "Radgul" },
      { min: 3, max: 4, lead: "Grisly", embedded: ["Remains"] },
      { min: 5, max: 6, lead: "Skulls for", embedded: ["the Orc-king"] },
      { min: 7, max: 9, lead: "Orc-warrens" },
      { min: 10, max: 10, lead: "Bottomless", embedded: ["Pit"] },
      { min: 11, max: 13, lead: "Orc Patrols" },
      { min: 14, max: 15, lead: "A Little", embedded: ["Footpad"] },
      { min: 16, max: 17, lead: "Torture", embedded: ["Chambers"] },
      { min: 18, max: 19, lead: "The Haunted", embedded: ["Dungeons"] },
      { min: 20, max: 20, lead: "A Riddle", embedded: ["Solved"] },
    ],
  },
];

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const rangeText = (r: RowSpec) =>
  r.min === r.max ? String(r.min) : `${r.min}${DASH}${r.max}`;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Remove the last occurrence of a spliced result fragment. */
function cut(text: string, frag: string): string | undefined {
  const re = new RegExp(`(^|\\s)${escapeRe(frag)}(?=\\s|$)`, "g");
  let last: RegExpExecArray | null = null;
  for (let m = re.exec(text); m; m = re.exec(text)) last = m;
  if (!last) {
    // A fragment merged onto a neighbouring word without a space
    // ("the PlayerPit heroes" for "Bottomless Pit").
    const tight = text.lastIndexOf(frag);
    if (tight < 0) return undefined;
    return text.slice(0, tight) + text.slice(tight + frag.length);
  }
  return (
    text.slice(0, last.index) + text.slice(last.index + last[0].length)
  ).replace(/\s+/g, " ");
}

function parseRow(block: FlowBlock, spec: RowSpec) {
  const raw = clean(block.text);
  if (!raw.startsWith(rangeText(spec) + " ")) return undefined;
  let rest = raw.slice(rangeText(spec).length + 1);
  let result = "";
  if (spec.lead) {
    if (!rest.startsWith(spec.lead + " ")) return undefined;
    result = spec.lead;
    rest = rest.slice(spec.lead.length + 1);
  }
  for (const frag of spec.embedded ?? []) {
    const cutText = cut(rest, frag);
    if (!cutText) return undefined;
    rest = cutText;
    result += " " + frag;
  }
  const description = clean(rest);
  if (!description) return undefined;
  return {
    result,
    description,
    range: { min: spec.min, max: spec.max },
    weight: spec.max - spec.min + 1,
  };
}

type FoundRow = {
  result: string;
  description: string;
  range: { min: number; max: number };
  weight: number;
};
type Extracted = {
  name: string;
  formula: string;
  page: number;
  body: Block[];
  results: {
    range: { min: number; max: number };
    weight: number;
    text: string;
  }[];
};

function extractTable(
  spec: TableSpec,
  page: number,
  blocks: FlowBlock[],
): Extracted | undefined {
  const header = blocks.find(
    (b) => b.size === 7 && clean(b.text) === spec.header,
  );
  if (!header) return undefined;
  const candidates = blocks
    .filter(
      (b) =>
        (b.kind === "small" || b.kind === "body") &&
        b.size === 8 &&
        Math.abs(b.x - header.x) <= 8 &&
        b.y < header.y,
    )
    .sort((a, b) => b.y - a.y);
  const rows = spec.rows.map((r) => {
    for (const b of candidates) {
      const row = parseRow(b, r);
      if (row) return row;
    }
    return undefined;
  });
  if (rows.some((r) => r === undefined)) return undefined;
  const found = rows as FoundRow[];
  let next = 1;
  for (const r of found) {
    if (r.range.min !== next) return undefined;
    next = r.range.max + 1;
  }
  if (next !== spec.faces + 1) return undefined;
  const grid: Block = {
    type: "table",
    header: [`D${spec.faces}`, ...spec.columns],
    rows: found.map((r, i) => {
      const cells = [rangeText(spec.rows[i]!)];
      if (r.result) cells.push(r.result);
      cells.push(r.description);
      return cells.map((text) => ({ text }));
    }),
  };
  return {
    name: spec.name,
    formula: `1d${spec.faces}`,
    page,
    body: [grid],
    results: found.map((r) => ({
      range: r.range,
      weight: r.weight,
      text: r.result ? `${r.result} — ${r.description}` : r.description,
    })),
  };
}

function entryOf(t: Extracted, o: AssembleOpts): ContentEntry {
  return {
    id: stableId(o.fingerprint, "table", t.name),
    kind: "table",
    name: t.name,
    summary: [],
    body: t.body,
    tags: ["reference-table"],
    warnings: [],
    automation: { enabled: false, payload: [] },
    provenance: {
      book: {
        fingerprint: o.fingerprint,
        title: o.bookTitle,
        edition: o.edition,
      },
      pages: [{ start: t.page }],
      sectionPath: [t.name],
    },
    formula: t.formula,
    results: t.results,
  } as unknown as ContentEntry;
}

export function rollTables(
  flow: Flow | readonly FlowPage[],
  o: AssembleOpts,
): ContentEntry[] {
  const pages = "flow" in flow ? flow.flow : (flow as readonly FlowPage[]);
  const out: ContentEntry[] = [];
  for (const spec of TABLES)
    for (const { page, blocks } of pages) {
      const t = extractTable(spec, page, blocks);
      if (t) {
        out.push(entryOf(t, o));
        break;
      }
    }
  return out;
}
