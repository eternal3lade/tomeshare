import { normalizeName, stableId } from "@tomeshare/core";
import type { FlowPage } from "../flow.js";

// Deterministic equipment-row detection for tables rendered as printed
// column grids (see docs/PHASE1_PLAN.md P14): rows are found by geometry
// (small/body font inside table regions, cells paired by y across x
// columns), never by guessing item names. Table identity and category come
// from the printed column header schema only.

export type EquipmentCategory =
  "weapon" | "armor" | "gear" | "service" | "mount" | "valuables";

export type TableCategory = EquipmentCategory | "other" | "reference";

export interface DetectedTable {
  tableKey: string;
  page: number;
  y: number;
  category: TableCategory;
  columns: string[];
  rowCount: number;
  labelRows: number;
  orphanRows: number;
  units: number;
  rollSuppressed: boolean;
  /** Internal: printed first-column text per row, used for roll-table suppression. */
  firstCells: string[];
  /** Internal: most recent in-table section band (e.g. "Martial Melee"). */
  band?: string;
}

export interface EquipmentUnit {
  id: string;
  key: string;
  category: EquipmentCategory;
  name: string;
  slug: string;
  pages: number[];
  cost: string | null;
  weight: string | null;
  weightPrintedNone: boolean;
  columns: Record<string, string>;
  notes: string[];
  warnings: string[];
  tableKey: string;
  duplicateRows: number;
}

export interface EquipmentScan {
  tables: DetectedTable[];
  units: EquipmentUnit[];
  unclaimedRowBlocks: number;
}

// Font bands observed in the verified flow: table headers render at 7.0pt,
// row cells at 8.0pt; section titles and prose sit at 8.5pt+.
const HEADER_MIN = 6.8;
const HEADER_MAX = 7.3;
const ROW_MIN = 7.8;
const ROW_MAX = 8.4;
const ROW_Y_TOLERANCE = 4;
const HEADER_MERGE_Y = 3;
const CONTINUATION_TOP_Y = 600;
const PAGE_COLUMN_SPLIT = 0.5;

const HEADER_VOCABULARY = [
  "cost",
  "weight",
  "damage",
  "properties",
  "armour",
  "armor",
  "class",
  "speed",
  "carrying",
  "capacity",
  "constitution",
  "item",
  "service",
  "value",
  "treasure",
  "mount",
  "d20",
];

const COST_RE = /(\d+(?:\.\d+)?)\s+([gsc])\b/g;
const WEIGHT_RE = /(\d+(?:\.\d+)?|½|¾|\d+\s?\/\s?\d+)\s*(?:lbs?\.?|lb\.)/i;
const DAMAGE_RE =
  /^(\d+d\d+(?:\s*[+-]\s*\d+)?)\s+(bludgeoning|piercing|slashing)\b/i;
const AC_RE =
  /^(\+?\d+(?:\s*\+\s*Dex\s*(?:mod(?:\.|ifier)?)?(?:\s*\(max\s*\d+\))?)?)/i;
const NONE_TOKENS = new Set(["", "-", "—", "–"]);

interface HeaderRecord {
  page: number;
  pageCol: number;
  x: number;
  y: number;
  text: string;
  tokens: string[];
  category: TableCategory;
}

interface Cell {
  page: number;
  pageCol: number;
  x: number;
  y: number;
  text: string;
}

function pageColumnOf(block: { x: number }, page: FlowPage): number {
  return block.x >= page.width * PAGE_COLUMN_SPLIT ? 1 : 0;
}

function headerTokens(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 0);
}

function categoryFromTokens(tokens: string[]): TableCategory {
  const has = (t: string) => tokens.includes(t);
  if (has("damage")) return "weapon";
  if (has("armour") || has("armor")) return "armor";
  if (has("carrying") || has("speed")) return "mount";
  if (has("service")) return "service";
  if (has("value") || has("treasure")) return "valuables";
  if (has("cost")) return "gear";
  return "other";
}

function isValueLeading(text: string): boolean {
  const t = text.trimStart();
  return /^\d+(?:\.\d+)?\s+[gsc]\b/.test(t) || /^[-+\d]/.test(t);
}

function collapseSpaces(text: string): string {
  return text.replace(/[ \t\u00a0]+/g, " ").trim();
}

function allCostMatches(text: string): RegExpExecArray[] {
  const out: RegExpExecArray[] = [];
  COST_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = COST_RE.exec(text)) !== null) out.push(m);
  return out;
}

interface ParsedValues {
  name: string;
  cost: string | null;
  weight: string | null;
  weightPrintedNone: boolean;
  notes: string[];
}

