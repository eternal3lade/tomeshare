import { describe, expect, it } from "vitest";
import { ContentEntrySchema } from "@tomeshare/schema";
import type { FlowBlock, FlowPage } from "../flow.js";
import {
  assembleCallings,
  extractCallings,
  extractMultipleCallings,
} from "./callings.js";

/* All names and prose in this file are synthetic, invented for the test. */

const FP = "c".repeat(64);

const mkBlock = (
  kind: FlowBlock["kind"],
  col: number,
  y: number,
  size: number,
  text: string,
): FlowBlock => ({ kind, col, y, x: 10 + col * 150, size, text });

type RawBlock = [FlowBlock["kind"], number, number, number, string];
const page = (n: number, raw: RawBlock[]): FlowPage => ({
  page: n,
  half: 0,
  width: 306,
  height: 790,
  bodySize: 8.5,
  blocks: raw
    .map(([kind, col, y, size, text]) => mkBlock(kind, col, y, size, text))
    .sort((a, b) => a.col - b.col || b.y - a.y),
});

/**
 * Synthetic book-shaped flow mirroring the observed LOTR Core calling layout:
 * the decorative calling name is a 33pt heading in the RIGHT column at the top
 * of a fresh page; the progression table (small blocks) sits at the top of the
 * left column of that same page, i.e. BEFORE the heading in reading order;
 * prose (intro, grants, features) follows. A 12pt "calling features" subhead
 * starts the feature region; a 12pt "<calling> <plural-noun>" subhead starts
 * the head section; heads appear either as short lowercase 10pt subheads or,
 * in the other observed variant, as body blocks starting with a short
 * lowercase name followed by capitalized prose. The chapter ends at a 24pt
 * chapter heading. The "more than one calling" section carries a
 * per-calling ability-minimum table used for stat requirements.
 */
