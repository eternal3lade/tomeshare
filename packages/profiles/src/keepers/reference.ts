import type { ContentEntry } from "@tomeshare/schema";
import type { Flow, FlowBlock } from "../flow.js";
import type { AssembleOpts } from "../lotr-core/assemble.js";
import { extractReferenceJournals } from "../lotr-core/reference.js";
import { stableId } from "@tomeshare/core";
import type { Block } from "@tomeshare/schema";

function record(
  o: AssembleOpts,
  page: number,
  kind: ContentEntry["kind"],
  name: string,
  tags: string[],
  body: Block[],
) {
  return {
    id: stableId(o.fingerprint, kind, name),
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
      pages: [{ start: page }],
      sectionPath: [tags[0]!, name],
    },
  };
}
function clean(text: string) {
  return text
    .replace(/(\p{L}) +- +(?=\p{Ll})/gu, "$1")
    .replace(/- +/g, "-")
    .trim();
}
function paragraphs(lines: string[]): Block[] {
  return lines
    .map(clean)
    .filter(Boolean)
    .map((text) => ({ type: "paragraph", text }));
}

// Match sidebar titles, never mentions in the index, narrative or stat blocks.
const items: [string, string, string][] = [
  ["NARYA, THE RING OF FIRE", "Narya, the Ring of Fire", "ring"],
  ["VILYA, THE RING OF AIR", "Vilya, the Ring of Air", "ring"],
  ["NENYA, THE RING OF WATER", "Nenya, the Ring of Water", "ring"],
  ["THE MIRROR OF GALADRIEL", "Mirror of Galadriel", "wondrous-item"],
  ["THE BLADE METHACHARN", "Methacharn", "weapon"],
  ["THE TALE OF THE DRAGON-BELT", "Dragon-belt", "marvellous-artefact"],
  ["PHINIDAEG, THE HAIR-SPLITTER", "Phinidaeg, the Hair-splitter", "weapon"],
  ["THE HORN OF ECHOES", "Horn of Echoes", "wondrous-item"],
];
function sidebars(
  blocks: FlowBlock[],
  page: number,
  o: AssembleOpts,
): ContentEntry[] {
  const entries: ContentEntry[] = [];
  for (const [i, b] of blocks.entries()) {
    if (b.size !== 9) continue;
    const text = clean(b.text);
    const rest = blocks.slice(i + 1);
    const lines: string[] = [];
    for (const next of rest) {
      if (next.size !== 8 || next.col !== b.col) break;
      lines.push(next.text);
    }
    const patron = "CELEBORN AND GALADRIEL AS PATRONS";
    if (text.startsWith(patron)) {
      const tags = ["patron"];
      for (const line of lines) {
        const bonus = /^FELLOW\s*SHIP BONUS:\s*\+?(\d+)/.exec(line);
        if (bonus) tags.push(`fellowship-bonus:${bonus[1]}`);
        const calls = /^FAVOURED CALLINGS:\s*(.+)/.exec(line);
        if (calls)
          for (const call of calls[1]!.split(/,\s*/))
            tags.push(`favoured-calling:${call}`);
      }
      const body = paragraphs([
        text.slice(patron.length),
        ...lines.map((l) => l.replace(/^FELLOW SHIP/, "FELLOWSHIP")),
      ]);
      entries.push({
        ...record(o, page, "feature", "Celeborn and Galadriel", tags, body),
        kind: "feature",
      });
      continue;
    }
    const item = items.find(
      ([title]) => text === title || text.startsWith(title + " "),
    );
    if (!item) continue;
    const [title, name, category] = item;
    const intro = text.slice(title.length);
    // The two full-width boxes wrap around unrelated prose in column-major flow.
    if (title.startsWith("NENYA") || title.endsWith("DRAGON-BELT"))
      lines.push(
        ...rest
          .filter((x) => x.col !== b.col && x.size === 8)
          .map((x) => x.text),
      );
    if (title.endsWith("HORN OF ECHOES"))
      lines.push(
        ...rest
          .filter((x) => x.size === 8.5 && x.y <= b.y + 2)
          .map((x) => x.text),
      );
    const body = paragraphs([intro, ...lines]);
    if (body.length)
      entries.push({
        ...record(o, page, "equipment", name, ["magic-item", category], body),
        kind: "equipment",
        category,
        columns: {},
      });
  }
  return entries;
}
// The three realms and twelve landmarks are section heads. Keep detailed
// content in linked page journals, rather than duplicating entire chapters.
function locations(
  flow: Flow,
  o: AssembleOpts,
  pages: ContentEntry[],
): ContentEntry[] {
  const out: ContentEntry[] = [];
  let landmarks = false;
  let active: ContentEntry | undefined;
  for (const { blocks, page } of flow.flow) {
    for (const b of blocks) {
      if (b.kind !== "heading") continue;
      if (b.size === 25) {
        landmarks = b.text === "LANDMARKS";
        active = undefined;
      }
      if (b.size !== 24) continue;
      const name =
        b.text === "ivende ll" &&
        blocks.some((x) => x.text === "R" && x.y === b.y)
          ? "Rivendell"
          : b.text;
      if (!landmarks && !["Lindon", "Rivendell", "Lothlórien"].includes(name))
        continue;
      active = {
        ...record(
          o,
          page,
          "journal",
          name,
          ["location", "gm-only", landmarks ? "landmark" : "realm"],
          [],
        ),
        kind: "journal",
      };
      out.push(active);
    }
    if (!active) continue;
    const source = pages.find(
      (e) => e.tags.includes("page") && e.provenance.pages[0]?.start === page,
    );
    if (!source) continue;
    active.links.push({
      role: "reference",
      name: source.name,
      target: source.id,
    });
    source.links.push({
      role: "reference",
      name: active.name,
      target: active.id,
    });
    const span = active.provenance.pages[0]!;
    if (page > span.start) span.end = page;
  }
  return out;
}
function grid(header: string[], rows: string[][]): Block {
  return {
    type: "table",
    header,
    rows: rows.map((row) => row.map((text) => ({ text }))),
  };
}
function tables(
  blocks: FlowBlock[],
  page: number,
  o: AssembleOpts,
): ContentEntry[] {
  const entries: ContentEntry[] = [];
  const header = blocks.find(
    (b) => b.size === 7 && b.text.startsWith("d12 RESULT"),
  );
  if (header) {
    const title = [
      "Exploring the Markets",
      "Many Meetings in Rivendell",
      "Elf-minstrel Songs",
    ].find((name) =>
      blocks.some((b) => clean(b.text).startsWith(name.toUpperCase())),
    );
    const rows: string[][] = [];
    for (const b of blocks
      .filter((b) => b.size === 8 && b.y < header.y)
      .sort((a, b) => b.y - a.y)) {
      const m = /^(\d+) (.+)/.exec(clean(b.text));
      if (!m || Math.abs(b.x - header.x) > 10) continue;
      const right = blocks.find(
        (x) => x.x > b.x + 20 && Math.abs(x.y - b.y) < 2 && x.size === 8,
      );
      if (right) rows.push([m[1]!, m[2]!, clean(right.text)]);
      else {
        // The first wrapped song title lands inside the description.
        const song = /^(Song of \S+) (.+)/.exec(
          m[2]!.replace(
            /^Song of (.+) Lamentation /,
            "Song of Lamentation $1 ",
          ),
        );
        if (song) rows.push([m[1]!, song[1]!, song[2]!]);
      }
    }
    if (
      title &&
      rows.length === 12 &&
      rows.every((r, i) => Number(r[0]) === i + 1)
    ) {
      const results = rows.map((r, i) => ({
        range: { min: i + 1, max: i + 1 },
        weight: 1,
        text: r.slice(1).join(" — "),
      }));
      entries.push({
        ...record(
          o,
          page,
          "table",
          title,
          ["reference-table"],
          [grid(["d12", "Result", "Description"], rows)],
        ),
        kind: "table",
        formula: "1d12",
        results,
      });
    }
  }
  function add(name: string, header: string[], rows: string[][]) {
    entries.push({
      ...record(
        o,
        page,
        "journal",
        name,
        ["reference-table", "gm-only"],
        [grid(header, rows)],
      ),
      kind: "journal",
    });
  }
  if (blocks.some((b) => b.text === "STAGE PRECIPITATION")) {
    const rows: string[][] = [];
    for (const b of blocks) {
      const stage = /^([1-5]) (.+)/.exec(b.text);
      const right = blocks.find(
        (x) => x.x > b.x && x.y === b.y && x.size === 8,
      );
      const weather = right && /^(\S+) (.+)/.exec(right.text);
      if (stage && weather)
        rows.push([stage[1]!, stage[2]!, weather[1]!, weather[2]!]);
    }
    if (rows.length === 5)
      add(
        "Weather Conditions",
        ["Stage", "Precipitation", "Temperature", "Wind"],
        rows,
      );
  }
  const text = clean(blocks.map((b) => b.text).join(" "));
  if (blocks.some((b) => b.text === "LEVEL EXPERIENCE POINTS BONUS")) {
    const rows = Array.from(
      text.matchAll(/\b(1\d|20) (\d+,\d{3}) (\+\d)/g),
      (m) => m.slice(1),
    );
    if (rows.length === 10)
      add(
        "Elf-lord Advancement",
        ["Level", "Experience Points", "Proficiency Bonus"],
        rows,
      );
  }
  if (blocks.some((b) => b.text === "LEVEL BONUS FEATURES")) {
    // Odd-numbered rows are interleaved with prose from the facing column.
    const rows = Array.from(
      text.matchAll(
        /\b(\d+) (\+\d) ((?:Elven-wise, )?Elf-lord feature(?:, Virtue)?|Craft or Virtue|Virtue|Elven-mastery|Lord of the Eldar)/g,
      ),
      (m) => m.slice(1),
    );
    if (rows.length === 10)
      add(
        "Elf-lord Features",
        ["Level", "Proficiency Bonus", "Features"],
        rows,
      );
  }
  return entries;
}
export function references(flow: Flow, o: AssembleOpts): ContentEntry[] {
  const entries = flow.flow.flatMap(({ page, blocks }) => [
    ...sidebars(blocks, page, o),
    ...tables(blocks, page, o),
  ]);
  const pages = extractReferenceJournals(flow.flow, o, entries);
  return [...entries, ...locations(flow, o, pages), ...pages];
}
