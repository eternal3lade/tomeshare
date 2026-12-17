import { describe, expect, it } from "vitest";
import { bundleId, stableId } from "@tomeshare/core";
import { validateBundle } from "@tomeshare/schema";
import type { FlowPage } from "../flow.js";
import { extractCommonVirtues } from "./common-virtues.js";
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
});