const flow: FlowPage[] = [
  page(40, [
    ["body", 0, 700, 8, "Synthetic chapter intro that belongs to nobody."],
    ["heading", 1, 650, 24, "callings"],
  ]),
  page(41, [
    // left column: progression table, printed ABOVE the name heading.
    ["small", 0, 564, 7, "LEVEL PROFICIENCY BONUS"],
    ["small", 0, 546, 8, "1st +2"],
    ["small", 0, 528, 8, "2nd +2"],
    ["small", 0, 510, 8, "3rd +2"],
    // right column: the name heading and epigraph, plus the FEATURES column.
    ["heading", 1, 635, 33, "gilded ward"],
    ["subhead", 1, 620, 10, "“and the bells kept their watch.”"],
    ["small", 1, 564, 7, "FEATURES"],
    ["small", 1, 546, 8, "Mending, Watchful Eye"],
    ["small", 1, 528, 8, "Ward Path"],
    ["small", 1, 510, 8, "-"],
  ]),
  page(42, [
    [
      "body",
      0,
      685,
      8.5,
      "The Gilded Ward are synthetic watch-folk. Their towers were invented for this test file.",
    ],
    [
      "body",
      0,
      670,
      8.5,
      "As a Gilded Ward you gain the following calling features:",
    ],
    ["subhead", 0, 655, 12, "calling features"],
    [
      "body",
      0,
      600,
      9,
      "HIT POINTS HIT DICE: 1d8 per Gilded Ward level HIT POINTS AT 1ST LEVEL: 8 + your Constitution modifier HIT POINTS AT HIGHER LEVELS: 1d8 (or 5) + your Constitution modifier per Gilded Ward level after 1st",
    ],
    [
      "body",
      0,
      560,
      9,
      "PROFICIENCIES ARMOUR: Light armour WEAPONS: Simple weapons TOOLS: None SAVING THROWS: Wisdom SKILLS: Choose two from Insight, Medicine, Nature, and Vigilance",
    ],
    [
      "body",
      0,
      520,
      9,
      "EQUIPMENT You start with the following equipment, in addition to the equipment granted by your standard of living: ♦ A healer's kit and a cloak ♦ (a) a quarterstaff or (b) two simple melee weapons",
    ],
    [
      "body",
      0,
      480,
      9,
      "SHADOW PATH GREED OF KNOWING: When the towers keep their watch too long, the keeper forgets the people outside.",
    ],
    [
      "body",
      0,
      440,
      9,
      "WATCHFUL EYE Starting at 2nd level, your senses sharpen. You can see fine detail at a distance.",
    ],
    [
      "body",
      0,
      410,
      8.5,
      "and remember every turning of the stair for a full year after seeing it.",
    ],
    [
      "body",
      0,
      370,
      9,
      "WARD PATH At 3rd level, choose Cartographer or Trail-Singer, both detailed at the end of the calling description. The path you choose grants features at 3rd and 7th level.",
    ],
  ]),
  page(43, [
    [
      "body",
      0,
      685,
      9,
      "TRUE SIGHT Beginning at 5th level, nothing stays hidden from you in the towers.",
    ],
    ["subhead", 0, 600, 12, "gilded ward paths"],
    [
      "body",
      0,
      580,
      8.5,
      "Choose the path that calls you, then follow it faithfully into the hills.",
    ],
    ["subhead", 0, 540, 10, "cartographer"],
    [
      "body",
      0,
      500,
      9,
      "TRUE MAP At 3rd level, you know every road. You can sketch routes from memory.",
    ],
    [
      "body",
      0,
      470,
      8.5,
      "and every bridge on them, as long as you have passed within sight of them once.",
    ],
    ["subhead", 0, 420, 10, "trail-singer"],
    [
      "body",
      0,
      380,
      9,
      "SING THE ROAD Starting at 7th level, you encourage travel with borrowed verses.",
    ],
  ]),
  page(44, [
    // second, shorter calling: head section uses the lowercase body-lead
    // variant instead of 10pt subheads.
    ["small", 0, 546, 8, "1st +2"],
    ["heading", 1, 635, 33, "blue lanterns"],
    [
      "body",
      0,
      685,
      8.5,
      "The Blue Lanterns are a second synthetic calling for boundary testing only.",
    ],
    ["subhead", 0, 600, 12, "blue lanterns oaths"],
    [
      "body",
      0,
      560,
      9,
      "moonkeeper Few who swear this oath sleep soundly. Synthetic prose about night vigils.",
    ],
    [
      "body",
      0,
      520,
      9,
      "NIGHT WATCH At 3rd level, you watch while others sleep.",
    ],
  ]),
  page(45, [
    // requirement table (the multiple-callings variant observed in the book)
    ["small", 0, 500, 7, "CALLING ABILITY SCORE MINIMUM"],
    ["small", 0, 480, 8, "Gilded Ward Wisdom 12 and Charisma 12"],
    ["small", 0, 460, 8, "Blue Lanterns Intelligence 12"],
    ["small", 1, 500, 7, "PROFICIENCIES GAINED"],
    ["small", 1, 480, 8, "Light armour, simple weapons, one synthetic skill"],
    ["small", 1, 460, 8, "Light armour, one synthetic tool"],
    ["heading", 1, 650, 24, "more than one calling"],
    [
      "body",
      1,
      600,
      8.5,
      "Prose after the chapter heading must never leak into any calling.",
    ],
  ]),
];

const OPTS = { callings: ["Gilded Ward", "Blue Lanterns"] };

