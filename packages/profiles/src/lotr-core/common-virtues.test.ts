import { describe, expect, it } from "vitest";
import { bundleId, stableId } from "@tomeshare/core";
import { validateBundle } from "@tomeshare/schema";
import type { FlowPage } from "../flow.js";
import {
  extractCommonVirtues,
  LOTR_VIRTUE_INLINE_REGIONS,
} from "./common-virtues.js";
import { assembleVirtues } from "./assemble.js";
import { repairSpacing, splitBulletItems, toDisplayName } from "../text.js";

const FP = "d".repeat(64);

/**
 * Synthetic book-shaped flow. All prose here is invented for this test file.
 * Layout mirrors the observed structure: subhead, intro line, entry leads as
 * oversized lines with glued ALL-CAPS names, body lines as separate blocks,
 * section ends at the next subhead.
 */
const flow: FlowPage[] = [
  {
    page: 42,
    half: 0,
    width: 306,
    height: 790,
    bodySize: 8.5,
    blocks: [
      {
        kind: "subhead",
        col: 0,
        x: 74,
        y: 400,
        size: 12,
        text: "common virtues",
      },
      {
        kind: "body",
        col: 0,
        x: 74,
        y: 383,
        size: 8.5,
        text: "There are six example virtues in this synthetic book.",
      },
      // Entry 1: glued ALL-CAPS name, effects in separate lines, sentence glue.
      {
        kind: "body",
        col: 0,
        x: 74,
        y: 361,
        size: 9,
        text: "IRON WILLYou have steeled your resolve against",
      },
      {
        kind: "body",
        col: 0,
        x: 74,
        y: 335,
        size: 8.5,
        text: "fictional hardship.♦ Increase your Fortitude score by 1,",
      },
      {
        kind: "body",
        col: 0,
        x: 74,
        y: 311,
        size: 8.5,
        text: "to a maximum of 20.♦ You ignore made-up penalties.",
      },
      // Entry 2: hyphenated glued name; intro continues onto the next page.
      {
        kind: "body",
        col: 0,
        x: 74,
        y: 265,
        size: 9,
        text: "SHARP-EYEDYour sight is keener",
      },
      {
        kind: "body",
        col: 0,
        x: 74,
        y: 239,
        size: 8.5,
        text: "than most readers",
      },
    ],
  },
  {
    page: 43,
    half: 0,
    width: 306,
    height: 790,
    bodySize: 8.5,
    blocks: [
      // continuation of entry 2 on the next page (no lead line)
      {
        kind: "body",
        col: 0,
        x: 74,
        y: 700,
        size: 8.5,
        text: "think.♦ Increase your Vigilance score by 1.",
      },
      {
        kind: "subhead",
        col: 0,
        x: 74,
        y: 600,
        size: 12,
        text: "example cultural virtues",
      },
      // must NOT be picked up (after section end)
      {
        kind: "body",
        col: 0,
        x: 74,
        y: 560,
        size: 9,
        text: "LATEBUT This belongs to a later section.",
      },
    ],
  },
];

describe("extractCommonVirtues (synthetic fixture)", () => {
  it("keeps a standalone multi-word lead separate from the previous effect", () => {
    const page = flow[0]!;
    const blocks = [
      ...page.blocks.slice(0, 5),
      { ...page.blocks[2]!, text: "QUIET STEP" },
      { ...page.blocks[3]!, text: "You tread softly.♦ Move silently." },
    ];
    const { virtues } = extractCommonVirtues([{ ...page, blocks }], FP);
    expect(virtues[1]).toMatchObject({
      name: "Quiet Step",
      description: "You tread softly.",
      effects: ["Move silently."],
    });
  });

  const result = extractCommonVirtues(flow, FP, {
    endSections: ["example cultural virtues"],
  });

  it("finds exactly the two in-section entries", () => {
    expect(result.stats.sections).toBe(1);
    expect(result.virtues.map((v) => v.name)).toEqual([
      "Iron Will",
      "Sharp-Eyed",
    ]);
  });

  it("repairs glued text and splits diamond bullets", () => {
    const iron = result.virtues[0]!;
    expect(iron.description).toBe(
      "You have steeled your resolve against fictional hardship.",
    );
    expect(iron.effects).toEqual([
      "Increase your Fortitude score by 1, to a maximum of 20.",
      "You ignore made-up penalties.",
    ]);
  });

  it("tracks page provenance and re-glues across a page break", () => {
    const sharp = result.virtues[1]!;
    expect(sharp.pages).toEqual([42, 43]);
    expect(sharp.description).toBe(
      "Your sight is keener than most readers think.",
    );
    expect(sharp.effects).toEqual(["Increase your Vigilance score by 1."]);
  });

  it("stops at the next section heading", () => {
    expect(result.virtues.some((v) => v.name.startsWith("Late"))).toBe(false);
  });

  it("produces schema-valid feature entries in a valid bundle", () => {
    const entries = result.virtues.map((v) => ({
      id: stableId(FP, "feature", v.name),
      kind: "feature" as const,
      name: v.name,
      body: [
        ...(v.description
          ? [{ type: "paragraph" as const, text: v.description }]
          : []),
        ...(v.effects.length
          ? [
              {
                type: "list" as const,
                ordered: false,
                items: v.effects.map((text) => ({ text })),
              },
            ]
          : []),
      ],
      tags: ["virtue", "common"],
      provenance: {
        book: { fingerprint: FP },
        pages: v.pages.map((p) => ({ start: p })),
        sectionPath: ["Example virtues", "common virtues"],
      },
      warnings: v.warnings,
    }));
    const bundle = {
      schemaVersion: 1,
      bundleId: bundleId(
        FP,
        entries.map((e) => e.id),
      ),
      generatedAt: new Date().toISOString(),
      book: { fingerprint: FP },
      entries,
    };
    const check = validateBundle(bundle);
    if (!check.ok) console.error(check.errors);
    expect(check.ok).toBe(true);
  });
});