function cleanNoteFragment(text: string): string[] {
  const clean = collapseSpaces(text.replace(/^\*+\s*/, ""));
  return clean.length > 0 && !NONE_TOKENS.has(clean) ? [clean] : [];
}

// Parses a single inline "NAME COST WEIGHT" row (gear/service tables render
// every column inside one text run).
function parseInlineRow(text: string): ParsedValues | null {
  const costs = allCostMatches(text);
  if (costs.length === 0) return null;
  const last = costs[costs.length - 1]!;
  const cost = `${last[1]} ${last[2]}`;
  let name = text.slice(0, last.index);
  let after = text.slice(last.index + last[0].length);
  const notes: string[] = [];

  const trailingParen = /\(([^)]*)\)\s*$/.exec(text);
  if (
    trailingParen &&
    trailingParen.index < last.index &&
    last.index < trailingParen.index + trailingParen[0].length
  ) {
    // Cost printed inside a trailing parenthetical qualifier.
    name = text.slice(0, trailingParen.index);
    const inside = trailingParen[1]!;
    const inner = allCostMatches(inside);
    const innerLast = inner[inner.length - 1]!;
    notes.push(...cleanNoteFragment(inside.replace(innerLast[0], "")));
    after = "";
  }

  let weight: string | null = null;
  let weightPrintedNone = false;
  const trimmedAfter = after.trim();
  if (NONE_TOKENS.has(trimmedAfter)) {
    weightPrintedNone = trimmedAfter.length > 0;
  } else {
    const wm = WEIGHT_RE.exec(after);
    if (wm) {
      weight = collapseSpaces(wm[0]);
      const rest =
        after.slice(0, wm.index) + after.slice(wm.index + wm[0].length);
      const paren = /\(([^)]*)\)/g.exec(rest);
      if (paren) notes.push(...cleanNoteFragment(paren[1]!));
    } else {
      const paren = /\(([^)]*)\)/g.exec(after);
      if (paren) notes.push(...cleanNoteFragment(paren[1]!));
    }
  }

  return {
    name: collapseSpaces(name.replace(/[•*\s]+$/, "")),
    cost,
    weight,
    weightPrintedNone,
    notes,
  };
}

// Splits "20 s 9 lbs NAME2 5 s 3 lbs NAME3 1 g —" runs (value columns that
// carry sub-table columns) into sequential inline segments.
function parseValueCellChain(text: string): {
  leading: { cost: string; weight: string | null };
  embedded: ParsedValues[];
} {
  const costs = allCostMatches(text);
  if (costs.length === 0)
    return { leading: { cost: "", weight: null }, embedded: [] };
  const first = costs[0]!;
  const leading = {
    cost: `${first[1]} ${first[2]}`,
    weight: null as string | null,
  };
  let pos = first.index + first[0].length;
  const headWeight =
    /^(\s+)(\d+(?:\.\d+)?|½|¾|\d+\s?\/\s?\d+)\s*(?:lbs?\.?|lb\.)/i.exec(
      text.slice(pos),
    );
  if (headWeight) {
    leading.weight = collapseSpaces(headWeight[0]);
    pos += headWeight[0].length;
  }
  const embedded: ParsedValues[] = [];
  for (const m of costs.slice(1)) {
    if (m.index < pos) continue;
    const seg =
      text.slice(pos, m.index) + text.slice(m.index, m.index + m[0].length);
    const parsed = parseInlineRow(
      seg + " " + text.slice(m.index + m[0].length, nextSegmentEnd(text, m)),
    );
    if (parsed) embedded.push(parsed);
    pos = nextSegmentEnd(text, m);
  }
  return { leading, embedded };
}

function nextSegmentEnd(text: string, costMatch: RegExpExecArray): number {
  let end = costMatch.index + costMatch[0].length;
  const wm = /^\s*(\d+(?:\.\d+)?|½|¾|\d+\s?\/\s?\d+)\s*(?:lbs?\.?|lb\.)/i.exec(
    text.slice(end),
  );
  if (wm) end += wm[0].length;
  return end;
}

// Splits printed property lists on top-level commas only (parenthetical
// ranges like "thrown (range 20/60)" stay intact).
function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of text) {
    if (ch === "(") depth += 1;
    if (ch === ")") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      parts.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  parts.push(current);
  return parts;
}