describe("extractCallings", () => {
  const r = extractCallings(flow, FP, OPTS);

  it("finds both synthetic callings with heading-bounded, multi-page ranges", () => {
    expect(r.stats.callings).toBe(2);
    expect(r.callings.map((c) => c.name)).toEqual([
      "Gilded Ward",
      "Blue Lanterns",
    ]);
    const gw = r.callings[0]!;
    expect(gw.headingPage).toBe(41);
    expect(gw.pages).toEqual([41, 42, 43]);
    expect(gw.intro).toContain("watch-folk");
    // chapter intro and post-chapter prose must not leak in
    expect(gw.intro).not.toContain("belongs to nobody");
    expect(gw.intro).not.toContain("must never leak");
    // the other calling's head text must not leak either
    expect(gw.features.map((f) => f.name)).not.toContain("Night Watch");
    expect(r.callings[1]!.intro).not.toContain("watch-folk");
  });

  it("keeps epigraphs as quotes, separate from the intro prose", () => {
    const gw = r.callings[0]!;
    expect(gw.quotes.some((q) => q.includes("bells kept their watch"))).toBe(
      true,
    );
    expect(gw.intro).not.toContain("bells");
  });

  it("pairs the progression table across columns by row position", () => {
    const gw = r.callings[0]!;
    expect(gw.progression.map((p) => p.level)).toEqual([1, 2, 3]);
    expect(gw.progression[0]!.cells["proficiency-bonus"]).toBe("+2");
    expect(gw.progression[0]!.cells["features"]).toBe("Mending, Watchful Eye");
    expect(gw.progression[1]!.cells["features"]).toBe("Ward Path");
    expect(gw.progression[2]!.cells["features"]).toBe("-");
  });

  it("keeps fixed grants and alternatives structurally distinct", () => {
    const gw = r.callings[0]!;
    const labels = gw.fixedGrants.map((g) => g.label);
    expect(labels).toContain("Hit Dice");
    expect(labels).toContain("Hit Points at 1st Level");
    expect(labels).toContain("Armour");
    expect(labels).toContain("Saving Throws");
    expect(gw.fixedGrants.find((g) => g.label === "Hit Dice")!.text).toContain(
      "1d8",
    );
    // a bullet with no alternatives stays a fixed grant
    expect(
      gw.fixedGrants.some((g) => g.text.includes("healer's kit and a cloak")),
    ).toBe(true);
    // skill pick and equipment pick are choices, not fixed grants
    const skillPick = gw.choices.find((c) => c.source === "Skills");
    expect(skillPick).toMatchObject({ kind: "pick", min: 2, max: 2 });
    expect(skillPick!.options).toEqual([
      "Insight",
      "Medicine",
      "Nature",
      "Vigilance",
    ]);
    const eqPick = gw.choices.find((c) => c.source === "Starting Equipment");
    expect(eqPick).toMatchObject({ kind: "pick", min: 1, max: 1 });
    expect(eqPick!.options).toEqual([
      "a quarterstaff",
      "two simple melee weapons",
    ]);
    // neither pick may have leaked into fixedGrants
    expect(gw.fixedGrants.some((g) => g.text.includes("quarterstaff"))).toBe(
      false,
    );
    expect(gw.fixedGrants.some((g) => g.text.includes("Vigilance"))).toBe(
      false,
    );
  });

  it("parses feature items with display names and printed levels only", () => {
    const gw = r.callings[0]!;
    const byName = Object.fromEntries(gw.features.map((f) => [f.name, f]));
    expect(byName["Watchful Eye"].level).toBe(2);
    expect(byName["Watchful Eye"].text).toContain(
      "remember every turning of the stair",
    );
    expect(byName["Ward Path"].level).toBe(3);
    expect(byName["True Sight"].level).toBe(5);
    // the equipment/HP/proficiency/shadow-path blocks are not features
    expect(byName["Equipment"]).toBeUndefined();
    expect(byName["Hit Points"]).toBeUndefined();
    expect(byName["Proficiencies"]).toBeUndefined();
  });

  it("captures the shadow path separately from features", () => {
    const gw = r.callings[0]!;
    expect(gw.shadowPath?.name).toBe("Greed of Knowing");
    expect(gw.shadowPath?.text).toContain("forgets the people outside");
    expect(gw.features.map((f) => f.name)).not.toContain("Shadow Path");
  });

  it("records the head choice as a structured selection of alternatives", () => {
    const gw = r.callings[0]!;
    expect(gw.headChoice).toMatchObject({
      source: "Ward Path",
      kind: "pick",
      min: 1,
      max: 1,
    });
    expect(gw.headChoice!.options).toEqual(["Cartographer", "Trail-Singer"]);
  });

  it("extracts head sections in both observed heading variants", () => {
    const gw = r.callings[0]!;
    expect(gw.heads.map((h) => h.name)).toEqual([
      "Cartographer",
      "Trail-Singer",
    ]);
    const cartographer = gw.heads[0]!;
    expect(cartographer.items.map((i) => i.name)).toEqual(["True Map"]);
    expect(cartographer.items[0]!.level).toBe(3);
    expect(cartographer.items[0]!.text).toContain("every bridge on them");
    const bl = r.callings[1]!;
    expect(bl.heads.map((h) => h.name)).toEqual(["Moonkeeper"]);
    expect(bl.heads[0]!.items.map((i) => i.name)).toEqual(["Night Watch"]);
    // the head-lead block's own prose stays with its head, not the intro
    expect(bl.intro).not.toContain("sleep soundly");
  });

  it("attaches stat requirements from the multiple-callings table", () => {
    const gw = r.callings[0]!;
    expect(gw.requirements?.abilityMinimum).toBe("Wisdom 12 and Charisma 12");
    expect(gw.requirements?.proficienciesGained).toContain("Light armour");
    expect(r.callings[1]!.requirements?.abilityMinimum).toBe("Intelligence 12");
    const viaTable = extractMultipleCallings(flow, [
      "Gilded Ward",
      "Blue Lanterns",
    ]);
    expect(viaTable.requirements["gilded ward"]!.abilityMinimum).toContain(
      "Wisdom 12",
    );
  });

  it("opts.name selects a single calling", () => {
    const one = extractCallings(flow, FP, { ...OPTS, name: "Blue Lanterns" });
    expect(one.callings).toHaveLength(1);
    expect(one.callings[0]!.name).toBe("Blue Lanterns");
  });

  it("warns when no known calling appears in the flow", () => {
    const none = extractCallings(flow, FP, { callings: ["nobody folk"] });
    expect(none.callings).toHaveLength(0);
    expect(none.warnings.some((w) => w.code === "section.not_found")).toBe(
      true,
    );
  });
});

