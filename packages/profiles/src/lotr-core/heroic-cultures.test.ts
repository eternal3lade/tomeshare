import { describe, expect, it } from "vitest";
import type { FlowBlock, FlowPage } from "../flow.js";
import { extractHeroicCultures, splitByLeads } from "./heroic-cultures.js";

it("separates long trait headings before proficiency grants", () => {
  expect(
    splitByLeads(
      "Spark. It glows. Light of the Upper Sky. You have proficiency in the Nature skill.",
    ).items.map((x) => x.lead),
  ).toEqual(["Spark", "Light of the Upper Sky"]);
});
const FP = "c".repeat(64);

/**
 * Synthetic book-shaped flow (all prose invented for this test file).
 * Mirrors the observed LOTR Core structure: decorative culture name as a
 * large heading in the RIGHT column while the culture's prose starts at the
 * top of the page's FIRST column; subheads (size 12) delimit sections
 * description / typical names / cultural traits / backgrounds; epigraph
 * quotes are body or small-size subheads before the first section.
 */
const b = (
  kind: FlowBlock["kind"],
  col: number,
  y: number,
  size: number,
  text: string,
): FlowBlock => ({ kind, col, y, x: 10 + col * 150, size, text });

const flow: FlowPage[] = [
  {
    page: 20,
    half: 0,
    width: 306,
    height: 790,
    bodySize: 8,
    blocks: [
      b(
        "body",
        0,
        700,
        8,
        "Intro prose of the synthetic chapter, belongs to nobody.",
      ),
    ],
  },
  {
    page: 21,
    half: 0,
    width: 306,
    height: 790,
    bodySize: 8,
    blocks: [
      // Culture 1 "Gilded Folk": left column carries the prose.
      b(
        "body",
        0,
        700,
        8,
        "The Gilded Folk are hill-folk of the synthetic vales.",
      ),
      b("subhead", 0, 660, 12, "description"),
      b(
        "body",
        0,
        645,
        8,
        "They are folk of few words.Their pride is the old halls.",
      ),
      b("body", 0, 621, 8, "Their songs remember every debt owed or paid."),
      b("subhead", 0, 590, 12, "typical names"),
      b(
        "body",
        0,
        575,
        8,
        "Names honor the ancestors of the hills. Sample Female Names: Aella, Brith.",
      ),
      b("subhead", 0, 545, 12, "cultural traits"),
      b(
        "body",
        0,
        530,
        8,
        "Your character gains the following benefits based on their synthetic heritage.",
      ),
      b(
        "body",
        0,
        506,
        8,
        "Ability Score Increase. Your Wisdom and Dexterity scores each increase by 1.",
      ),
      b(
        "body",
        0,
        482,
        8,
        "Size. Gilded Folk are stout. Your size is Medium.Speed. Your base walking speed is 25 feet.",
      ),
      b(
        "body",
        0,
        458,
        8,
        "Debt-Singers . You have proficiency with smith's tools. Gold Minded. You have proficiency in the Trade skill.",
      ),
      b(
        "body",
        0,
        434,
        8,
        "Languages. You can speak, read and write Westron and Khuzdul-adjacent Common.",
      ),
      b(
        "body",
        0,
        410,
        8,
        "Standard of Living: Comfortable. The holds trade fair and the roads are watched.",
      ),
      b("subhead", 0, 380, 12, "backgrounds"),
      b(
        "body",
        0,
        365,
        8,
        "Consider the following backgrounds for Gilded Folk characters.",
      ),
      b(
        "body",
        0,
        341,
        9,
        "CARAVAN WARDYour family has guarded merchant trains through the vales for three generations.Skill Proficiencies: Explore, Insight",
      ),
      b(
        "body",
        0,
        317,
        8,
        "Tool Proficiency: Navigator's toolsDistinctive Features: Watchful, Honest",
      ),
      // Right column: the decorative name heading + epigraph.
      b("subhead", 1, 700, 10, "“and their halls rang like struck anvils.”"),
      b("heading", 1, 680, 33, "gilded folk"),
    ],
  },
  {
    page: 22,
    half: 0,
    width: 306,
    height: 790,
    bodySize: 8,
    blocks: [
      // Culture 2 with a two-line heading: starts at top of first column.
      b(
        "body",
        0,
        700,
        8,
        "The Silver Wardens keep the high passes of the synthetic range.",
      ),
      b("subhead", 0, 660, 12, "description"),
      b(
        "body",
        0,
        645,
        8,
        "Wardens are watchful folk, and every pass has a warden.",
      ),
      b("heading", 1, 700, 33, "silver"),
      b("heading", 1, 670, 33, "wardens"),
    ],
  },
  {
    page: 23,
    half: 0,
    width: 306,
    height: 790,
    bodySize: 8,
    blocks: [
      b("heading", 0, 700, 24, "other chapters"),
      b(
        "body",
        0,
        680,
        8,
        "Chapter break prose that must not leak into any culture.",
      ),
    ],
  },
];

// The profile needs to know the two synthetic culture names; pass via opts so
// the profile code itself stays generic over books (data-in).
const OPTS = { cultures: ["gilded folk", "silver wardens"] };

