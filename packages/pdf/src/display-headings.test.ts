// P25.0: letter-spaced display headings ("T h e V" + "ineyards of G l auria")
// must reach the flow as reconstructed text, while ordinary books stay
// byte-identical. Synthetic stub pages keep this test PDF-free.
import { describe, expect, it } from "vitest";
import { joinItems, readFlow, spacedLetters } from "../flow.mjs";

interface StubItem {
  str: string;
  transform: number[];
  width: number;
  height: number;
}
function item(
  str: string,
  x: number,
  y: number,
  w: number,
  size: number,
): StubItem {
  return { str, transform: [0, 0, 0, size, x, y], width: w, height: size };
}

function stubDoc(pages: StubItem[][]) {
  return {
    numPages: pages.length,
    async getPage(n: number) {
      return {
        view: [0, 0, 510, 758],
        cleanup() {},
        async getTextContent() {
          return { items: pages[n - 1] };
        },
      };
    },
  };
}

function bodyLines() {
  const filler =
    "the passage continued in ordinary text of the usual body size carried by every page";
  return [0, 1, 2, 3].map((k) => item(filler + k, 60, 620 - k * 14, 380, 9));
}

async function flowBlocks(pages: StubItem[][]) {
  const { flow } = await readFlow(stubDoc(pages));
  return flow.flatMap((p) => p.blocks);
}

describe("joinItems / spacedLetters", () => {
  it("reconstructs words from negative in-word tracking gaps", () => {
    const items = [
      { str: "T", x: 113.5, w: 17 },
      { str: "h", x: 130.2, w: 22.2 },
      { str: "e", x: 152, w: 16.6 },
      { str: "V", x: 176.8, w: 19.1 },
      { str: "ineyards of", x: 195.6, w: 177.1 },
      { str: "G", x: 380.9, w: 18.8 },
      { str: "l", x: 399.4, w: 17.7 },
      { str: "auria", x: 416.8, w: 83.8 },
    ];
    expect(joinItems(items)).toBe("The Vineyards of Glauria");
  });
  it("preserves spaces for positive gaps (ordinary text)", () => {
    const items = [
      { str: "the", x: 10, w: 30 },
      { str: "quick", x: 44, w: 44 },
      { str: "brown", x: 92, w: 44 },
    ];
    expect(joinItems(items)).toBe("the quick brown");
  });
  it("spacedLetters fires only on tracking signatures", () => {
    expect(
      spacedLetters([
        { str: "STI", x: 0, w: 60 },
        { str: "LL", x: 59.5, w: 50 },
        { str: "L", x: 114, w: 28 },
        { str: "INGER", x: 139, w: 120 },
      ]),
    ).toBe(true);
    expect(
      spacedLetters([
        { str: "L", x: 166.4, w: 28.3 },
        { str: "ANDMARKS", x: 194.2, w: 251.7 },
      ]),
    ).toBe(true);
    expect(
      spacedLetters([
        { str: "The", x: 10, w: 30 },
        { str: "Vineyards", x: 44, w: 60 },
      ]),
    ).toBe(false);
    expect(
      // a standalone "I" word with positive word gaps stays untouched
      spacedLetters([
        { str: "I", x: 10, w: 6 },
        { str: "walked", x: 20, w: 44 },
      ]),
    ).toBe(false);
  });
});

describe("readFlow display-heading post-stage", () => {
  const spacedPage = [
    ...bodyLines(),
    // "The Vineyards of Glauria" printed letter-spaced on one baseline
    item("T", 113.5, 300, 17, 24),
    item("h", 130.2, 300, 22.2, 21.6),
    item("e", 152, 300, 16.6, 24),
    item("V", 176.8, 300, 19.1, 16),
    item("ineyards of", 195.6, 300, 177.1, 24),
    item("G", 380.9, 300, 18.8, 16),
    item("l", 399.4, 300, 17.7, 19.7),
    item("auria", 416.8, 300, 83.8, 24),
    // a drop-cap title: decorated initial + rest of the word, negative gap
    item("O", 236.3, 250, 19.3, 16),
    item("verview", 255.3, 250, 128.6, 24),
    // a normal heading is untouched
    item("INTRODUCTION", 100, 200, 200, 25),
    // a decorative drop-cap glyph is not a heading
    item("l", 90, 450, 40, 42),
  ];

  it("reconstructs letter-spaced headings and keeps clean ones clean", async () => {
    const blocks = await flowBlocks([spacedPage]);
    const headings = blocks
      .filter((b) => b.kind === "heading")
      .map((b) => b.text);
    expect(headings).toContain("The Vineyards of Glauria");
    expect(headings).toContain("Overview");
    expect(headings).toContain("INTRODUCTION");
    expect(
      headings.some(
        (t) => t.includes("ineyards") && /(?:^|\s)[a-z](?:\s|$)/.test(t),
      ),
    ).toBe(false);
    expect(headings).not.toContain("l");
    // the drop-cap must not surface as a heading at all
    expect(
      blocks.filter((b) => b.text === "l" && b.kind === "heading"),
    ).toHaveLength(0);
  });

  it("leaves body paragraphs byte-identical to legacy assembly", async () => {
    const blocks = await flowBlocks([bodyLines()]);
    const joined = blocks.filter((b) => b.kind === "body").map((b) => b.text);
    for (const k of [0, 1, 2, 3]) {
      expect(joined.some((t) => t.includes(`carried by every page${k}`))).toBe(
        true,
      );
    }
  });
});