describe("extractCommonVirtues multiple virtue sections (synthetic)", () => {
  // Second fixture: a cultural virtues section whose only end boundary is a
  // chapter-level heading (layout observed for the last culture in a chapter).
  const multiFlow: FlowPage[] = [
    {
      page: 50,
      half: 0,
      width: 306,
      height: 790,
      bodySize: 8.5,
      blocks: [
        {
          kind: "subhead",
          col: 0,
          x: 74,
          y: 400,
          size: 12,
          text: "common virtues",
        },
        {
          kind: "body",
          col: 0,
          x: 74,
          y: 361,
          size: 9,
          text: "ALPHA ONEIntro prose for the first synthetic virtue.",
        },
        {
          kind: "body",
          col: 0,
          x: 74,
          y: 330,
          size: 8.5,
          text: "♦ Increase your made-up score by 1.",
        },
        {
          kind: "subhead",
          col: 0,
          x: 74,
          y: 260,
          size: 12,
          text: "virtues of the dwarves",
        },
        {
          kind: "body",
          col: 0,
          x: 74,
          y: 240,
          size: 8.5,
          text: "Intro prose for the cultural section, invented here.",
        },
        {
          kind: "body",
          col: 0,
          x: 74,
          y: 210,
          size: 9,
          text: "BETA TWO Cultural virtue prose, fully invented.",
        },
        {
          kind: "body",
          col: 0,
          x: 74,
          y: 180,
          size: 8.5,
          text: "♦ Ignore a fictional penalty.",
        },
        // Decorative chapter-title repeat, mid-page (not the first block):
        // must NOT terminate; the entry after it still belongs to the section.
        {
          kind: "heading",
          col: 1,
          x: 200,
          y: 659,
          size: 24,
          text: "virtues",
        },
        {
          kind: "body",
          col: 1,
          x: 200,
          y: 500,
          size: 9,
          text: "DELTA FOUR Still in the culture section, invented.",
        },
      ],
    },
    {
      page: 51,
      half: 0,
      width: 306,
      height: 790,
      bodySize: 8.5,
      blocks: [
        // A chapter-level heading at a page start ends every section, even the
        // last one in a chapter — and real chapter openers put an all-caps
        // display splash line (large size, no prose) before the title.
        {
          kind: "body",
          col: 0,
          x: 74,
          y: 700,
          size: 14,
          text: "c h a p t e r nine",
        },
        {
          kind: "heading",
          col: 0,
          x: 74,
          y: 650,
          size: 25,
          text: "the next chapter begins",
        },
        {
          kind: "body",
          col: 0,
          x: 74,
          y: 600,
          size: 9,
          text: "GAMMA THREE This belongs to a later chapter.",
        },
      ],
    },
  ];
  const multi = extractCommonVirtues(multiFlow, FP, {
    sections: ["common virtues", "virtues of the dwarves"],
  });

  it("extracts entries from every requested section", () => {
    expect(multi.stats.sections).toBe(2);
    expect(multi.virtues.map((v) => v.name)).toEqual([
      "Alpha One",
      "Beta Two",
      "Delta Four",
    ]);
  });

  it("records the source section on each entry", () => {
    expect(multi.virtues.map((v) => v.section)).toEqual([
      "common virtues",
      "virtues of the dwarves",
      "virtues of the dwarves",
    ]);
  });

  it("a chapter-level heading at a page start ends the last section", () => {
    expect(multi.virtues.some((v) => v.name.startsWith("Gamma"))).toBe(false);
  });

  it("defaults stay single-section (common virtues only)", () => {
    const dflt = extractCommonVirtues(multiFlow, FP);
    expect(dflt.virtues.map((v) => v.name)).toEqual(["Alpha One"]);
  });
});