describe("extractHeroicCultures", () => {
  it("does not merge a nearby foreign heading into a known culture", () => {
    const blocks = [
      b("body", 0, 700, 8, "We sail."),
      b("heading", 1, 680, 30, "RIVER FOLK"),
      b("heading", 1, 640, 30, "OTHER CHAPTER"),
      b("body", 1, 600, 8, "Unrelated prose."),
    ];
    const { cultures } = extractHeroicCultures([{ ...flow[0]!, blocks }], FP, {
      cultures: ["River Folk"],
    });
    expect(cultures).toMatchObject([{ name: "River Folk", intro: "We sail." }]);
  });

  it("finds both cultures and ends them at the next chapter heading", () => {
    const r = extractHeroicCultures(flow, FP, OPTS);
    expect(r.stats.cultures).toBe(2);
    expect(r.cultures.map((c) => c.name)).toEqual([
      "Gilded Folk",
      "Silver Wardens",
    ]);
    expect(r.cultures[1]!.intro).toContain("high passes");
    // second culture must not contain chapter-break prose
    expect(r.cultures[1]!.description).not.toContain("Chapter break");
  });

  it("parses cultural traits into generic traits and feature candidates", () => {
    const r = extractHeroicCultures(flow, FP, OPTS);
    const g = r.cultures[0]!;
    const leads = g.traits.map((t) => t.lead);
    expect(leads).toContain("Ability Score Increase");
    expect(leads).toContain("Size");
    expect(leads).toContain("Speed");
    expect(leads).toContain("Languages");
    expect(leads).toContain("Standard of Living");
    // odd spacing "Debt-Singers ." must normalize
    const features = g.features.map((f) => f.name);
    expect(features).toEqual(["Debt-Singers", "Gold Minded"]);
    expect(g.features[0]!.text).toContain("smith's tools");
    // space-repair worked on the glued sentence boundary
    expect(g.description).toContain("few words. Their pride");
    // epigraph captured as quote, not merged into description
    expect(g.quotes.some((q) => q.includes("struck anvils"))).toBe(true);
  });

  it("parses background suggestions with proficiencies", () => {
    const r = extractHeroicCultures(flow, FP, OPTS);
    const bg = r.cultures[0]!.backgrounds;
    expect(bg).toHaveLength(1);
    expect(bg[0]!.name).toBe("Caravan Ward");
    expect(bg[0]!.skillProficiencies).toBe("Explore, Insight");
    expect(bg[0]!.distinctiveFeatures).toBe("Watchful, Honest");
    expect(bg[0]!.text).toContain("guarded merchant trains");
  });

  it("records pages actually touched and never includes intro prose", () => {
    const r = extractHeroicCultures(flow, FP, OPTS);
    expect(r.cultures[0]!.pages).toEqual([21]);
    expect(r.cultures[0]!.description).not.toContain("belongs to nobody");
  });

  it("opts.name selects a single culture", () => {
    const r = extractHeroicCultures(flow, FP, {
      ...OPTS,
      name: "Silver Wardens",
    });
    expect(r.cultures).toHaveLength(1);
    expect(r.cultures[0]!.name).toBe("Silver Wardens");
    expect(r.cultures[0]!.features).toHaveLength(0);
  });

  it("returns a section-not-found warning when no known name is present", () => {
    const r = extractHeroicCultures(flow, FP, { cultures: ["nobody folk"] });
    expect(r.cultures).toHaveLength(0);
    expect(r.warnings.some((w) => w.code === "section.not_found")).toBe(true);
  });
});

describe("multi-line splash headings and token-tolerant names (P12)", () => {
  // Synthetic: chapter name split across two 33pt heading blocks, and the
  // configured name carries the tokens in a different order.
  const splashFlow: FlowPage[] = [
    {
      page: 40,
      half: 0,
      width: 306,
      height: 790,
      bodySize: 8,
      blocks: [
        b("body", 0, 700, 8, "The Gilded of the Folk dwell in invented halls."),
        b("subhead", 0, 660, 12, "description"),
        b("body", 0, 645, 8, "They keep invented traditions of the vales."),
        b("subhead", 0, 600, 12, "typical names"),
        b(
          "body",
          0,
          585,
          8,
          "Names honor invented ancestors. Sample Female Names: Aella.",
        ),
        b("subhead", 0, 550, 12, "cultural traits"),
        b(
          "body",
          0,
          535,
          8,
          "Invented Trait. You have proficiency in the Nature skill.",
        ),
        b("heading", 1, 700, 33, "gilded of"),
        b("heading", 1, 660, 33, "the folk"),
      ],
    },
  ];

  it("joins same-size consecutive heading lines into one culture name", () => {
    const r = extractHeroicCultures(splashFlow, FP, {
      cultures: ["gilded of the folk"],
    });
    expect(r.cultures).toHaveLength(1);
    expect(r.cultures[0]!.name).toBe("Gilded of the Folk");
  });

  it("matches known cultures token-insensitively (inventory seed order)", () => {
    const r = extractHeroicCultures(splashFlow, FP, {
      cultures: ["the folk gilded of"],
    });
    expect(r.cultures).toHaveLength(1);
    expect(r.cultures[0]!.name).toBe("Gilded of the Folk");
  });
});
