/**
 * P34 "Trials of Saruman" rollable tables.
 *
 * The book prints eleven dN tables, all with the same anatomy (verified
 * against the printed TABLES index, flow p.148): an uppercase sz9 table
 * title ("BATTLE OUTCOME"), a small sz7 dice header whose text the text
 * layer splits into spaced characters ("d2 0 EVENT" for "D20 EVENT"), then
 * one block per row beginning with its printed range ("1–2 Death Take Us
 * All! …"). The index names each table and its printed page — the
 * authoritative identity of the set — so this module walks the eleven
 * known header locations, parses rows generically, validates coverage of
 * 1..faces, and fails LOUDLY (throws) if any expected table is missing or
 * incomplete rather than silently importing a partial set.
 */
import { stableId } from "@tomeshare/core";
import type { Block, ContentEntry } from "@tomeshare/schema";
import type { Flow, FlowBlock, FlowPage } from "../flow.js";
import type { AssembleOpts } from "../lotr-core/assemble.js";

/* Browser-safe env access: the browser bundle has no `process` global. */
function env(): Record<string, string | undefined> {
  try {
    return typeof process === "undefined" ? {} : (process.env ?? {});
  } catch {
    return {};
  }
}

const DASH = "\u2013";

/** Printed dice headers keyed to page + dice header as the text layer
 * prints it (spaced digits), with the index-canonical table name. */
type TableLoc = {
  name: string;
  page: number;
  header: string;
  faces: number;
};
const TABLES: TableLoc[] = [
  { name: "Wonders of Enedwaith", page: 48, header: "d1 2 EVENT", faces: 12 },
  { name: "Moria Locations", page: 76, header: "d1 2 LOCATION", faces: 12 },
  { name: "Moria Hazards", page: 77, header: "d1 2 HAZARD", faces: 12 },
  { name: "Battle Outcome", page: 85, header: "d2 0 EVENT", faces: 20 },
  {
    name: "Revelation Episodes West of the Anduin",
    page: 120,
    header: "d6 REVELATION EPISODE",
    faces: 6,
  },
  {
    name: "Encounters on the Open River",
    page: 125,
    header: "d1 2 ENCOUNTER",
    faces: 12,
  },
  {
    name: "Encounters in the Wetwang",
    page: 126,
    header: "d1 2 ENCOUNTER",
    faces: 12,
  },
  {
    name: "Revelation Episodes East of the Anduin",
    page: 130,
    header: "d6 REVELATION EPISODE",
    faces: 6,
  },
  {
    name: "Encounters in Ithilien",
    page: 132,
    header: "d1 2 ENCOUNTER",
    faces: 12,
  },
  {
    name: "Morgul Vale Encounters",
    page: 138,
    header: "d1 2 ORDEAL",
    faces: 12,
  },
];
// "Moria Locations" also has a second d12 LOCATION table on p.77 (the
// index lists only one Moria Locations row at printed 72 = flow 76; the
// p.77 header sits under the Hazards block). Discovered generically and
// appended when it parses cleanly.

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
/** "d1 2" → 12: the text layer spaces multi-digit dice headers. */
function headerFaces(text: string): { faces: number; column: string } | null {
  const m = /^d(\d(?:\s\d)?)\s+(.+)$/is.exec(clean(text));
  if (!m) return null;
  const digits = m[1]!.replace(/\s+/g, "");
  if (!/^\d{1,2}$/.test(digits)) return null;
  return { faces: Number(digits), column: clean(m[2]!) };
}

const RANGE =
  /^(\d{1,2})(?:\s*[\-\u2010\u2011\u2012\u2013\u2014]\s*(\d{1,2}))?[.,:)]?\s+\S/;

type Row = { min: number; max: number; text: string };

/** Entries of the Morgul Vale table whose rows the text layer merged
 * into the adventure prose column ("chooses (a DC 15 … 4–5 Ordea…").
 * Recovered by title (all entries are "Ordeal of <Word>"). */