describe("text repair helpers", () => {
  it("repairSpacing fixes sentence, bullet, and case-boundary glue", () => {
    // NOTE: lowercase↔lowercase glue ("adventurer'sarsenal") is NOT repairable
    // without a word list; the pipeline records it as a diagnostic instead.
    expect(
      repairSpacing("future.♦ You gain heroes.And more adventurer'sArsenal"),
    ).toBe("future. ♦ You gain heroes. And more adventurer's Arsenal");
  });

  it("splitBulletItems separates intro and items", () => {
    const r = splitBulletItems("Intro text.♦ First thing.♦ Second thing");
    expect(r.intro).toBe("Intro text.");
    expect(r.items).toEqual(["First thing.", "Second thing"]);
  });

  it("toDisplayName title-cases ALL CAPS only", () => {
    expect(toDisplayName("DOUR-HANDED")).toBe("Dour-Handed");
    expect(toDisplayName("Beast-Lore")).toBe("Beast-Lore");
  });

  it("ALL-CAPS leads with accented capitals keep the full name (Baruk Khazâd)", () => {
    const flow: FlowPage[] = [
      {
        page: 60,
        half: 0,
        width: 306,
        height: 790,
        bodySize: 8.5,
        blocks: [
          {
            kind: "subhead",
            col: 0,
            x: 74,
            y: 400,
            size: 12,
            text: "common virtues",
          },
          {
            kind: "body",
            col: 0,
            x: 74,
            y: 360,
            size: 9,
            text: "BARUK KHAZÂD! Invented prose for the synthetic lead.",
          },
        ],
      },
    ];
    const res = extractCommonVirtues(flow, FP);
    expect(res.virtues.map((v) => v.name)).toEqual(["Baruk Khazâd"]);
  });

  it("display-size body lines (chapter splash) never join an open entry", () => {
    const flow: FlowPage[] = [
      {
        page: 61,
        half: 0,
        width: 306,
        height: 790,
        bodySize: 8.5,
        blocks: [
          {
            kind: "subhead",
            col: 0,
            x: 74,
            y: 400,
            size: 12,
            text: "common virtues",
          },
          {
            kind: "body",
            col: 0,
            x: 74,
            y: 360,
            size: 9,
            text: "ALPHA ONE Invented prose. ♦ Gain one thing.",
          },
          // Chapter splash (display size) at the top of the next page: the
          // open entry must end here, and the splash must not be appended.
          {
            kind: "body",
            col: 0,
            x: 74,
            y: 700,
            size: 14,
            text: "c h a p t e r five",
          },
        ],
      },
    ];
    const res = extractCommonVirtues(flow, FP);
    expect(res.virtues).toHaveLength(1);
    expect(JSON.stringify(res.virtues[0])).not.toMatch(/c h a p t e r/);
    expect(res.virtues[0]!.pages).toEqual([61]);
  });
});

/* ---------------------------------------------------------------------------
 * P20 run-in headings: virtues printed as small-caps titles INSIDE their
 * paragraph. In the flow these appear as isolated ALL-CAPS item runs
 * (capsRuns) buried in body blocks, not as entry-lead blocks. Fixtures below
 * are synthetic, structured after the real pages (81, 90).
 * ------------------------------------------------------------------------- */
