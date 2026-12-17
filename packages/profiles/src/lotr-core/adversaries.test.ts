import { describe, expect, it } from "vitest";
import type { FlowBlock, FlowPage } from "../flow.js";
import { extractAdversaries } from "./adversaries.js";

const FP = "d".repeat(64);

/**
 * Synthetic stat-block flow (all content invented for this test file).
 * Mirrors the observed dnd5e-style LOTR Core adversary block layout:
 * size-13 Title-Case heading; type line; STR… header with values that may
 * be GLUED into the following label; ALL-CAPS stat labels glued across
 * lines; ALL-CAPS traits; embedded ACTIONS/REACTIONS headers; attacks with
 * "Melee Weapon Attack :". A size-12 ALL-CAPS-ish subhead starts the next
 * group and ends the block.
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
    page: 100,
    half: 0,
    width: 306,
    height: 790,
    bodySize: 8,
    blocks: [
      b("subhead", 0, 740, 12, "synthetic folk"),
      b(
        "body",
        0,
        720,
        8,
        "Group intro prose that belongs to nobody in particular.",
      ),
      // full, clean stat block
      b("heading", 0, 700, 13, "Moss Troll"),
      b("small", 0, 686, 8, "Large giant (synthetic folk)"),
      b("body", 0, 672, 8, "STR DEX CON INT WIS CHA"),
      b(
        "body",
        0,
        660,
        8,
        "20 (+5) 8 (-1) 18 (+4) 5 (-3) 10 (+0) 7 (-2)ARMOUR CLASS 15 (natural hide)",
      ),
      b("small", 0, 648, 8, "HIT POINTS 93 (14d10 + 25)SPEED 40 ft."),
      b(
        "body",
        0,
        636,
        8,
        "SKILLS Stealth +3SENSES darkvision 120 ft., passive Perception 10LANGUAGES understands Synthetic but can't speakCHALLENGE 5 (1,800 XP, proficiency bonus +3)",
      ),
      b(
        "body",
        0,
        612,
        8,
        "MULTIATTACK.The moss troll makes two claw attacks.SUN SICKNESS.The moss troll has disadvantage on attack rolls and ability checks in sunlight.",
      ),
      b(
        "body",
        0,
        570,
        8,
        "ACTIONSMULTIATTACK. The moss troll makes two claw attacks.CLAW. Melee Weapon Attack : +9 to hit, reach 10 ft., one target. Hit: 15 (2d8 + 6) bludgeoning damage.",
      ),
      b(
        "body",
        0,
        540,
        8,
        "REACTIONSPARRY. When hit by a melee attack, the moss troll adds 3 to AC against it.",
      ),
      // second block starts on same page; its CHA value is missing from the
      // header row (real p.153 artifact) — must warn, not crash.
      b("heading", 1, 500, 13, "Bog Crawler"),
      b("small", 1, 486, 8, "Medium monstrosity"),
      b("body", 1, 472, 8, "STR DEX CON INT WIS"),
      b(
        "body",
        1,
        460,
        8,
        "14 (+2) 16 (+3) 14 (+2) 3 (-4) 10 (+0)ARMOUR CLASS 12 (natural armor)",
      ),
      b(
        "small",
        1,
        448,
        8,
        "HIT POINTS 45 (7d8 + 14)SPEED 30 ft., climb 30 ft.CHALLENGE 2 (450 XP, proficiency bonus +2)",
      ),
      b(
        "body",
        1,
        420,
        8,
        "ACTIONSCLAWS. Melee Weapon Attack : +5 to hit, reach 5 ft., one target. Hit: 10 (2d6 + 3) piercing damage.",
      ),
      // next group title ends everything
      b("subhead", 0, 380, 12, "other creatures"),
      b(
        "body",
        0,
        360,
        8,
        "Prose after the group must not leak into Bog Crawler.",
      ),
    ],
  },
];

describe("extractAdversaries", () => {
  it("rejects prose headings but keeps internal action subheads and glued stats", () => {
    const blocks = [
      b("heading", 0, 730, 13, "The Reed Flats"),
      b("body", 0, 710, 8, "The reeds sway."),
      b("heading", 0, 690, 13, "Reed Cat"),
      b(
        "body",
        0,
        670,
        8,
        "ARMOUR CLASS12 HIT POINTS8 SPEED30 ft. CHALLENGE1/2",
      ),
      b("subhead", 0, 650, 12, "ACTIONS"),
      b(
        "body",
        0,
        630,
        8,
        "BITE. Melee Weapon Attack: +3 to hit. Hit: 4 damage.",
      ),
      b("subhead", 0, 610, 12, "OTHER BEASTS"),
      b("body", 0, 590, 8, "STRAY. Not a trait."),
    ];
    const { adversaries } = extractAdversaries(
      [{ ...flow[0]!, blocks }],
      FP,
      {},
    );
    expect(adversaries).toMatchObject([
      {
        name: "Reed Cat",
        stats: {
          armor_class: "12",
          hit_points: "8",
          speed: "30 ft.",
          challenge: "1/2",
        },
        attacks: [{ name: "Bite" }],
        traits: [],
      },
    ]);
  });

  const r = extractAdversaries(flow, FP, {});

  it("finds both stat blocks with display names and pages", () => {
    expect(r.stats.adversaries).toBe(2);
    expect(r.adversaries.map((a) => a.name)).toEqual([
      "Moss Troll",
      "Bog Crawler",
    ]);
    expect(r.adversaries[0]!.pages).toEqual([100]);
  });

  it("parses the full ability header into scores", () => {
    const a = r.adversaries[0]!;
    expect(a.scores).toMatchObject({
      str: 20,
      dex: 8,
      con: 18,
      int: 5,
      wis: 10,
      cha: 7,
    });
  });

  it("parses stat labels glued across blocks", () => {
    const a = r.adversaries[0]!;
    expect(a.stats.armor_class).toBe("15 (natural hide)");
    expect(a.stats.hit_points).toBe("93 (14d10 + 25)");
    expect(a.stats.speed).toContain("40 ft.");
    expect(a.stats.skills).toContain("Stealth +3");
    expect(a.stats.senses).toContain("darkvision 120 ft.");
    expect(a.stats.languages).toContain("understands Synthetic");
    expect(a.stats.challenge).toContain("5");
    expect(a.stats.creature_type).toBe("Large giant (synthetic folk)");
    expect(a.stats.speed).not.toContain("SKILLS");
  });

  it("separates traits from attacks and honors embedded section headers", () => {
    const a = r.adversaries[0]!;
    expect(a.traits.map((t) => t.name)).toEqual([
      "Multiattack",
      "Sun Sickness",
      "Parry",
    ]);
    expect(a.attacks.map((x) => x.name)).toEqual(["Claw"]);
    expect(a.attacks[0]!.toHit).toBe(9);
    expect(a.attacks[0]!.damage).toContain("15 (2d8 + 6)");
    expect(a.attacks[0]!.kind).toBe("melee");
    // trailing prose of the next group not absorbed
    expect(a.biography).not.toContain("nobody in particular");
    const bog = r.adversaries[1]!;
    expect(bog.biography).not.toContain("must not leak");
    expect(bog.attacks.map((x) => x.name)).toEqual(["Claws"]);
    expect(bog.traits).toHaveLength(0);
  });

  it("warns when the ability header is incomplete", () => {
    const bog = r.adversaries[1]!;
    expect(bog.scores.cha).toBeUndefined();
    expect(bog.scores.str).toBe(14);
    expect(
      bog.warnings.some((w) => w.code === "adversary.incomplete_scores"),
    ).toBe(true);
  });

  it("opts.name selects a single adversary", () => {
    const only = extractAdversaries(flow, FP, { name: "Moss Troll" });
    expect(only.adversaries).toHaveLength(1);
    expect(only.adversaries[0]!.name).toBe("Moss Troll");
  });

  it("returns a section warning when nothing matches", () => {
    const none = extractAdversaries(flow, FP, { name: "Unicorn" });
    expect(none.adversaries).toHaveLength(0);
    expect(none.warnings.some((w) => w.code === "adversary.not_found")).toBe(
      true,
    );
  });
});
