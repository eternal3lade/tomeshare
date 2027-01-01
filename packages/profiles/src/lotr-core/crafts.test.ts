import { describe, expect, it } from "vitest";
import { ContentEntrySchema } from "@tomeshare/schema";
import { stableId } from "@tomeshare/core";
import type { FlowBlock, FlowPage } from "../flow.js";
import { extractCrafts, assembleCrafts } from "./crafts.js";

const FP = "a".repeat(64);

const blk = (
  text: string,
  opts: {
    kind?: FlowBlock["kind"];
    size?: number;
    col?: number;
    y?: number;
  } = {},
): FlowBlock => ({
  kind: opts.kind ?? "body",
  text,
  size: opts.size ?? 8.5,
  col: opts.col ?? 0,
  x: 0,
  y: opts.y ?? 0,
});

const page = (n: number, blocks: FlowBlock[]): FlowPage => ({
  page: n,
  half: 0,
  width: 572,
  height: 808,
  bodySize: 8.5,
  blocks,
});

/** Synthetic mirror of the observed crafts-chapter structure: one 24pt
 * chapter heading; each craft is an ALL-CAPS lead-in (9pt) inside a body
 * block; continuations (8.5pt) may start lowercase or with a parenthesis
 * and flow into the right column; epigraphs (curly quotes, 8.5–10pt)
 * interleave between crafts; the chapter ends at the next 24pt heading. */
const flow: FlowPage[] = [
  page(29, [
    blk(
      "The prior chapter ends here with its own synthetic trailing prose that must never be attributed to any craft.",
      { size: 8.5 },
    ),
  ]),
  page(
    30,
    [
      // col 1: chapter heading + epigraph + chapter rules text
      blk("crafts", { kind: "heading", size: 24, col: 1, y: 659 }),
      blk("… for it was enriched by many people and much lore and craft…", {
        size: 10,
        col: 1,
        y: 635,
      }),
      blk(
        "♦ If it’s a synthetic item, it is upgraded with a reward. When you recover, the chapter rules apply once per item.",
        { size: 8.5, col: 1, y: 587 },
      ),
      blk(
        "Each of the above options can only be chosen once for each item, and you cannot regain a craft slot you have used.",
        { size: 8.5, col: 1, y: 371 },
      ),
      // col 0 crafts
      blk(
        "BEAST-SPEAK You gain the ability to comprehend and verbally communicate with beasts. The knowledge is synthetic.",
        { size: 9, y: 589 },
      ),
      blk("“and the beasts kept their watch.”", { size: 8.5, y: 299 }),
      blk(
        "HAND-HEWN This craft is not meant to cover the whole range of abilities of synthetic smiths, only their testable core.",
        { size: 9, y: 265 },
      ),
    ],
    // array order: col0 first, then col1 (as the real extractor emits)
  ),
  page(31, [
    // col 0: next craft
    blk(
      "RHYME-WOVE You have been trained in the art of synthetic singing, according to the tradition of the wandering folk.",
      { size: 9, y: 313 },
    ),
    // col 1 continuations of RHYME-WOVE (top of column, before next lead)
    blk(
      "if the target can no longer hear you, it is harmed, or if it witnesses any of its friends being harmed.",
      { size: 8.5, col: 1, y: 683 },
    ),
    blk(
      "When you reach 5th level, you can use a bonus action on each of your turns to extend the duration of the synthetic song.",
      { size: 8.5, col: 1, y: 575 },
    ),
    blk("“a captain can be wise and learned in the scrolls of song.”", {
      size: 8.5,
      col: 1,
      y: 527,
    }),
    blk(
      "TONGUE-READ You are a student of the synthetic tongues and have advantage on related checks, as the sagas say “a tongue is a map of the people who speak it”.",
      { size: 9, col: 1, y: 493 },
    ),
  ]),
  page(32, [
    blk(
      "(Widening) check (your choice). The DC is determined by the synthetic terrain type the Company is currently crossing.",
      { col: 1, y: 683 },
    ),
    blk(
      "ENDLESS-STAND You are familiar with the difficulties encountered when crossing synthetic wild lands.",
      { size: 9, y: 421 },
    ),
  ]),
  page(33, [
    // chapter end (a fresh page, mirroring the real chapter boundary)
    blk("more than one craft", { kind: "heading", size: 24, col: 1, y: 671 }),
  ]),
];

// keep the array in the real extraction's order: col0 blocks first, then col1
for (const p of flow) p.blocks.sort((a, b) => a.col - b.col || b.y - a.y);