describe("assembleCallings", () => {
  const res = extractCallings(flow, FP, OPTS);
  const opts = {
    fingerprint: FP,
    bookTitle: "Synthetic Book",
    edition: "test",
  };
  const entries = assembleCallings(res, opts);

  it("emits one schema-valid class entry per calling", () => {
    expect(entries).toHaveLength(2);
    for (const e of entries) {
      expect(e.kind).toBe("class");
      expect(() => ContentEntrySchema.parse(e)).not.toThrow();
    }
    expect(entries[0]!.name).toBe("Gilded Ward");
    expect(entries[0]!.tags).toContain("calling");
  });

  it("maps progression rows into the class progression field", () => {
    const c = entries[0] as unknown as {
      progression: { level: number; cells: Record<string, string> }[];
    };
    expect(c.progression.map((p) => p.level)).toEqual([1, 2, 3]);
    expect(c.progression[0]!.cells["proficiency-bonus"]).toBe("+2");
  });

  it("keeps the head choice machine-readable and every choice referenced", () => {
    const gw = res.callings[0]!;
    const e = entries[0]!;
    expect(e.choices).toMatchObject({ min: 1, max: 1 });
    expect(e.choices!.options.map((o) => o.name)).toEqual([
      "Cartographer",
      "Trail-Singer",
    ]);
    const referenced = new Set(
      e.links
        .filter((l) => l.role === "has-choice" || l.role === "class.choice")
        .map((l) => l.name),
    );
    for (const ch of gw.choices) {
      if (ch === gw.headChoice) continue;
      expect(referenced.has(ch.source)).toBe(true);
    }
    // and the rendered body preserves the un-expressed choices verbatim
    const text = JSON.stringify(e.body);
    expect(text).toContain("quarterstaff");
    expect(text).toContain("Vigilance");
  });

  it("links heads as subclass options without dropping their features", () => {
    const e = entries[0]!;
    const roles = e.links.filter((l) => l.role === "has-subclass-option");
    expect(roles.map((l) => l.name)).toEqual(["Cartographer", "Trail-Singer"]);
    const text = JSON.stringify(e.body);
    expect(text).toContain("True Map");
    expect(text).toContain("Sing the Road");
  });

  it("is deterministic: re-assembling changes no id (no double grants)", () => {
    const again = assembleCallings(res, opts);
    expect(again.map((e) => e.id)).toEqual(entries.map((e) => e.id));
  });
});