function parseWeaponValue(text: string, unit: EquipmentUnit): void {
  let rest = collapseSpaces(text);
  const damage = DAMAGE_RE.exec(rest);
  if (damage) {
    unit.columns.damage = collapseSpaces(`${damage[1]} ${damage[2]}`);
    rest = rest.slice(damage[0].length);
  } else if (rest.length > 0) {
    unit.warnings.push("damage-column-unparsed");
  }
  const wm = WEIGHT_RE.exec(rest);
  if (wm) {
    unit.weight = collapseSpaces(wm[0]);
    rest = rest.slice(0, wm.index) + " " + rest.slice(wm.index + wm[0].length);
  } else if (NONE_TOKENS.has(rest.trim())) {
    unit.weightPrintedNone = rest.trim().length > 0;
    rest = "";
  }
  const props = splitTopLevel(rest)
    .map((p) => collapseSpaces(p))
    .filter((p) => !NONE_TOKENS.has(p));
  if (props.length > 0) unit.columns.properties = props.join(", ");
}

function parseArmorValue(text: string, unit: EquipmentUnit): void {
  const rest = collapseSpaces(text);
  const wm = WEIGHT_RE.exec(rest);
  let weightZone = rest;
  if (wm) {
    unit.weight = collapseSpaces(wm[0]);
    weightZone = rest.slice(0, wm.index);
  } else if (NONE_TOKENS.has(rest.trim())) {
    unit.weightPrintedNone = rest.trim().length > 0;
  }
  const ac = AC_RE.exec(weightZone.trim());
  if (ac) {
    unit.columns.ac = collapseSpaces(ac[1]!);
    const fatigueZone = weightZone.trim().slice(ac[0].length);
    if (!NONE_TOKENS.has(fatigueZone.trim())) {
      unit.columns.fatigue = collapseSpaces(fatigueZone);
    }
  } else {
    unit.warnings.push("ac-column-unparsed");
  }
}

function parseMountValue(text: string, unit: EquipmentUnit): void {
  const speed = /(\d+\s*ft\.?)/i.exec(text);
  if (speed) unit.columns.speed = collapseSpaces(speed[1]!);
  const carrying = /(\d+\s*lbs?\.?)/i.exec(text);
  if (carrying) unit.columns.carryingCapacity = collapseSpaces(carrying[1]!);
  const con = /(\d+\s*\([+-]\d+\))/.exec(text);
  if (con) unit.columns.constitution = collapseSpaces(con[1]!);
}

