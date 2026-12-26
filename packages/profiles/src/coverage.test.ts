/**
 * P11 coverage-audit unit tests. All prose in this file is invented for the
 * test ("synthetic": true) — no book data, ever.
 */
import { describe, expect, it } from "vitest";
import type { FlowBlock, FlowPage } from "./flow.js";
import {
  alphaFold,
  auditCoverage,
  blockKey,
  detectTextDefects,
  normalizeText,
  type ClaimedEntry,
  type LayoutClass,
} from "./coverage.js";

// synthetic: true — every string below was made up for this file.
const H = 790;
const W = 306;

const b = (
  kind: FlowBlock["kind"],
  y: number,
  size: number,
  text: string,
  col = 0,
  x = 40,
): FlowBlock => ({ kind, col, y, x, size, text });

const half = (
  page: number,
  h: number,
  bodySize: number,
  blocks: FlowBlock[],
): FlowPage => ({ page, half: h, width: W, height: H, bodySize, blocks });

const flow: FlowPage[] = [
  half(10, 0, 10, [
    // running header (top edge band)
    b("small", 770, 7, "Synthetic Running Title Ten"),
    // exact claim target
    b("body", 600, 10, "The quick brown fox jumps over the lazy dog."),
    // fuzzy claim target (entry has lost the space in "in the")
    b(
      "body",
      560,
      10,
      "It was a dark and stormy night in the invented valley.",
    ),
    // unclaimed continuation line → entry-spillover (page has claims)
    b("body", 520, 10, "and then it continued onward into the second column."),
    // sidebar: smaller than body size
    b("small", 400, 7, "A sidebar note about invented things lives here."),
    // page number near the bottom edge → running header/footer band
    b("body", 40, 8, "281"),
  ]),
  // image page (bodySize 0)
  half(11, 0, 0, [
    b("small", 300, 6, "Illustration credit for a made-up plate"),
  ]),
  half(12, 0, 10, [
    // table fragment rows (digits + dice/ranges), adjacent in reading order
    b("body", 500, 9, "Longsword, 15 gp, 3 lb., damage 1d8 slashing."),
    b("body", 470, 9, "Chain mail, 75 gp, 55 lb., stealth disadvantage."),
    // direct blockRef claim target
    b(
      "body",
      650,
      10,
      "This line is claimed by reference only, never by text.",
    ),
  ]),
];

const entries: ClaimedEntry[] = [
  {
    id: "entry-alpha",
    pages: [10],
    texts: [
      "The quick brown fox jumps over the lazy dog.",
      // fuzzy: "night inthe" differs from the block's canonical text, but the
      // alpha-folded comparison matches.
      "It was a dark and stormy night inthe invented valley.",
    ],
  },
  {
    id: "entry-beta",
    pages: [10],
    texts: ["The quick brown fox jumps over the lazy dog."],
  },
  {
    id: "entry-gamma",
    pages: [12],
    blockRefs: [{ page: 12, half: 0, col: 0, y: 650 }],
  },
  {
    id: "entry-delta",
    pages: [13],
    // contains the page number of page 10; too short to claim by text
    texts: ["281"],
  },
];

describe("normalizeText / alphaFold", () => {
  it("collapses whitespace", () => {
    expect(normalizeText(" a \n\t b  c ")).toBe("a b c");
  });
  it("alphaFold strips spaces, case and hyphens", () => {
    expect(alphaFold("Night In-\nthe Valley")).toBe("nightinthevalley");
  });
});

describe("blockKey", () => {
  it("is deterministic from coordinates", () => {
    expect(blockKey({ page: 10, half: 0, col: 1, y: 560.5 })).toBe(
      "10:0:1:560.5",
    );
  });
});

describe("auditCoverage claims", () => {
  const report = auditCoverage(flow, entries);

  it("claims exact, fuzzy and ref sources", () => {
    expect(report.claims.exact).toBe(1);
    expect(report.claims.fuzzy).toBe(1);
    expect(report.claims.ref).toBe(1);
    expect(report.claims.claimedBlocks).toBe(3);
  });

  it("does not claim short blocks by text", () => {
    const key = blockKey({ page: 10, half: 0, col: 0, y: 40 });
    expect(report.claims.byBlock[key]).toBeUndefined();
  });

  it("attributes a two-entry collision to the first claimer (id order)", () => {
    expect(report.multiClaimed).toHaveLength(1);
    expect(report.multiClaimed[0]!.entries).toEqual([
      "entry-alpha",
      "entry-beta",
    ]);
    expect(report.multiClaimed[0]!.owner).toBe("entry-alpha");
    // the block itself has exactly one owner in the attribution map
    const key = blockKey({ page: 10, half: 0, col: 0, y: 600 });
    expect(report.claims.byBlock[key]).toEqual(["entry-alpha"]);
  });

  it("reports per-entry coverage", () => {
    expect(report.perEntry["entry-alpha"].blocks).toBe(2); // exact + fuzzy
    expect(report.perEntry["entry-beta"].blocks).toBe(0); // lost the collision
    expect(report.perEntry["entry-gamma"].blocks).toBe(1); // by ref
    expect(report.perEntry["entry-gamma"].chars).toBeGreaterThan(0);
  });

  it("computes per-kind totals and coverage", () => {
    expect(report.totals.blocks).toBe(10);
    expect(report.totals.byKind.body.blocks).toBe(7);
    expect(report.totals.byKind.small.blocks).toBe(3);
    const bodyClaimed = report.totals.byKind.body.claimed;
    expect(bodyClaimed).toBe(3);
  });
});

