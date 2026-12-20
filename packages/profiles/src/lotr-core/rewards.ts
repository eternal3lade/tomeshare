// P12 rewards structural pass: deterministic detection of the
// roll-table structures the frozen inventory describes
// ("rewards split across hoards/treasure/artefact tables").
// This module only classifies STRUCTURE (lead, header lines, row
// format, pages) — it never extracts table content as entries.
import type { FlowBlock, FlowPage } from "../flow.js";

export type RewardTableFormat =
  | "numeric_range" // rows start "12-18" style die ranges
  | "numeric" // rows start with a plain number
  | "dice_notation" // rows start with dice notation ("4d8")
  | "ranked" // rows start with a lowercase rank word
  | "plain"; // rows have no detectable value prefix

export interface RewardTable {
  title: string; // uppercase title as printed (trailing punctuation trimmed)
  page: number; // page of the lead block
  pages: number[]; // every page the table's rows touch
  headers: string[]; // all-caps caption lines inside the table, in order
  rows: number; // count of row blocks consumed
  format: RewardTableFormat;
}

const TABLE_WORD = /\bTABLE\b/i;
const NUMERIC_RANGE = /^\d+\s*[-–—]\s*\d+/;
const NUMERIC = /^\d+\s/;
const DICE = /^\d+d\d/i;
const RANKED = /^[a-z]+[a-z’'-]*\s/;

function hasLowercase(text: string): boolean {
  return /\p{Ll}/u.test(text);
}

/** The printed title: the leading run of all-caps tokens that contains
 * the word TABLE, with trailing punctuation trimmed. */
function extractTitle(text: string): string | null {
  const tokens = text.trim().split(/\s+/);
  const kept: string[] = [];
  for (const token of tokens) {
    if (!/^[^a-z]+$/.test(token)) break;
    kept.push(token);
  }
  const title = kept
    .join(" ")
    .trim()
    .replace(/[:.,;]+$/, "")
    .trim();
  if (!TABLE_WORD.test(title)) return null;
  return title;
}

function rowFormat(text: string): RewardTableFormat {
  if (NUMERIC_RANGE.test(text)) return "numeric_range";
  if (DICE.test(text)) return "dice_notation";
  if (NUMERIC.test(text)) return "numeric";
  if (RANKED.test(text)) return "ranked";
  return "plain";
}

const FORMAT_PRIORITY: RewardTableFormat[] = [
  "numeric_range",
  "dice_notation",
  "numeric",
  "ranked",
  "plain",
];

/** Blocks in reading order: columns left-to-right, top-to-bottom. */
function readingOrder(page: FlowPage): FlowBlock[] {
  return [...page.blocks].sort((a, b) => a.col - b.col || b.y - a.y);
}

interface PendingTable {
  title: string;
  page: number;
  pages: Set<number>;
  headers: string[];
  formats: RewardTableFormat[];
  rows: number;
}

function finish(pending: PendingTable): RewardTable {
  const format =
    FORMAT_PRIORITY.find((f) => pending.formats.includes(f)) ?? "plain";
  return {
    title: pending.title,
    page: pending.page,
    pages: [...pending.pages].sort((a, b) => a - b),
    headers: pending.headers,
    rows: pending.rows,
    format,
  };
}

/**
 * Detect roll-table structures in a page-ordered flow. A table starts at
 * a display-sized all-caps lead whose leading all-caps run contains the
 * word "TABLE"; it consumes following small/body blocks until a section
 * heading, a new lead, or a display paragraph that is not an all-caps
 * continuation of the same table.
 */
export function detectRewardTables(pages: FlowPage[]): RewardTable[] {
  const tables: RewardTable[] = [];
  let pending: PendingTable | null = null;
  // All-caps caption line seen while no table is open (a co-located lead
  // can start after its first caption on another page).
  let orphanHeader: string | null = null;

  for (const p of pages) {
    const blocks = readingOrder(p);
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i]!;
      const isDisplay = b.size >= p.bodySize + 0.4;

      if (b.kind === "heading" || b.kind === "subhead") {
        if (pending) tables.push(finish(pending));
        pending = null;
        continue;
      }

      if (isDisplay) {
        const title = extractTitle(b.text);
        if (title) {
          if (pending) tables.push(finish(pending));
          pending = {
            title,
            page: p.page,
            pages: new Set([p.page]),
            headers: orphanHeader ? [orphanHeader] : [],
            formats: [],
            rows: 0,
          };
          orphanHeader = null;
          continue;
        }
        if (pending && !hasLowercase(b.text)) {
          // All-caps mid-table caption lead: continue only when the next
          // block looks like table material (a caption or a row line).
          const next = blocks[i + 1];
          const rowLike =
            next !== undefined &&
            (next.kind === "small" || rowFormat(next.text) !== "plain");
          if (rowLike) continue;
        }
        if (pending) tables.push(finish(pending)); // display prose ends the table
        pending = null;
        continue;
      }

      // Body text at or below body size.
      if (pending) {
        const openTable = pending;
        if (b.kind === "small" && !hasLowercase(b.text)) {
          openTable.headers.push(b.text.trim());
          continue;
        }
        openTable.rows += 1;
        openTable.pages.add(p.page);
        openTable.formats.push(rowFormat(b.text));
      } else if (b.kind === "small" && !hasLowercase(b.text)) {
        orphanHeader = b.text.trim();
      }
    }
  }
  if (pending) tables.push(finish(pending));
  return tables;
}