export function scanEquipmentTables(
  flow: { flow: FlowPage[] },
  fingerprint: string,
): EquipmentScan {
  const tables: DetectedTable[] = [];
  const units = new Map<string, EquipmentUnit>();
  const tableAt = (header: HeaderRecord): DetectedTable => {
    const key = `p${header.page}-y${Math.round(header.y)}`;
    const existing = tables.find((t) => t.tableKey === key);
    if (existing) return existing;
    const t: DetectedTable = {
      tableKey: key,
      page: header.page,
      y: Math.round(header.y),
      category: header.category,
      columns: header.tokens.filter((tok) => HEADER_VOCABULARY.includes(tok)),
      rowCount: 0,
      labelRows: 0,
      orphanRows: 0,
      units: 0,
      rollSuppressed: false,
      firstCells: [],
    };
    tables.push(t);
    return t;
  };

  // Per page-column state persisted across pages for table continuation.
  const activeByPageColumn = new Map<string, DetectedTable>();
  let unclaimedRowBlocks = 0;
  const suppressed: DetectedTable[] = [];

  for (const page of flow.flow) {
    const headers: HeaderRecord[] = [];
    const cells: Cell[] = [];
    for (const block of page.blocks) {
      if (block.kind !== "body" && block.kind !== "small") continue;
      if (block.size >= HEADER_MIN && block.size <= HEADER_MAX) {
        const tokens = headerTokens(block.text);
        if (!tokens.some((t) => HEADER_VOCABULARY.includes(t))) continue;
        headers.push({
          page: page.page,
          pageCol: pageColumnOf(block, page),
          x: block.x,
          y: block.y,
          text: collapseSpaces(block.text),
          tokens,
          category: categoryFromTokens(tokens),
        });
      } else if (block.size >= ROW_MIN && block.size <= ROW_MAX) {
        cells.push({
          page: page.page,
          pageCol: pageColumnOf(block, page),
          x: block.x,
          y: block.y,
          text: block.text,
        });
      }
    }

    // Merge header runs printed on one baseline into one schema record.
    const merged: HeaderRecord[] = [];
    for (const h of headers.sort((a, b) => a.x - b.x)) {
      const prev = merged.find(
        (m) => m.pageCol === h.pageCol && Math.abs(m.y - h.y) <= HEADER_MERGE_Y,
      );
      if (prev) {
        prev.text = collapseSpaces(prev.text + " " + h.text);
        prev.tokens = [...prev.tokens, ...h.tokens];
        prev.category = categoryFromTokens(prev.tokens);
      } else {
        merged.push({ ...h });
      }
    }
    // Every detected printed schema is itself a reported table, even with
    // no claimable rows (header-only detection must remain visible).
    for (const h of merged) tableAt(h);

    for (const pageCol of [0, 1]) {
      const colHeaders = merged
        .filter((h) => h.pageCol === pageCol)
        .sort((a, b) => b.y - a.y);
      const colCells = cells
        .filter((c) => c.pageCol === pageCol)
        .sort((a, b) => b.y - a.y || a.x - b.x);
      let claimedInPage = false;

      // Group cells into rows by y tolerance.
      const rows: Cell[][] = [];
      for (const cell of colCells) {
        const row = rows.find((r) =>
          r.some((c) => Math.abs(c.y - cell.y) <= ROW_Y_TOLERANCE),
        );
        if (row) row.push(cell);
        else rows.push([cell]);
      }
      rows.sort((a, b) => b[0]!.y - a[0]!.y);

      for (const row of rows) {
        row.sort((a, b) => a.x - b.x);
        const rowY = row[0]!.y;
        const above = colHeaders.filter((h) => h.y > rowY + ROW_Y_TOLERANCE);
        let table: DetectedTable | undefined;
        if (above.length > 0) {
          table = tableAt(above[above.length - 1]!);
        } else if (!claimedInPage && rowY >= CONTINUATION_TOP_Y) {
          table = activeByPageColumn.get(`${page.page - 1}:${pageCol}`);
        } else if (!claimedInPage) {
          const cross = merged
            .filter(
              (h) =>
                h.pageCol !== pageCol && h.page === page.page && h.y > rowY,
            )
            .sort((a, b) => a.y - b.y);
          if (cross.length > 0) table = tableAt(cross[0]!);
        } else {
          // A page-column continues the table it already claimed until a
          // header above (rule 1) reassigns it; other columns' headers do
          // not apply.
          table = activeByPageColumn.get(`${page.page}:${pageCol}`);
        }
        if (!table) {
          unclaimedRowBlocks += row.length;
          continue;
        }
        claimedInPage = true;
        activeByPageColumn.set(`${page.page}:${pageCol}`, table);
        table.rowCount += 1;
        ingestRow(table, row, units, fingerprint);
      }
    }
    // Carry active tables forward for pages with no cells in a column.
    for (const pageCol of [0, 1]) {
      const carried = activeByPageColumn.get(`${page.page}:${pageCol}`);
      if (carried)
        activeByPageColumn.set(`${page.page + 1}:${pageCol}`, carried);
    }
  }

  // Suppress roll/lookup tables: no units were claimable AND the majority
  // of rows' printed first cells are dice or plain numbers.
  for (const table of tables) {
    if (table.firstCells.length === 0 || table.units > 0) continue;
    if (
      table.firstCells.filter((c) => /^[-+\d]/.test(c.trim())).length /
        table.firstCells.length >=
      0.5
    ) {
      table.category = "reference";
      table.rollSuppressed = true;
      suppressed.push(table);
    }
  }
  if (suppressed.length > 0) {
    const keys = new Set(suppressed.map((t) => t.tableKey));
    for (const key of keys) {
      for (const unit of [...units.values()]) {
        if (unit.tableKey === key) units.delete(unit.key);
      }
    }
    for (const table of suppressed) {
      table.units = 0;
    }
  }

  return {
    tables: tables.sort((a, b) => a.page - b.page || b.y - a.y),
    units: [...units.values()].sort(
      (a, b) => a.pages[0]! - b.pages[0]! || a.name.localeCompare(b.name),
    ),
    unclaimedRowBlocks,
  };
}

function upsertUnit(
  units: Map<string, EquipmentUnit>,
  unit: EquipmentUnit,
): void {
  const existing = units.get(unit.key);
  if (!existing) {
    units.set(unit.key, unit);
    return;
  }
  existing.duplicateRows += 1;
  for (const p of unit.pages) {
    if (!existing.pages.includes(p)) existing.pages.push(p);
  }
  existing.pages.sort((a, b) => a - b);
}

function makeUnit(
  table: DetectedTable,
  fingerprint: string,
  category: EquipmentCategory,
  name: string,
  page: number,
): EquipmentUnit {
  const slug = normalizeName(name).replace(/\s+/g, "-");
  const key = `equipment:${category}:${slug}`;
  return {
    id: stableId(fingerprint, `equipment:${category}`, slug),
    key,
    category,
    name,
    slug,
    pages: [page],
    cost: null,
    weight: null,
    weightPrintedNone: false,
    columns: {},
    notes: [],
    warnings: [],
    tableKey: table.tableKey,
    duplicateRows: 0,
  };
}