describe("run-in virtue headings (P20)", () => {
  it("extracts run-in ALL-CAPS headings inside a paragraph as virtues", () => {
    const pages: FlowPage[] = [
      {
        page: 90,
        half: 0,
        width: 306,
        height: 790,
        bodySize: 8.5,
        blocks: [
          {
            kind: "subhead",
            col: 0,
            x: 317,
            y: 686,
            size: 12,
            text: "virtues of the men of bree",
          },
          {
            kind: "body",
            col: 0,
            x: 74,
            y: 683,
            size: 8.5,
            text: "“We ought to stick together, and we will.” The hill-folk are a stout people, fond of a warm hearth and the company of TOUGH AS OLD TREE-ROOTS friends – you know there is something worth fighting for. They are content with simple things, and are allowed to BREE-PONY enjoy some peace and quiet.",
            capsRuns: [
              { text: "TOUGH AS OLD TREE-ROOTS", size: 9, x: 73.7, y: 649.4 },
              { text: "BREE-PONY", size: 9, x: 317.5, y: 625.4 },
            ],
          },
          {
            kind: "body",
            col: 0,
            x: 74,
            y: 503,
            size: 8.5,
            text: "They also value a good pony. ♦ Your pony counts as your companion.",
          },
        ],
      },
    ];
    const res = extractCommonVirtues(pages, FP, {
      sections: ["virtues of the men of bree"],
    });
    expect(res.virtues.map((v) => v.name)).toEqual([
      "Tough As Old Tree-Roots",
      "Bree-Pony",
    ]);
    expect(res.stats.entryStarts).toBe(2);
    const [tree, pony] = res.virtues;
    expect(tree!.section).toBe("virtues of the men of bree");
    // The text between the two headings belongs to the first entry only.
    expect(tree!.description).toContain("friends – you know");
    expect(tree!.description).not.toContain("BREE-PONY");
    expect(pony!.description).toContain("enjoy some peace");
    expect(pony!.description).toContain("good pony");
    expect(pony!.effects).toEqual(["Your pony counts as your companion."]);
    expect(pony!.pages).toEqual([90]);
  });

  it("control: mid-sentence ALL-CAPS words never become entries", () => {
    const mk = (blocks: FlowPage["blocks"]) =>
      extractCommonVirtues(
        [
          {
            page: 90,
            half: 0,
            width: 306,
            height: 790,
            bodySize: 8.5,
            blocks: [
              {
                kind: "subhead",
                col: 0,
                x: 317,
                y: 686,
                size: 12,
                text: "virtues of the men of bree",
              },
              ...blocks,
            ],
          },
        ],
        FP,
        { sections: ["virtues of the men of bree"] },
      );
    // (a) ALL-CAPS words embedded in the paragraph text (emphasis): no runs.
    expect(
      mk([
        {
          kind: "body",
          col: 0,
          x: 74,
          y: 683,
          size: 8.5,
          text: "You must beware the ONE RING, for SAURON watches the road. Nothing mechanical here.",
        },
      ]).virtues,
    ).toHaveLength(0);
    // (b) isolated runs recorded below the entry-size gate (epigraph print):
    // size-gated, never headings.
    expect(
      mk([
        {
          kind: "body",
          col: 0,
          x: 74,
          y: 683,
          size: 8.5,
          text: "The hill-folk remember. IN THE DARK TIMES they say, nothing more.",
          capsRuns: [{ text: "IN THE DARK TIMES", size: 8.5, x: 214, y: 671 }],
        },
      ]).virtues,
    ).toHaveLength(0);
  });

  it("a wrapped run-in title opens one entry, not two", () => {
    const res = extractCommonVirtues(
      [
        {
          page: 90,
          half: 0,
          width: 306,
          height: 790,
          bodySize: 8.5,
          blocks: [
            {
              kind: "subhead",
              col: 0,
              x: 317,
              y: 686,
              size: 12,
              text: "virtues of the men of bree",
            },
            {
              kind: "body",
              col: 0,
              x: 74,
              y: 683,
              size: 8.5,
              text: "The hill-folk sing of them. TALL AS OLD PINES BOLD AS OLD STONE you are brave. ♦ Increase your Valor by 1.",
              capsRuns: [
                { text: "TALL AS OLD PINES", size: 9, x: 250, y: 671 },
                { text: "BOLD AS OLD STONE", size: 9, x: 250, y: 659 },
              ],
            },
          ],
        },
      ],
      FP,
      { sections: ["virtues of the men of bree"] },
    );
    expect(res.virtues.map((v) => v.name)).toEqual(["Tall As Old Pines"]);
    expect(res.virtues[0]!.description).toContain("you are brave");
    expect(res.virtues[0]!.effects).toEqual(["Increase your Valor by 1."]);
  });

  it("inline region beside the sections: box titles yes, term leads no", () => {
    const pages: FlowPage[] = [
      {
        page: 80,
        half: 0,
        width: 306,
        height: 790,
        bodySize: 8,
        blocks: [
          {
            kind: "body",
            col: 0,
            x: 96,
            y: 205,
            size: 9,
            text: "ITEMS OF SUPERIOR WORTH",
            capsRuns: [
              { text: "ITEMS OF SUPERIOR WORTH", size: 9, x: 96, y: 205 },
            ],
          },
        ],
      },
      {
        page: 81,
        half: 0,
        width: 306,
        height: 790,
        bodySize: 8,
        blocks: [
          // Single-line term lead printed like an entry lead — deliberately
          // NOT promoted in a region (this is the reward-list boundary).
          {
            kind: "body",
            col: 0,
            x: 96,
            y: 685,
            size: 9,
            text: "NAMED WEAPONS Warriors often name a fine blade after a deed.",
            capsRuns: [{ text: "NAMED WEAPONS", size: 9, x: 96, y: 685 }],
          },
          {
            kind: "body",
            col: 1,
            x: 340,
            y: 229,
            size: 9,
            text: "KEEN WEAPONS USING THE ONE RING DICE If you are using special dice, a keen weapon scores better hits. ♦ Increase your Weapon skill by 1.",
            capsRuns: [
              { text: "KEEN WEAPONS USING", size: 9, x: 340.4, y: 229.4 },
              { text: "THE ONE RING DICE", size: 9, x: 340.1, y: 217.4 },
            ],
          },
        ],
      },
      {
        page: 82,
        half: 0,
        width: 306,
        height: 790,
        bodySize: 8,
        blocks: [
          {
            kind: "subhead",
            col: 0,
            x: 96,
            y: 651,
            size: 10,
            text: "common virtues",
          },
          {
            kind: "body",
            col: 0,
            x: 74,
            y: 600,
            size: 9,
            text: "CONFIDENCE You trust in your own judgement. ♦ Increase your Perception by 1.",
          },
        ],
      },
    ];
    const withRegion = extractCommonVirtues(pages, FP, {
      sections: ["common virtues"],
      inlineRegions: LOTR_VIRTUE_INLINE_REGIONS,
    });
    expect(withRegion.virtues.map((v) => v.name)).toEqual([
      "Confidence",
      "Keen Weapons Using",
    ]);
    const keen = withRegion.virtues[1]!;
    expect(keen.section).toBe("items of superior worth");
    expect(keen.entryTags).toEqual([
      "section:items of superior worth",
      "inline",
    ]);
    expect(keen.pages).toEqual([81]);
    // Region entries never carry prose across blocks, and the region itself
    // ends at the first virtue section start (the CONFIDENCE lead is the
    // section path's job, provenance separate).
    expect(keen.description).toContain("If you are using special dice");
    // The region start header and the term lead never become entries:
    const names = withRegion.virtues.map((v) => v.name);
    expect(names).not.toContain("Named Weapons");
    expect(names).not.toContain("Items Of Superior Worth");

    // Default behavior is unchanged: without inlineRegions no region entries.
    const withoutRegion = extractCommonVirtues(pages, FP, {
      sections: ["common virtues"],
    });
    expect(withoutRegion.virtues.map((v) => v.name)).toEqual(["Confidence"]);
  });

  it("region entries carry the virtue tag without the cultural category", () => {
    const pages: FlowPage[] = [
      {
        page: 80,
        half: 0,
        width: 306,
        height: 790,
        bodySize: 8,
        blocks: [
          {
            kind: "body",
            col: 0,
            x: 96,
            y: 300,
            size: 9,
            text: "BOX OF INVENTED RULES",
            capsRuns: [
              { text: "BOX OF INVENTED RULES", size: 9, x: 96, y: 300 },
            ],
          },
          {
            kind: "body",
            col: 0,
            x: 340,
            y: 229,
            size: 9,
            text: "TALL AS OLD PINES USING THE TEST DICE If you roll, you win. ♦ Increase your Luck.",
            capsRuns: [
              { text: "TALL AS OLD PINES USING", size: 9, x: 340.4, y: 229.4 },
              { text: "THE TEST DICE", size: 9, x: 340.1, y: 217.4 },
            ],
          },
        ],
      },
      {
        // Regions are bounded by the first scanned section start.
        page: 85,
        half: 0,
        width: 306,
        height: 790,
        bodySize: 8,
        blocks: [
          {
            kind: "subhead",
            col: 0,
            x: 96,
            y: 651,
            size: 10,
            text: "common virtues",
          },
        ],
      },
    ];
    const res = extractCommonVirtues(pages, FP, {
      sections: ["common virtues"],
      inlineRegions: [
        { title: "box of invented rules", start: /^box of invented rules$/i },
      ],
    });
    const entries = assembleVirtues(res, {
      fingerprint: FP,
      bookTitle: "Synthetic Test Book",
      edition: "test",
    });
    const tall = entries.find((e) => e.name === "Tall As Old Pines Using")!;
    expect(tall).toBeDefined();
    expect(tall.tags).toContain("virtue");
    expect(tall.tags).toContain("section:box of invented rules");
    expect(tall.tags).toContain("inline");
    expect(tall.tags).not.toContain("cultural");
    expect(tall.tags).not.toContain("common");
    expect(tall.kind).toBe("feature");
  });
});