const CFG = {
  chapter: "crafts",
  crafts: [
    "beast-speak",
    "hand-hewn",
    "rhyme-wove",
    "tongue-read",
    "endless-stand",
  ],
};
const res = extractCrafts(flow, FP, CFG);

describe("extractCrafts", () => {
  it("finds every known craft by its ALL-CAPS lead, in reading order", () => {
    expect(res.stats.crafts).toBe(5);
    expect(res.crafts.map((c) => c.name)).toEqual([
      "Beast-Speak",
      "Hand-Hewn",
      "Rhyme-Wove",
      "Tongue-Read",
      "Endless-Stand",
    ]);
  });

  it("merges continuation blocks across columns into the owning craft", () => {
    const rw = res.crafts.find((c) => c.name === "Rhyme-Wove")!;
    expect(rw.text).toContain("trained in the art of synthetic singing");
    expect(rw.text).toContain("if the target can no longer hear you");
    expect(rw.text).toContain("extend the duration");
    // the continuation belongs to Rhyme-Wove, never to the next craft
    const tr = res.crafts.find((c) => c.name === "Tongue-Read")!;
    expect(tr.text).not.toContain("extend the duration");
  });

  it("keeps parenthesis-start continuations with their craft", () => {
    const es = res.crafts.find((c) => c.name === "Endless-Stand")!;
    expect(es.text).toContain("wild lands");
    expect(es.text).toContain("(Widening) check");
    // (mirrors the real page: the paren block is the top of the right
    // column and continues the last lead printed in the left column)
    const tr = res.crafts.find((c) => c.name === "Tongue-Read")!;
    expect(tr.text).not.toContain("(Widening) check");
  });

  it("keeps epigraphs and chapter rules out of the craft bodies", () => {
    for (const c of res.crafts) {
      expect(c.text).not.toContain("kept their watch");
      expect(c.text).not.toContain("captain can be wise");
      expect(c.text).not.toContain("enriched by many people");
      expect(c.text).not.toContain("chosen once for each item");
    }
    // an inline quotation inside a craft lead must NOT demote it to epigraph
    const tr = res.crafts.find((c) => c.name === "Tongue-Read")!;
    expect(tr.text).toContain("a tongue is a map");
    expect(res.chapterIntro).toContain("chosen once for each item");
    expect(res.quotes.length).toBeGreaterThanOrEqual(3);
  });

  it("records pages per craft and for the chapter", () => {
    expect(res.crafts.map((c) => c.pages)).toEqual([
      [30],
      [30],
      [31],
      [31],
      [32],
    ]);
    expect(res.chapterPages).toEqual([30, 31, 32]);
  });

  it("warns for a known craft missing from the chapter (denominator check)", () => {
    const partial = extractCrafts(flow, FP, {
      chapter: "crafts",
      crafts: [...CFG.crafts, "star-gaze"],
    });
    expect(partial.stats.crafts).toBe(5);
    expect(partial.warnings.some((w) => w.code === "craft.not_found")).toBe(
      true,
    );
  });

  it("never attributes prior-chapter prose to any craft", () => {
    const all = res.crafts.map((c) => c.text).join(" ");
    expect(all).not.toContain("prior chapter");
  });

  it("is deterministic", () => {
    const again = extractCrafts(flow, FP, CFG);
    expect(again.crafts).toEqual(res.crafts);
  });
});

describe("assembleCrafts", () => {
  const entries = assembleCrafts(res, {
    fingerprint: FP,
    bookTitle: "Synthetic Book",
    edition: "1",
  });

  it("emits one schema-valid feature entry per craft", () => {
    expect(entries.length).toBe(5);
    for (const e of entries) {
      const parsed = ContentEntrySchema.safeParse(e);
      expect(parsed.success).toBe(true);
      expect(e.kind).toBe("feature");
      expect(e.tags).toContain("craft");
    }
  });

  it("uses the shared feature identity convention", () => {
    expect(entries[0]!.id).toBe(stableId(FP, "feature", "Beast-Speak"));
  });

  it("proves craft identity under the crafts chapter section path", () => {
    for (const e of entries) {
      expect(e.provenance.sectionPath[0]).toBe("Crafts");
      expect(e.provenance.sectionPath[1]).toBe(e.name);
      expect(e.provenance.pages.length).toBeGreaterThan(0);
    }
  });

  it("carries the full merged craft text in the body", () => {
    const rw = entries.find((e) => e.name === "Rhyme-Wove")!;
    const text = JSON.stringify(rw.body);
    expect(text).toContain("synthetic singing");
    expect(text).toContain("extend the duration");
  });
});
