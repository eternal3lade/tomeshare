// P12 rewards structural pass: deterministic detection of roll-table
// structures ("TABLE …" leads, header lines, dice/ranked row formats).
// Synthetic fixtures only — no book prose.
import { describe, expect, it } from "vitest";
import { detectRewardTables } from "./rewards.js";
import type { FlowPage } from "../flow.js";

function page(
  n: number,
  blocks: {
    kind: "body" | "small" | "heading" | "subhead";
    text: string;
    size: number;
    col?: number;
  }[],
): FlowPage {
  return {
    page: n,
    half: 0,
    width: 306,
    height: 790,
    bodySize: 8.5,
    blocks: blocks.map((b, i) => ({
      kind: b.kind,
      text: b.text,
      size: b.size,
      x: b.col ? 200 : 40,
      y: 700 - i * 30,
      col: b.col ?? 0,
    })),
  } as FlowPage;
}

describe("detectRewardTables (synthetic)", () => {
  it("detects a colon-lead table with header line and dice rows", () => {
    const flow = [
      page(10, [
        { kind: "body", text: "FAKE TREASURE TABLE:", size: 9 },
        { kind: "small", text: "D20 INVENTED COLUMN", size: 7 },
        { kind: "body", text: "1-10 nothing invented", size: 8 },
        { kind: "body", text: "11-18 a made-up thing", size: 8 },
        { kind: "body", text: "19-20 two invented things", size: 8 },
        { kind: "body", text: "20 a second made-up thing", size: 8 },
      ]),
    ];
    const tables = detectRewardTables(flow);
    expect(tables).toHaveLength(1);
    expect(tables[0]!.title).toBe("FAKE TREASURE TABLE");
    expect(tables[0]!.page).toBe(10);
    expect(tables[0]!.pages).toEqual([10]);
    expect(tables[0]!.headers).toEqual(["D20 INVENTED COLUMN"]);
    expect(tables[0]!.rows).toBe(4);
    expect(tables[0]!.format).toBe("numeric_range");
  });

  it("detects numbered 'TABLE 1: …' leads and strips trailing prose from the title", () => {
    const flow = [
      page(11, [
        { kind: "body", text: "TABLE 1: FORM", size: 9 },
        { kind: "small", text: "1 a made-up value", size: 8 },
        { kind: "small", text: "2 another made-up value", size: 8 },
        {
          kind: "body",
          text: "BLESSING TABLE Roll a d20 for the invented column below.",
          size: 9,
        },
        { kind: "small", text: "1-2 first invented blessing", size: 8 },
        { kind: "small", text: "3-4 second invented blessing", size: 8 },
      ]),
    ];
    const tables = detectRewardTables(flow);
    expect(tables).toHaveLength(2);
    expect(tables[0]!.title).toBe("TABLE 1: FORM");
    expect(tables[0]!.format).toBe("numeric");
    expect(tables[0]!.headers).toEqual([]);
    expect(tables[1]!.title).toBe("BLESSING TABLE");
    expect(tables[1]!.rows).toBe(2);
  });

  it("classifies rank-word rows and ends a table at the next lead or heading", () => {
    const flow = [
      page(12, [
        { kind: "body", text: "FAKE HOARD TABLE:", size: 9 },
        { kind: "small", text: "RATING INVENTED EXAMPLES", size: 7 },
        { kind: "body", text: "lowest a made-up example", size: 8 },
        { kind: "body", text: "middle another made-up example", size: 8 },
        { kind: "body", text: "HIGHEST A THIRD MADE-UP EXAMPLE", size: 8 },
        // Next table lead ends this one:
        { kind: "body", text: "ANOTHER TABLE:", size: 9 },
        { kind: "small", text: "1 only row", size: 8 },
        // Section heading ends the next one:
        { kind: "subhead", text: "invented section", size: 12 },
        { kind: "body", text: "prose after the heading is not a row", size: 8 },
      ]),
    ];
    const tables = detectRewardTables(flow);
    expect(tables).toHaveLength(2);
    expect(tables[0]!.format).toBe("ranked");
    expect(tables[0]!.rows).toBe(3);
    expect(tables[1]!.rows).toBe(1);
  });

  it("does not treat non-TABLE all-caps leads as tables", () => {
    const flow = [
      page(13, [
        { kind: "body", text: "BANE WEAPONS", size: 9 },
        { kind: "body", text: "Invented prose paragraph.", size: 8.5 },
      ]),
    ];
    expect(detectRewardTables(flow)).toEqual([]);
  });

  it("tracks tables spanning multiple pages", () => {
    const flow = [
      page(14, [
        { kind: "body", text: "LONG TABLE:", size: 9 },
        { kind: "small", text: "1 first half row", size: 8 },
      ]),
      page(15, [{ kind: "small", text: "2 second half row", size: 8 }]),
    ];
    const tables = detectRewardTables(flow);
    expect(tables).toHaveLength(1);
    expect(tables[0]!.pages).toEqual([14, 15]);
    expect(tables[0]!.rows).toBe(2);
  });
});
