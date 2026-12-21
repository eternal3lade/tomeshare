import { stableId } from "@tomeshare/core";
import type { Block, ContentEntry } from "@tomeshare/schema";
import type { Flow, FlowBlock } from "../flow.js";
import type { AssembleOpts } from "./assemble.js";

// Flow is column-major; a full-width table may be interrupted by unrelated prose.
function lines(blocks: FlowBlock[]) {
  const out: FlowBlock[][] = [];
  for (const b of [...blocks].sort((a, b) => b.y - a.y)) {
    const last = out.at(-1);
    if (last && last[0]!.y - b.y <= (last[0]!.size === b.size ? 8 : 2))
      last.push(b);
    else out.push([b]);
  }
  return out.map((line) => line.sort((a, b) => a.x - b.x));
}
const interval = /^(\d{1,4})(?:\s*[-–—]\s*(\d{1,4}))?(?:\s+|$)/;
function rolls(data: string[][], faces: number, column: number) {
  const results = [];
  for (const row of data) {
    const m = interval.exec(row[column]!);
    if (!m) return;
    const min = Number(m[1]),
      max = Number(m[2] ?? m[1]);
    const text = row.filter((_, i) => i !== column).join(" — ");
    if (!text || min < 1 || max < min || max > faces) return;
    results.push({ text, weight: max - min + 1, range: { min, max } });
  }
  let next = 1;
  for (const { range } of [...results].sort(
    (a, b) => a.range.min - b.range.min,
  )) {
    if (range.min !== next) return;
    next = range.max + 1;
  }
  if (next === faces + 1) return { formula: `1d${faces}`, results };
}
// Each independent prompt owns a die. Flow sometimes puts a wrapped
// fragment after the second label, still inside the first column.
function splitPair(header: string[], data: string[][]) {
  if (header.length !== 2) return;
  const prompts = header.map((h) => h.match(/\(ROLL 1?D([1-9]\d{0,3})\)$/i));
  if (!prompts[0] || !prompts[1]) return;
  const left: string[][] = [],
    right: string[][] = [];
  for (const row of data) {
    const m = /^(\d+) (.+?) (\d+)( .*|$)/.exec(row[0]!);
    if (!m || row.length !== 2) return;
    left.push([m[1]!, m[2]! + m[4]!]);
    right.push([m[3]!, row[1]!]);
  }
  return [left, right].map((rows, i) => ({
    header: [header[i]!],
    data: rows,
    roll: rolls(rows, Number(prompts[i]![1]), 0),
  }));
}
export function extractReferenceTables(
  flow: Flow,
  o: AssembleOpts,
): ContentEntry[] {
  const entries: ContentEntry[] = [];
  for (const { page, blocks } of flow.flow) {
    const bands = lines(blocks);
    let ordinal = 0;
    for (const [i, line] of bands.entries()) {
      const numbered = line.find(
        (b) => b.size === 9 && /^TABLE \d+:/.test(b.text),
      );
      const instruction =
        numbered &&
        [...blocks]
          .reverse()
          .find(
            (b) => b.col === numbered.col && b.y > numbered.y && b.size === 8.5,
          )
          ?.text.match(/\broll\s+(?:a\s+)?(1?d\d+)\b/i);
      const heads = instruction
        ? [{ ...numbered!, text: instruction[1]!.toUpperCase() }]
        : line.filter((b) => b.size >= 7 && b.size < 8);
      if (
        !heads.some(
          (b) => /[A-Z]/.test(b.text) && b.text === b.text.toUpperCase(),
        )
      )
        continue;
      const header = heads.map((b) => b.text);
      const die = /\b((?:ROLL )?1?D([1-9]\d{0,3})\*?)(?:\s+|$)/i.exec(
        header[0]!,
      );
      const column = die?.index ? 1 : 0;
      if (die)
        header.splice(
          0,
          1,
          ...[
            header[0]!.slice(0, die.index).trim(),
            die[1]!,
            header[0]!.slice(die.index + die[0].length),
          ].filter(Boolean),
        );
      const notes: Block[] = [];
      const data: string[][] = [];
      let y = heads[0]!.y;
      const narrow =
        heads.length === 1 && (heads[0]!.x < 160 || heads[0]!.x > 310);
      for (const full of bands.slice(i + 1)) {
        const band = narrow
          ? full.filter((b) => b.x < 300 === heads[0]!.x < 300)
          : full;
        if (!band.length) continue;
        const first = band[0]!;
        if (/^\s*(?:\*|†|notes?:)/i.test(first.text) && y - first.y < 45) {
          notes.push({
            type: "paragraph",
            text: band.map((b) => b.text).join(" "),
          });
          y = first.y;
          continue;
        }
        if (notes.length) break;
        const cells = band.filter((b) => b.size === 8);
        if (!cells.length || y - cells[0]!.y > (data.length ? 170 : 40)) break;
        const row = cells.map((c) => c.text);
        if (column) {
          const prefix = /^(\d+)\s+(.+)$/.exec(row[0]!);
          if (prefix) row.splice(0, 1, prefix[1]!, prefix[2]!);
        }
        const m = die && interval.exec(row[column] ?? "");
        const last = data.at(-1);
        if (m)
          row.splice(
            column,
            1,
            ...[m[0].trim(), row[column]!.slice(m[0].length)].filter(Boolean),
          );
        if (die && !m && last) last[last.length - 1] += " " + row.join(" ");
        else data.push(row);
        y = cells[0]!.y;
      }
      if (data.length < 2) continue;
      const pages = [{ start: page }];
      // A headerless continuation runs down the right column before the page turn.
      if (!die && narrow && heads[0]!.x < 160 && y < 190) {
        const right = blocks.filter(
          (b) => b.x > 310 && b.y < heads[0]!.y && b.y >= y - 2,
        );
        if (right.length === data.length && right.every((b) => b.size === 8)) {
          data.push(...right.map((b) => [b.text]));
          const next = flow.flow
            .find((p) => p.page === page + 1)
            ?.blocks.filter((b) => b.col === 0);
          if (
            next &&
            next.length >= 2 &&
            next[0]!.y > 600 &&
            next.every((b) => b.size === 8)
          ) {
            data.push(...next.map((b) => [b.text]));
            pages.push({ start: page + 1 });
          }
        }
      }
      const title =
        numbered?.text ??
        bands[i - 1]?.find((b) => b.size === 9 && b.text.length < 100)?.text;
      const tables = splitPair(header, data) ?? [
        { header, data, roll: die && rolls(data, Number(die[2]), column) },
      ];
      for (const { header, data, roll } of tables) {
        const name = `${title ?? header.join(" ")} (p. ${page}, ${++ordinal})`;
        const body: Block[] = [
          {
            type: "table",
            header,
            rows: data.map((row) => row.map((text) => ({ text }))),
          },
          ...notes,
        ];

        const kind = roll ? "table" : "journal";
        const common = {
          name,
          id: stableId(o.fingerprint, kind, name),
          body,
          summary: [],
          links: [],
          tags: ["reference-table"],
          warnings: [],
          automation: { enabled: false, payload: [] },
          provenance: {
            book: {
              fingerprint: o.fingerprint,
              title: o.bookTitle,
              edition: o.edition,
            },
            pages,
            sectionPath: [name],
          },
        };
        entries.push(
          roll
            ? { ...common, kind: "table", ...roll }
            : { ...common, kind: "journal" },
        );
      }
    }
  }
  return entries;
}