describe("auditCoverage unclaimed clusters", () => {
  const report = auditCoverage(flow, entries);
  const cls = (name: LayoutClass) => report.unclaimed.byClass[name];

  it("classifies edge-band blocks as running header/footer", () => {
    const g = cls("running-header-footer");
    expect(g.blocks).toBe(2);
    expect(g.clusters[0]!.pageStart).toBe(10);
    expect(g.clusters[0]!.pageEnd).toBe(10);
  });

  it("classifies bodySize-0 halves as image-page artifacts", () => {
    const g = cls("image-page-artifact");
    expect(g.blocks).toBe(1);
    expect(g.clusters[0]!.pageStart).toBe(11);
  });

  it("groups adjacent digit-heavy rows into one table-fragment cluster", () => {
    const g = cls("table-fragment");
    expect(g.blocks).toBe(2);
    expect(g.clusters).toHaveLength(1);
    expect(g.clusters[0]!.blocks).toBe(2);
    expect(g.clusters[0]!.sizeRange).toEqual([9, 9]);
  });

  it("classifies below-bodySize small text as sidebar", () => {
    expect(cls("sidebar").blocks).toBe(1);
  });

  it("classifies lowercase continuation lines as entry spillover", () => {
    expect(cls("entry-spillover").blocks).toBe(1);
  });

  it("clusters carry char counts", () => {
    const g = cls("table-fragment");
    expect(g.clusters[0]!.chars).toBeGreaterThan(50);
  });

  it("unclaimed + attributed + boilerplate accounts for every block", () => {
    expect(
      report.unclaimed.blocks +
        report.claims.claimedBlocks +
        report.boilerplate.blocks,
    ).toBe(report.totals.blocks);
    expect(
      report.unclaimed.chars +
        report.claims.claimedChars +
        report.boilerplate.chars,
    ).toBe(report.totals.chars);
  });
});

describe("single-owner attribution and shared boilerplate", () => {
  const foxText = "The quick brown fox jumps over the lazy dog.";
  const shared: ClaimedEntry[] = [
    { id: "e-c", texts: [foxText] },
    { id: "e-a", texts: [foxText] },
    { id: "e-b", blockRefs: [{ page: 10, half: 0, col: 0, y: 600 }] },
  ];
  // input order deliberately differs from the deterministic claim order
  const report = auditCoverage(flow, shared);
  const foxKey = blockKey({ page: 10, half: 0, col: 0, y: 600 });

  it("classifies blocks claimed by >=3 entries as boilerplate, not conflicts", () => {
    expect(report.boilerplate.blocks).toBe(1);
    expect(report.boilerplate.byFanOut[3]).toBe(1);
    expect(report.boilerplate.entries[0]!.blockKey).toBe(foxKey);
    expect(report.multiClaimed).toHaveLength(0);
    // never attributed to an entry
    expect(report.claims.byBlock[foxKey]).toBeUndefined();
    expect(report.claims.claimedBlocks).toBe(0);
    expect(report.boilerplate.chars).toBe(foxText.length);
  });

  it("counts boilerplate references per entry without attributing blocks", () => {
    for (const id of ["e-a", "e-b", "e-c"]) {
      expect(report.perEntry[id].blocks).toBe(0);
      expect(report.perEntry[id].boilerplateRefs).toBe(1);
    }
  });

  it("is order-independent: shuffled input gives identical attribution", () => {
    const shuffled = auditCoverage(flow, [...shared].reverse());
    expect(shuffled).toEqual(report);
  });

  it("below the boilerplate threshold, first claimer in id order owns the block", () => {
    const r = auditCoverage(flow, [
      { id: "z-last", texts: [foxText] },
      { id: "a-first", texts: [foxText] },
    ]);
    expect(r.claims.byBlock[foxKey]).toEqual(["a-first"]);
    expect(r.multiClaimed).toHaveLength(1);
    expect(r.multiClaimed[0]!.owner).toBe("a-first");
    expect(r.perEntry["a-first"].blocks).toBe(1);
    expect(r.perEntry["z-last"].blocks).toBe(0);
  });
});

describe("detectTextDefects", () => {
  it("counts glued words, hyphen leftovers, doubled spaces and ligatures", () => {
    const d = detectTextDefects(
      "gluedWord starts a sentence.  A broken- hyphen survives, and a ﬁxture ligature does too.",
    );
    expect(d["glued-word"]).toBe(1);
    expect(d["broken-hyphenation"]).toBe(1);
    expect(d["doubled-space"]).toBe(1);
    expect(d["ligature-artifact"]).toBe(1);
  });

  it("is quiet on clean text", () => {
    const d = detectTextDefects("Nothing unusual happens here at all.");
    expect(Object.values(d).every((n) => n === 0)).toBe(true);
  });
});

describe("report defects and shape", () => {
  const dirty: ClaimedEntry[] = [
    {
      id: "entry-dirty",
      pages: [99],
      texts: ["gluedWord here.  broken- over, ﬁne ﬂow."],
    },
  ];
  const report = auditCoverage(flow, dirty);

  it("aggregates defect counts per entry with pages", () => {
    const g = report.defects["glued-word"];
    expect(g.count).toBe(1);
    expect(g.entries[0]).toMatchObject({ entryId: "entry-dirty", pages: [99] });
  });

  it("contains no block prose anywhere in the report", () => {
    const raw = JSON.stringify(report);
    for (const word of ["jumps", "valley", "Illustration", "Longsword"]) {
      expect(raw.toLowerCase()).not.toContain(word.toLowerCase());
    }
  });

  it("is deterministic across runs", () => {
    expect(JSON.stringify(auditCoverage(flow, entries))).toEqual(
      JSON.stringify(auditCoverage(flow, entries)),
    );
  });
});