it("splits mixed-size rows across a missed gutter in either direction", async () => {
  const blocks = await flowBlocks([
    [
      ...bodyLines().map((i, k) => item(i.str, 60, 620 - k * 14, 380, 8)),
      item("ABC 12", 80, 300, 60, 8),
      item("DEF 14", 170, 300, 60, 8),
      item("Right Name", 280, 298, 80, 13),
      item("Left Name", 60, 200, 80, 13),
      item("other prose", 280, 200, 90, 8),
    ],
  ]);
  expect(blocks.filter((b) => b.kind === "heading").map((b) => b.text)).toEqual(
    ["Right Name", "Left Name"],
  );
  expect(blocks.map((b) => b.text)).toEqual(
    expect.arrayContaining(["ABC 12 DEF 14", "other prose"]),
  );
});

it("keeps independent display columns and two-letter headings", async () => {
  const columns = Array.from({ length: 20 }, (_, k) => [
    item(`left body line ${k}`, 50, 650 - k * 12, 120, 9),
    item(`right body line ${k}`, 330, 650 - k * 12, 120, 9),
  ]).flat();
  const blocks = await flowBlocks([
    [
      ...columns,
      item("N", 50, 300, 20, 24),
      item("orth", 69, 300, 65, 24),
      item("South", 330, 300, 80, 24),
      item("IV", 60, 200, 35, 32),
    ],
  ]);
  expect(blocks.filter((b) => b.kind === "heading").map((b) => b.text)).toEqual(
    ["North", "IV", "South"],
  );
});

it("joins tracked subheads below display size", async () => {
  const blocks = await flowBlocks([
    [
      ...bodyLines(),
      item("S", 60, 230, 9, 12),
      item("hore", 68.8, 230, 30, 12),
    ],
  ]);
  expect(blocks.some((b) => b.text === "Shore")).toBe(true);
});

describe("margin furniture (P26.3)", () => {
  // The printed body band starts at x=60; margin bullets (standalone
  // dashes) and marginal glyph words sit ~40pt left of it and were being
  // merged into the text ("their AC includes - their", "a language. earth").
  const band = Array.from({ length: 8 }, (_, k) =>
    item(
      `the shared a language paragraph continues normally on line ${k} here`,
      60,
      640 - k * 12,
      380,
      9,
    ),
  );
  it("drops isolated margin dashes and marginal words from block text", async () => {
    const blocks = await flowBlocks([
      [
        ...band,
        item(
          "no armour and wielding no shield, their AC includes",
          60,
          540,
          300,
          9,
        ),
        item("their Wisdom modifier.", 60, 528, 120, 9),
        item("-", 20, 534, 5, 9), // margin bullet beside the join
        item("earth", 20, 497, 22, 9), // marginal glyph word
        item("WALK WITHOUT SOUND OR FOOTFALL.", 60, 509, 220, 9),
        item("earth", 20, 485, 22, 9),
      ],
    ]);
    const text = blocks.map((b) => b.text).join("\n");
    expect(text).toContain("their AC includes their Wisdom modifier.");
    expect(text).toContain("WALK WITHOUT SOUND OR FOOTFALL.");
    expect(text).not.toMatch(/\w - \w/);
    expect(text).not.toMatch(/\bearth\b/);
  });
  it("keeps in-band bullets and words with normal neighbors", async () => {
    const blocks = await flowBlocks([
      [
        ...band,
        item("out-of-", 60, 540, 40, 9),
        item("pocket expenses", 104, 540, 90, 9),
        item("•", 60, 528, 5, 9), // in-band bullet: gap to text is normal
        item("a long rope", 68, 528, 60, 9), // lowercase word with a neighbor
        item("earth", 20, 515, 22, 9), // marginal, dropped like in book 1
      ],
    ]);
    const text = blocks.map((b) => b.text).join("\n");
    expect(text).toContain("out-of-pocket expenses");
    expect(text).toContain("a long rope");
    expect(text).not.toMatch(/earth/);
  });

  it("keeps lowercase words inside a secondary text region and drops left-of-everything margin words", async () => {
    const { stripMarginFurniture } = await import("../flow.mjs");
    // stat-table region starts x=180; sidebar starts x=520; a marginal
    // word sits at x=60 (left of both).
    const items = [
      ...Array.from({ length: 10 }, (_, i) => ({
        x: 180,
        y: 400 - i * 14,
        w: 300,
        size: 8,
        str: `Elf-lord feature row ${i} description text`,
      })),
      ...Array.from({ length: 10 }, (_, i) => ({
        x: 520,
        y: 400 - i * 14,
        w: 200,
        size: 9,
        str: `Sidebar paragraph body text ${i} continues here`,
      })),
      { x: 60, y: 396, w: 30, size: 9, str: "summarized" },
      { x: 250, y: 383, w: 22, size: 8, str: "mastery" },
    ];
    const kept: string[] = stripMarginFurniture(items).map(
      (i: { str: string }) => i.str,
    );
    expect(kept).toContain("mastery");
    expect(kept.some((t: string) => t.startsWith("Elf-lord feature row 0")));
    expect(
      kept.some((t: string) => t.startsWith("Sidebar paragraph body text 0")),
    );
    expect(kept).not.toContain("summarized");
  });
});