const EMBEDDED_RANGE =
  /(?:^|[.\s])(\d{1,2})[\-\u2010\u2011\u2012\u2013\u2014](\d{1,2})\s((?:Ordeal of )[^.]{3,60}?)(?=[.]|\s[A-Z(]|$)/;

function parseRows(
  blocks: FlowBlock[],
  header: FlowBlock,
  faces: number,
  nextPage?: FlowPage,
  syntheticY = false,
): Row[] | undefined {
  const below = blocks
    .filter(
      (b) =>
        b !== header &&
        (syntheticY
          ? Math.abs(header.y - b.y) < 760
          : b.y < header.y && header.y - b.y < 680) &&
        Math.abs((b.x ?? 0) - header.x) <= 40 &&
        (b.size ?? 0) <= 8.6 &&
        !/^(d\d|d\s?\d)\s/i.test(clean(b.text)),
    )
    .sort((a, b) => b.y - a.y); // PDF y is bottom-up: highest y = first row
  const rows: Row[] = [];
  for (const b of below) {
    const raw = clean(b.text);
    const m = RANGE.exec(raw);
    if (!m) break;
    const min = Number(m[1]);
    const max = m[2] ? Number(m[2]) : min;
    if (min < 1 || max < min || max > faces) break;
    // Non-monotone: the column stopped being this table (a second table's
    // header restarts at 1, or prose begins).
    if (min > max) break;
    if (rows.length && min <= rows[rows.length - 1]!.max) break;
    rows.push({ min, max, text: raw.slice(m[0]!.length - 1).trim() });
  }
  rows.sort((a, b) => a.min - b.min);
  // Cross-page continuation: Moria Locations runs to the foot of p.76 and
  // its 9–12 print at the head of p.77 above the Hazards table.
  const highest = () => (rows.length ? Math.max(...rows.map((q) => q.max)) : 0);
  if (nextPage && rows.length && highest() < faces) {
    const synthetic: FlowBlock = { ...header, y: 0 };
    const carry = parseRows(nextPage.blocks, synthetic, faces, undefined, true);
    if (env().P34_TABLE_DEBUG)
      console.error(
        "CARRY",
        header.y,
        "have",
        JSON.stringify(rows.map((r) => r.max)),
        "carry",
        carry && JSON.stringify(carry.map((r) => [r.min, r.max])),
      );
    for (const r of carry ?? []) if (r.min === highest() + 1) rows.push(r);
    rows.sort((a, b) => a.min - b.min);
  }
  // Interleaved pages: ranges embedded inside merged prose columns
  // (Morgul Vale p.138) fill any gaps the block scan left.
  const missing = (need: number) =>
    !rows.some((r) => r.min <= need && r.max >= need);
  if (missing(1) || rows.some((r, i) => i && r.min !== rows[i - 1]!.max + 1)) {
    for (const b of blocks) {
      const m = EMBEDDED_RANGE.exec(clean(b.text));
      if (!m) continue;
      const min = Number(m[1]),
        max = Number(m[2]);
      if (max > faces || !missing(min)) continue;
      rows.push({ min, max, text: clean(m[3]!) });
    }
    rows.sort((a, b) => a.min - b.min);
  }
  if (env().P34_TABLE_DEBUG)
    console.error(
      "SCAN",
      header.y,
      syntheticY ? "SYN" : "PAGE",
      JSON.stringify(rows.map((r) => [r.min, r.max])),
    );
  return rows.length ? rows : undefined;
}

/** Full 1..faces contiguous coverage (only asserted for a whole table —
 * the cross-page carry scan legitimately returns a partial run). */
function covers(rows: Row[], faces: number): boolean {
  let next = 1;
  for (const r of rows) {
    if (r.min !== next) return false;
    next = r.max + 1;
  }
  return next === faces + 1;
}

function entryOf(
  loc: { name: string; page: number; faces: number; column: string },
  rows: Row[],
  o: AssembleOpts,
): ContentEntry {
  const grid: Block = {
    type: "table",
    header: [`D${loc.faces}`, loc.column],
    rows: rows.map((r) => [
      { text: r.min === r.max ? String(r.min) : `${r.min}${DASH}${r.max}` },
      { text: r.text },
    ]),
  };
  return {
    id: stableId(o.fingerprint, "table", loc.name),
    kind: "table",
    name: loc.name,
    summary: [],
    body: [grid],
    tags: ["reference-table"],
    warnings: [],
    automation: { enabled: false, payload: [] },
    provenance: {
      book: {
        fingerprint: o.fingerprint,
        title: o.bookTitle,
        edition: o.edition,
      },
      pages: [{ start: loc.page }],
      sectionPath: [loc.name],
    },
    formula: `1d${loc.faces}`,
    results: rows.map((r) => ({
      range: { min: r.min, max: r.max },
      weight: r.max - r.min + 1,
      text: r.text,
    })),
  } as unknown as ContentEntry;
}

export function rollTables(
  flow: Flow | readonly FlowPage[],
  o: AssembleOpts,
): ContentEntry[] {
  const pages = "flow" in flow ? flow.flow : (flow as readonly FlowPage[]);
  const out: ContentEntry[] = [];
  for (const spec of TABLES) {
    const pg = pages.find((p) => Number(p.page) === spec.page);
    if (!pg)
      throw new Error(`Trials of Saruman: flow page ${spec.page} missing.`);
    const header = pg.blocks.find(
      (b) => (b.size ?? 0) <= 8 && clean(b.text) === spec.header,
    );
    if (!header)
      throw new Error(
        `Trials of Saruman: table header "${spec.header}" not found on p.${spec.page}.`,
      );
    const fc = headerFaces(header.text);
    if (!fc || fc.faces !== spec.faces)
      throw new Error(
        `Trials of Saruman: dice header p.${spec.page} mis-parsed.`,
      );
    const nextPg = pages.find((q) => Number(q.page) === spec.page + 1);
    const rows = parseRows(pg.blocks, header, spec.faces, nextPg);
    if (!rows || !covers(rows, spec.faces))
      throw new Error(
        `Trials of Saruman: table "${spec.name}" (p.${spec.page}) did not parse to full 1..${spec.faces} coverage.`,
      );
    out.push(entryOf({ ...spec, column: fc.column }, rows, o));
  }
  return out;
}