function ingestRow(
  table: DetectedTable,
  row: Cell[],
  units: Map<string, EquipmentUnit>,
  fingerprint: string,
): void {
  table.firstCells.push(row[0]!.text.trimStart());
  if (table.category === "other" || table.category === "reference") return;
  const page = row[0]!.page;
  const nameCells = row.filter((c) => !isValueLeading(c.text));
  const valueCells = row.filter((c) => isValueLeading(c.text));

  if (nameCells.length === 0) {
    table.orphanRows += 1;
    return;
  }

  if (
    table.category === "gear" ||
    table.category === "service" ||
    table.category === "valuables"
  ) {
    const nameText = collapseSpaces(nameCells.map((c) => c.text).join(" "));
    const parsed = parseInlineRow(nameText);
    const chain =
      valueCells.length > 0
        ? parseValueCellChain(valueCells.map((c) => c.text).join(" "))
        : null;
    const leadingCost =
      chain && chain.leading.cost.length > 0 ? chain.leading.cost : null;
    const cost = parsed ? parsed.cost : leadingCost;
    if (!cost || nameText.length === 0) {
      table.labelRows += 1;
      return;
    }
    const name = parsed ? parsed.name : nameText;
    if (name.length === 0) {
      table.labelRows += 1;
      return;
    }
    const unit = makeUnit(table, fingerprint, table.category, name, page);
    unit.cost = cost;
    if (parsed) {
      unit.weight = parsed.weight;
      unit.weightPrintedNone = parsed.weightPrintedNone;
      unit.notes.push(...parsed.notes);
    } else if (chain && chain.leading.weight) {
      unit.weight = chain.leading.weight;
      unit.warnings.push("value-column-carried-attributes");
    }
    if (chain) {
      for (const embedded of chain.embedded) {
        const sub = makeUnit(
          table,
          fingerprint,
          table.category,
          embedded.name,
          page,
        );
        sub.cost = embedded.cost;
        sub.weight = embedded.weight;
        sub.weightPrintedNone = embedded.weightPrintedNone;
        sub.notes.push(...embedded.notes);
        sub.warnings.push("sub-column-cell");
        upsertUnit(units, sub);
        table.units += 1;
      }
    }
    upsertUnit(units, unit);
    table.units += 1;
    return;
  }

  // Two-band tables (weapon/armor/mount): name cell carries the name and
  // cost; the far band carries the stat columns at the same y.
  const head = parseInlineRow(nameCells.map((c) => c.text).join(" "));
  const nameText = collapseSpaces(nameCells.map((c) => c.text).join(" "));
  if (!head && !valueCells.length) {
    // In-table section bands (e.g. "Simple Melee Weapons") are the book's
    // only proficiency classification: a band row carries no cost or value
    // cells and stamps every following row until the next band or table
    // header (DetectedTable persists across pages).
    if (table.category === "weapon") {
      const band = /^(simple|martial)\s+(melee|ranged)\s+weapons?\.?$/i.exec(
        nameText,
      );
      if (band)
        table.band =
          band[1]![0]!.toUpperCase() +
          band[1]!.slice(1).toLowerCase() +
          " " +
          band[2]![0]!.toUpperCase() +
          band[2]!.slice(1).toLowerCase();
    }
    table.labelRows += 1;
    return;
  }
  const name = head ? head.name : nameText;
  if (name.length === 0) {
    table.labelRows += 1;
    return;
  }
  // In-table section bands (e.g. "Simple Melee Weapons", "Martial Ranged
  // Weapons") are the book's only proficiency classification: they carry no
  // cost or value cells and stamp every following row of the table until the
  // next band or header (tables continue across pages via DetectedTable).
  const unit = makeUnit(table, fingerprint, table.category, name, page);
  if (head) {
    unit.cost = head.cost;
    unit.notes.push(...head.notes);
  }
  const valueText = collapseSpaces(valueCells.map((c) => c.text).join(" "));
  if (valueText.length === 0) {
    if (unit.cost !== null) unit.warnings.push("value-row-unaligned");
    upsertUnit(units, unit);
    table.units += 1;
    return;
  }
  if (table.category === "weapon") {
    parseWeaponValue(valueText, unit);
    // Proficiency is the band in force when the row was printed (DL: printed
    // tables carry no per-row column; the band IS the classification).
    if (table.band) unit.columns.proficiency = table.band;
  } else if (table.category === "armor") parseArmorValue(valueText, unit);
  else if (table.category === "mount") parseMountValue(valueText, unit);
  upsertUnit(units, unit);
  table.units += 1;
}
