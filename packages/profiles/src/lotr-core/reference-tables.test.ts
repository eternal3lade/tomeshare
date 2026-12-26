import { expect, it } from "vitest";
import type { FlowBlock } from "../flow.js";
import { extractReferenceTables } from "./reference-tables.js";
function b(y: number, size: number, text: string, x = 80): FlowBlock {
  return { y, size, text, x, col: x > 280 ? 1 : 0, kind: "small" };
}
function extract(blocks: FlowBlock[], page = 12) {
  return extractReferenceTables(
    {
      flow: [{ page, half: 0, width: 600, height: 800, bodySize: 8.5, blocks }],
    },
    { fingerprint: "f".repeat(64), bookTitle: "Example", edition: "one" },
  );
}
it("joins split grid columns by baseline without rolling numeric labels", () => {
  expect(
    extract([
      b(620, 9, "STATIONS:"),
      b(600, 7, "LEVEL"),
      b(582, 8, "1"),
      b(564, 8, "2"),
      b(540, 8.5, "Other material"),
      b(600, 7, "STOP", 320),
      b(582, 8, "Oak", 320),
      b(564, 8, "Ivy", 320),
    ]),
  ).toMatchObject([
    {
      kind: "journal",
      body: [
        {
          type: "table",
          header: ["LEVEL", "STOP"],
          rows: [
            [{ text: "1" }, { text: "Oak" }],
            [{ text: "2" }, { text: "Ivy" }],
          ],
        },
      ],
      provenance: { pages: [{ start: 12 }] },
    },
  ]);
});
it("keeps footnotes and wraps, weighting inclusive die intervals", () => {
  const blocks = [
    b(600, 7, "D6* COLOR"),
    b(582, 8, "1–5 Blue"),
    b(530, 8, "6 Gold"),
    b(515, 8, "foil", 110),
    b(495, 7, "* At dusk"),
    b(600, 7, "FINISH", 320),
    b(582, 8, "Flat", 320),
    b(530, 8, "Bright", 320),
  ];
  expect(extract(blocks)).toMatchObject([
    {
      kind: "table",
      formula: "1d6",
      body: [
        {
          header: ["D6*", "COLOR", "FINISH"],
          rows: [
            [{ text: "1–5" }, { text: "Blue" }, { text: "Flat" }],
            [{ text: "6" }, { text: "Gold" }, { text: "Bright foil" }],
          ],
        },
        { type: "paragraph", text: "* At dusk" },
      ],
      results: [
        { text: "Blue — Flat", range: { min: 1, max: 5 }, weight: 5 },
        { text: "Gold — Bright foil", range: { min: 6, max: 6 }, weight: 1 },
      ],
    },
  ]);
});
it("isolates narrow tables from prose at the same height", () => {
  expect(
    extract([
      b(600, 7, "D2 SIGNAL"),
      b(582, 8, "1 Red"),
      b(564, 8, "2 Green"),
      b(590, 9, "Unrelated", 330),
      b(582, 8, "Not a cell", 330),
    ]),
  ).toMatchObject([
    { formula: "1d2", results: [{ text: "Red" }, { text: "Green" }] },
  ]);
});
it("handles a roll instruction above numbered tables without a die header", () => {
  expect(
    extract([
      b(650, 8.5, "Roll 1d2 on each table."),
      b(620, 9, "TABLE 1: INK"),
      b(600, 8, "1 Rust"),
      b(582, 8, "2 Rose"),
      b(550, 9, "TABLE 2: PAPER"),
      b(530, 8, "1 Cotton"),
      b(512, 8, "2 Linen"),
    ]),
  ).toMatchObject([{ formula: "1d2" }, { formula: "1d2" }]);
});
it("reads a centered roll prompt and stitches separated label and text", () => {
  expect(
    extract([
      b(620, 9, "TABLE 04. LIGHT"),
      b(600, 7, "ROLL 1D2", 288),
      b(582, 8, "1"),
      b(540, 8, "2"),
      b(582, 8, "Dim", 119),
      b(540, 8, "Bright", 119),
    ]),
  ).toMatchObject([
    { formula: "1d2", results: [{ text: "Dim" }, { text: "Bright" }] },
  ]);
});
it("uses the embedded die column in descending stat grids, retaining offset cells", () => {
  expect(
    extract([
      b(604, 7, "COST D4 SCALE", 220),
      b(608, 7, "MASS", 410),
      b(580, 8, "50 2-4 Large", 240),
      b(574, 8, "40 kg", 340),
      b(550, 8, "25 1 Small", 240),
      b(544, 8, "12 kg", 340),
    ]),
  ).toMatchObject([
    {
      formula: "1d4",
      results: [
        { range: { min: 2, max: 4 }, weight: 3, text: "50 — Large — 40 kg" },
        { range: { min: 1, max: 1 }, weight: 1, text: "25 — Small — 12 kg" },
      ],
    },
  ]);
});
it("separates two independent rolls when flow glues the second label to the first result", () => {
  expect(
    extract([
      b(600, 7, "HUE (ROLL 1D2)"),
      b(600, 7, "SIZE (ROLL 1D2)", 330),
      b(580, 8, "1 Red 1"),
      b(580, 8, "Tiny", 330),
      b(560, 8, "2 Blue 2"),
      b(560, 8, "Huge", 330),
    ]),
  ).toMatchObject([
    { formula: "1d2", results: [{ text: "Red" }, { text: "Blue" }] },
    { formula: "1d2", results: [{ text: "Tiny" }, { text: "Huge" }] },
  ]);
});
it.each(["1-3", "1", "3-1", "0-1"])(
  "leaves unsafe domain %s as a readable grid",
  (label) => {
    expect(
      extract([
        b(600, 7, "D4 SHADE"),
        b(580, 8, label + " Warm"),
        b(560, 8, "3-4 Cool"),
      ]),
    ).toMatchObject([{ kind: "journal", body: [{ type: "table" }] }]);
  },
);
it("continues a borderless grid down the second column and onto the next page", () => {
  const page = { half: 0, width: 600, height: 800, bodySize: 8.5 };
  const entries = extractReferenceTables(
    {
      flow: [
        {
          ...page,
          page: 1,
          blocks: [
            b(205, 7, "ITEM COST"),
            b(187, 8, "A 1"),
            b(169, 8, "B 2"),
            b(187, 8, "C 3", 320),
            b(169, 8, "D 4", 320),
          ],
        },
        { ...page, page: 2, blocks: [b(652, 8, "E 5"), b(634, 8, "F 6")] },
      ],
    },
    { fingerprint: "f".repeat(64), bookTitle: "Example", edition: "one" },
  );
  expect(entries[0]?.body[0]).toMatchObject({
    rows: ["A 1", "B 2", "C 3", "D 4", "E 5", "F 6"].map((text) => [{ text }]),
  });
});
