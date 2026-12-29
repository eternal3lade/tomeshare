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
    ]);
    // REACTIONS items are reactions, not passive traits.
    expect(a.reactions.map((t) => t.name)).toEqual(["Parry"]);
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

  // ---------------------------------------------------------------------
  // P15 regression fixtures: verbatim block text from the real corpus
  // (extracts/p12/flow.json, pp.153/157/162/164/167).
  // ---------------------------------------------------------------------
  const rb = (
    kind: FlowBlock["kind"],
    size: number,
    text: string,
  ): FlowBlock => ({ kind, col: 0, y: 0, x: 0, size, text });

  it("recovers the Great Cave-troll across a chapter title and splits glued stats (p157)", () => {
    const res = extractAdversaries(
      [
        {
          ...flow[0]!,
          page: 157,
          blocks: [
            rb("heading", 13, "Great Cave-troll"),
            rb(
              "body",
              9,
              "Large giant STR DEX CON INT WIS 21 (+5) 8 (-1) 20 (+5) 5 (-3) 9 (-1) ARMOUR CLASS 14 (natural armour) HIT POINTS 105 (10d10 + 50) SPEED 40 ft. SAVING THROWS Str +8, Con +8 SKILLS Intimidation +4 DAMAGE RESISTANCES poison; bludgeoning, piercing, and slashing from non-magical weapons CONDITION IMMUNITIES poisoned SENSES darkvision 120 ft., passive Perception 9 LANGUAGES - CHALLENGE 6 (2,300 XP, proficiency bonus +3) HIDEOUS TOUGHNESS (Recharges after a Short or Long Rest). If the Great Cave-troll takes 14 damage or less that would reduce it to 0 hit points, it is reduced to 1 hit point instead.",
            ),
            rb("heading", 33, "trolls"),
            rb(
              "body",
              9,
              "ACTIONS MULTIATTACK. The Great Cave-troll makes two melee attacks, only one of which can be with its bite. It can use its Strike Fear instead of its bite. BITE. Melee Weapon Attack: +8 to hit, reach 5 ft., one target. Hit: 12 (2d6 + 5) piercing damage. SLAM. Melee Weapon Attack : +8 to hit, reach 10 ft., one target. Hit: 10 (2d4 + 5) bludgeoning damage. If the target is Medium or smaller, it is grappled (escape DC 16). If the target is Small or smaller, it is also restrained until this grapple ends. While grappling the target, the Great Cave-troll has advantage on attack rolls against it and cannot use this attack against other targets. STRIKE FEAR. Each non-undead creature of the Great Cave-troll’s choice that is within 60 feet of the troll and aware of it gains 2 Shadow point from Dread, resisted by a DC 16 Charisma saving throw. On a failed save, a target becomes frightened for 1 minute. If the save fails by 5 or more, the target gains 3 Shadow points instead of 2 and is also stunned while frightened. A creature can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success. If a creature’s saving throw is successful or the effect ends for it, the creature is immune to the troll’s Strike Fear for the next 24 hours.",
            ),
            rb(
              "body",
              9,
              "CHA Feared by its own handlers, a Great Cave-troll is sent by Orcs 7 (-2) to smash the defences and the morale of the foes they fear the most.",
            ),
          ],
        },
      ],
      FP,
      {},
    );
    expect(res.stats.adversaries).toBe(1);
    const a = res.adversaries[0]!;
    // Each stat field holds only its own value: no glued next-labels.
    expect(a.stats).toMatchObject({
      armor_class: "14 (natural armour)",
      hit_points: "105 (10d10 + 50)",
      speed: "40 ft.",
      saving_throws: "Str +8, Con +8",
      skills: "Intimidation +4",
      damage_resistances:
        "poison; bludgeoning, piercing, and slashing from non-magical weapons",
      condition_immunities: "poisoned",
      senses: "darkvision 120 ft., passive Perception 9",
      challenge: "6 (2,300 XP, proficiency bonus +3)",
      challenge_rating: "6",
      proficiency_bonus: "3",
    });
    // The header row lacks the CHA column; its value is printed inside the
    // flavor block — recovered without an incomplete-scores warning.
    expect(a.scores).toEqual({
      str: 21,
      dex: 8,
      con: 20,
      int: 5,
      wis: 9,
      cha: 7,
    });
    expect(a.warnings).toEqual([]);
    // The "trolls" running chapter title must not stop the block before the
    // ACTIONS column resumes on the next page.
    expect(a.traits.map((t) => t.name)).toEqual([
      expect.stringMatching(/Hideous Toughness/i),
      expect.stringMatching(/Multiattack/i),
      expect.stringMatching(/Strike Fear/i),
    ]);
    const bite = a.attacks.find((x) => x.name === "Bite")!;
    expect(a.attacks.map((x) => x.name)).toEqual(["Bite", "Slam"]);
    expect(bite.toHit).toBe(8);
    expect(bite.damage).toContain("12 (2d6 + 5) piercing damage");
    expect(bite.kind).toBe("melee");
  });

  it("recovers CHA printed mid-prose and keeps attack text clean (Marsh-dwellers, p162)", () => {
    const res = extractAdversaries(
      [
        {
          ...flow[0]!,
          page: 162,
          blocks: [
            rb("heading", 13, "Marsh-dwellers"),
            rb(
              "body",
              9,
              "Medium undead STR DEX CON INT WIS 13 (+1) 15 (+2) 12 (+1) 7 (-2) 10 (+0) ARMOUR CLASS 12 HIT POINTS 22 (4d8 + 4) SPEED 30 ft. SKILLS Intimidation +0, Stealth +4 DAMAGE RESISTANCES necrotic DAMAGE IMMUNITIES poison CONDITION IMMUNITIES charmed, exhaustion, poisoned SENSES darkvision 60 ft., passive Perception 10 LANGUAGES Westron CHALLENGE 1/2 (100 XP, proficiency bonus +2) DEATHLESS. If damage reduces the Marsh-dweller to 0 hit points, it must make a Constitution saving throw with a DC of 5 + the damage taken, unless the damage is radiant, from a critical hit, or from a weapon enchanted with spells for the Bane of the Undead. On a success, the Marsh-dweller drops to 1 hit point instead. SUNLIGHT SENSITIVITY. While in sunlight, the Marshdweller has disadvantage on attack rolls, as well as on Wisdom (Perception) checks that rely on sight.",
            ),
            rb(
              "body",
              9,
              "ACTIONS MULTIATTACK. The Marsh-dweller makes two attacks: one with its bite and one with its claws. BITE. Melee Weapon Attack : +4 to hit, reach 5 ft., one CHA target. Hit: 5 (1d6 + 2) piercing damage. 6 (-2) CLAWS. Melee Weapon Attack : +4 to hit, reach 5 ft., one target. Hit: 4 (1d4 + 2) slashing damage. If the target is Medium or smaller, it is grappled (escape DC 11) and the Marsh-dweller cannot use its claws on another target.",
            ),
          ],
        },
      ],
      FP,
      {},
    );
    expect(res.stats.adversaries).toBe(1);
    const a = res.adversaries[0]!;
    // The stray CHA cell from the adjacent column is picked up for scores
    // but must not contaminate item text.
    expect(a.scores).toEqual({
      str: 13,
      dex: 15,
      con: 12,
      int: 7,
      wis: 10,
      cha: 6,
    });
    expect(a.warnings).toEqual([]);
    expect(a.stats).toMatchObject({
      armor_class: "12",
      hit_points: "22 (4d8 + 4)",
      speed: "30 ft.",
      skills: "Intimidation +0, Stealth +4",
      damage_resistances: "necrotic",
      damage_immunities: "poison",
      condition_immunities: "charmed, exhaustion, poisoned",
      languages: "Westron",
      challenge: "1/2 (100 XP, proficiency bonus +2)",
      challenge_rating: "1/2",
      proficiency_bonus: "2",
    });
    expect(a.traits.map((t) => t.name)).toEqual([
      expect.stringMatching(/Deathless/i),
      expect.stringMatching(/Sunlight Sensitivity/i),
      expect.stringMatching(/Multiattack/i),
    ]);
    expect(a.attacks.map((x) => x.name)).toEqual(["Bite", "Claws"]);
    const bite = a.attacks.find((x) => x.name === "Bite")!;
    expect(bite.text).not.toMatch(/CHA/);
    expect(bite.text).toContain("one target");
    expect(bite.damage).toContain("5 (1d6 + 2) piercing damage");
    expect(a.attacks.find((x) => x.name === "Claws")!.damage).toContain(
      "4 (1d4 + 2) slashing damage",
    );
  });

  it("starts a stat block at a size-13 subhead and keeps chapter titles out (Wild Wolf, p164)", () => {
    const res = extractAdversaries(
      [
        {
          ...flow[0]!,
          page: 164,
          blocks: [
            rb("subhead", 13, "Wild Wolf"),
            rb(
              "body",
              9,
              "Medium beast STR DEX CON INT WIS CHA 14 (+2) 14 (+2) 12 (+1) 5 (-3) 12 (+1)",
            ),
            rb(
              "small",
              8,
              "7 (-2) ARMOUR CLASS 12 HIT POINTS 13 (2d8 + 4) SPEED 50 ft. SKILLS Perception +5, Stealth +4 SENSES passive Perception 15 LANGUAGES - CHALLENGE 1/2 (100 XP, proficiency bonus +2)",
            ),
            rb("heading", 33, "wolves of the wild"),
            rb(
              "small",
              8,
              "FEAR OF FIRE. If a Wild Wolf takes fire damage, it must succeed on a DC 13 Wisdom saving throw or become frightened for one minute. A Wild Wolf can repeat the saving throw at the end of each of its turns, with advantage if fire is not within 60 feet of it, ending the effect on itself on a success. If a Wild Wolf’s saving throw is successful or the effect ends for it, it is immune to the Fear of Fire for the next 24 hours. The DC increases by 1 for each time a Wild Wolf fails its saving throw in a single day. Whenever it faces fire again it must roll a Charisma (Intimidation) check (DC 10 + damage taken) or suffer the effects of a failed save. KEEN HEARING AND SMELL. The Wild Wolf has advantage on Wisdom (Perception) checks that rely on hearing or smell. PACK TACTICS. The Wild Wolf has advantage on an attack roll against a creature if at least one of the wolf’s allies is within 5 feet of the creature and the ally isn’t incapacitated.",
            ),
            rb("body", 9, "ACTIONS"),
            rb(
              "small",
              8,
              "BITE. Melee Weapon Attack : +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) piercing damage.",
            ),
            rb(
              "body",
              8.5,
              "The average Warg, a Wild Wolf is slightly larger than the common Wolf, though they are not always so large. Cunning hunters of the wild and the mountains, they are strong and resilient, capable of tracking their prey for miles around.",
            ),
            rb("body", 9, "CHA 7 (-2)"),
          ],
        },
      ],
      FP,
      {},
    );
    expect(res.stats.adversaries).toBe(1);
    const a = res.adversaries[0]!;
    expect(a.name).toBe("Wild Wolf");
    expect(a.scores).toEqual({
      str: 14,
      dex: 14,
      con: 12,
      int: 5,
      wis: 12,
      cha: 7,
    });
    expect(a.warnings).toEqual([]);
    expect(a.stats).toMatchObject({
      armor_class: "12",
      hit_points: "13 (2d8 + 4)",
      speed: "50 ft.",
      challenge_rating: "1/2",
    });
    expect(a.traits.map((t) => t.name)).toEqual([
      expect.stringMatching(/Fear of Fire/i),
      expect.stringMatching(/Keen Hearing and Smell/i),
      expect.stringMatching(/Pack Tactics/i),
    ]);
    expect(a.attacks.map((x) => x.name)).toEqual(["Bite"]);
    expect(a.attacks[0]!.toHit).toBe(4);
    expect(a.attacks[0]!.damage).toContain("7 (2d4 + 2) piercing damage");
    // The standalone "CHA 7 (-2)" flavor line never becomes an item.
    expect(
      [a.traits, a.reactions, a.attacks].flat().map((x) => x.name),
    ).not.toContain("Cha");
  });

  it("captures REACTIONS as reactions, not traits or attacks (Great Orc Chief, p153)", () => {
    const res = extractAdversaries(
      [
        {
          ...flow[0]!,
          page: 153,
          blocks: [
            rb("heading", 13, "Great Orc Chief"),
            rb(
              "body",
              9,
              "Medium humanoid (Orc) STR DEX CON INT WIS 18 (+4) 12 (+1) 18 (+4) 10 (+0) 12 (+1) ARMOUR CLASS 18 (heavy orc-mail, shield) HIT POINTS 105 (14d8 + 42) SPEED 30 ft.",
            ),
            rb("heading", 33, "orcs"),
            rb(
              "body",
              8,
              "SKILLS Insight +3, Intimidation +5 SENSES darkvision 60 ft., passive Perception 11 LANGUAGES Black Speech, Common, Westron CHALLENGE 4(1,100 XP, proficiency bonus +2) AGGRESSIVE. As a bonus action, the Great Orc can take the Dash action. HORRIBLE STRENGTH. The Great Orc deals an extra 7 (2d6) damage when it hits with a weapon attack. SUNLIGHT SENSITIVITY. While in sunlight, the Great Orc has disadvantage on attack rolls, as well as on Wisdom (Perception) checks that rely on sight. ACTIONS 16 (+3) MULTIATTACK. The Great Orc makes two heavy scimitar attacks. HEAVY SCIMITAR. Melee Weapon Attack : +7 to hit, reach 5 ft., one target. Hit: 6 (1d6 + 4) slashing plus 7 (2d6) Horrible Strength damage. SPEAR. Melee or Ranged Weapon Attack : +7 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 7 (1d6 + 4) piercing damage plus 7 (2d6) Horrible Strength damage. SHIELD BASH. Melee Weapon Attack : +6 to hit, reach 5 ft., one creature. Hit: 3 (1d3 + 3) bludgeoning damage. If the target is Large or smaller, it must succeed on a DC 15 Strength saving throw or be knocked prone. YELL OF TRIUMPH (Recharge 5-6). If at least one Player-hero is reduced to 0 hit points by the Great Orc, the Orc can use a bonus action to gain the effect of a Heroic Fortune and all other Great Orcs within 30 feet that can hear him gain a temporary +2 bonus to attack rolls until the end of the scene. REACTIONS PARRY. The Great Orc adds 3 to his Armor Class against one attack made against him that he can see. Reducing the damage to 0, or below 11, is enough to interrupt the attack. To interrupt a spell, he must still be able to act normally. REDIRECT ATTACK. When hit by a melee attack, he can use his reaction to choose another creature (either ally or foe) within 5 feet of him to swap places with him, then the attacker can immediately repeat the attack against a new target. If the attacker decides not to repeat the attack or if the attack misses, nothing happens. If the attack hits, the new target suffers the results, while the original target (the Great Orc) is completely unaffected. On a critical hit, the attacker has to roll the damage once as normal, then the original target takes half of it (rounded up), while the new target takes half of it (rounded down). When this occurs, the Great Orc and the chosen target swap places, CHA and the chosen Orc becomes the target instead. 16 (+3) Great Orcs are often encountered as leaders and chieftains of their weaker-blooded relatives.",
            ),
          ],
        },
      ],
      FP,
      {},
    );
    expect(res.stats.adversaries).toBe(1);
    const a = res.adversaries[0]!;
    expect(a.scores).toEqual({
      str: 18,
      dex: 12,
      con: 18,
      int: 10,
      wis: 12,
      cha: 16,
    });
    expect(a.warnings).toEqual([]);
    expect(a.stats).toMatchObject({
      skills: "Insight +3, Intimidation +5",
      challenge_rating: "4",
      proficiency_bonus: "2",
    });
    expect(a.attacks.map((x) => x.name)).toEqual([
      "Heavy Scimitar",
      "Spear",
      "Shield Bash",
    ]);
    expect(
      a.traits.map((t) => t.name).filter((n) => n.includes("Parry")),
    ).toEqual([]);
    expect(a.traits.map((t) => t.name)).toEqual([
      expect.stringMatching(/Aggressive/i),
      expect.stringMatching(/Horrible Strength/i),
      expect.stringMatching(/Sunlight Sensitivity/i),
      expect.stringMatching(/Multiattack/i),
      expect.stringMatching(/Yell of Triumph/i),
    ]);
    expect(a.reactions.map((t) => t.name)).toEqual([
      "Parry",
      "Redirect Attack",
    ]);
  });

  it("keeps deferred table values honest for the Nameless Thing (p167)", () => {
    const res = extractAdversaries(
      [
        {
          ...flow[0]!,
          page: 167,
          blocks: [
            rb("subhead", 13, "Nameless Thing"),
            rb(
              "body",
              9,
              "Huge or Gargantuan monstrosity (see Table 06) STR DEX CON INT WIS CHA Table 06 Table 06 Table 06 1 (-5) 7 (-2) 3 (-4)",
            ),
            rb(
              "small",
              8,
              "ARMOUR CLASS See Table 06 HIT POINTS See Table 06 SPEED 20 ft., burrow 10 ft., climb 20 ft., swim 20 ft. SKILLS Stealth (proficiency bonus + Dexterity modifier) CONDITION IMMUNITIES charmed, exhaustion, frightened, paralysed, petrified, poisoned SENSES blindsight 120 ft., passive Perception 8 LANGUAGES - CHALLENGE See Table 06 AMPHIBIOUS. The Nameless Thing can breathe air and water. SUNLIGHT SENSITIVITY. While in sunlight, the Nameless Thing has disadvantage on attack rolls, as well as on Wisdom (Perception) checks that rely on sight.",
            ),
          ],
        },
      ],
      FP,
      {},
    );
    expect(res.stats.adversaries).toBe(1);
    const a = res.adversaries[0]!;
    expect(a.name).toBe("Nameless Thing");
    // Table-deferred cells leave scores undefined and warn, never guess.
    expect(a.scores).toEqual({ int: 1, wis: 7, cha: 3 });
    expect(a.scores.str).toBeUndefined();
    expect(
      a.warnings.find((w) => w.code === "adversary.incomplete_scores"),
    ).toBeDefined();
    expect(a.stats).toMatchObject({
      speed: "20 ft., burrow 10 ft., climb 20 ft., swim 20 ft.",
      condition_immunities:
        "charmed, exhaustion, frightened, paralysed, petrified, poisoned",
      senses: "blindsight 120 ft., passive Perception 8",
      challenge: "See Table 06",
    });
    expect(a.stats.challenge_rating).toBeUndefined();
    expect(a.traits.map((t) => t.name)).toEqual([
      expect.stringMatching(/Amphibious/i),
      expect.stringMatching(/Sunlight Sensitivity/i),
    ]);
    // Attacks come from Table 07 — there is nothing in this stat block.
    expect(a.attacks).toEqual([]);
  });
});

describe("extractAdversaries biography separation", () => {
  const mkFlow = (extraFlavor: boolean): FlowPage[] => [
    {
      page: 150,
      half: 0,
      width: 306,
      height: 790,
      bodySize: 8,
      blocks: [
        b("heading", 0, 700, 13, "Fen Raider"),
        b("small", 0, 686, 8, "Medium humanoid (synthetic folk)"),
        b(
          "body",
          0,
          672,
          9,
          "STR DEX CON INT WIS CHA 14 (+2) 11 (+0) 12 (+1) 9 (-1) 11 (+0) 9 (-1)ARMOUR CLASS 14 (hide armour, shield)HIT POINTS 16 (3d8 + 3)SPEED 30 ft.LANGUAGES Synthetic, CommonCHALLENGE 1/4 (50 XP, proficiency bonus +2)RECKLESS HATRED. At the start of its turn, the Fen Raider can gain advantage on all melee weapon attack rolls during that turn.",
        ),
        b(
          "body",
          0,
          650,
          9,
          "ACTIONSSPEAR. Melee or Ranged Weapon Attack : +4 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 5 (1d6 + 2) piercing damage, or 6 (1d8 + 2) piercing damage if used with two hands to make a melee attack." +
            (extraFlavor
              ? " A Fen Raider may be a riverland outlaw, a reaver-lord uniting fractious hamlets, or just a particularly vicious brigand."
              : ""),
        ),
        ...(extraFlavor
          ? [
              b(
                "body",
                0,
                420,
                8.5,
                "When a particularly bitter spring has passed, folk from the fens may assemble war parties and look for some isolated homestead to plunder, before retreating just as quickly back into the mists.",
              ),
            ]
          : []),
        b("subhead", 0, 380, 12, "other folk"),
      ],
    },
  ];

  it("captures a printed flavor paragraph as biography, not item text", () => {
    const res = extractAdversaries(mkFlow(false), FP, {});
    const a = res.adversaries.find((x) => x.name === "Fen Raider")!;
    expect(a.biography).toBe("");
    expect(a.attacks[0]!.text).not.toContain("riverland outlaw");
  });

  it("splits glued trailing flavor out of the last attack into biography", () => {
    const res = extractAdversaries(mkFlow(true), FP, {});
    const a = res.adversaries.find((x) => x.name === "Fen Raider")!;
    expect(a.attacks[0]!.text).toContain("two hands to make a melee attack.");
    expect(a.attacks[0]!.text).not.toContain("riverland outlaw");
    expect(a.biography).toContain("riverland outlaw");
  });

  it("merges block-level flavor and peeled glue into the biography", () => {
    const res = extractAdversaries(mkFlow(true), FP, {});
    const a = res.adversaries.find((x) => x.name === "Fen Raider")!;
    expect(a.biography).toContain("bitter spring");
    expect(a.biography).toContain("riverland outlaw");
    expect(a.stats["languages"]).toBe("Synthetic, Common");
  });
});

describe("extractAdversaries — sample-NPC boxes (Bree-land social shape)", () => {
  // Mirrors the printed Bree example boxes (e.g. "Adelard Took", p191):
  // name subhead, then a size-9 anchor carrying only INT/WIS/CHA, then the
  // sz8 field block (OCCUPATION … TOOL PROFICIENCIES … LANGUAGES), then a
  // biography paragraph printing at body size (kind "small").
  const sampleBlocks = [
    b("subhead", 0, 700, 13, "Adelard Took"),
    b(
      "body",
      0,
      686,
      9,
      "Medium humanoid (Hobbit) INT WIS CHA 10 (+0) 10 (+0) 14 (+2)",
    ),
    b(
      "body",
      0,
      672,
      8,
      "OCCUPATION Champion Smoker DISTINCTIVE FEATURES Bold, Honourable TOOL PROFICIENCIES Pipes +6 SENSES passive Perception 10 LANGUAGES Westron",
    ),
    b(
      "small",
      0,
      660,
      8,
      "A young, vigorous Hobbit, Adelard loves blowing smoke rings above everything else. He was inspired by Balin, son of Fundin, who he met at Bag End.",
    ),
    b("subhead", 0, 640, 12, "the archet"),
  ];

  it("emits social sample NPCs with trio scores, occupation, tools and biography", () => {
    const res = extractAdversaries(
      [{ ...flow[0]!, blocks: sampleBlocks }],
      FP,
      {},
    );
    const a = res.adversaries.find((x) => x.name === "Adelard Took")!;
    expect(a).toBeTruthy();
    expect(a.scores).toEqual({ int: 10, wis: 10, cha: 14 });
    expect(a.stats["occupation"]).toBe("Champion Smoker");
    expect(a.stats["distinctive_features"]).toBe("Bold, Honourable");
    expect(a.stats["tools"]).toBe("Pipes +6");
    expect(a.stats["senses"]).toBe("passive Perception 10");
    expect(a.stats["languages"]).toBe("Westron");
    expect(a.stats["creature_type"]).toBe("Medium humanoid (Hobbit)");
    expect(a.traits).toEqual([]);
    expect(a.attacks).toEqual([]);
    expect(a.reactions).toEqual([]);
    expect(a.biography).toContain("smoke rings");
    expect(a.warnings).toEqual([]);
  });

  it("refuses the social trio outside an OCCUPATION/DISTINCTIVE box", () => {
    const blocks = sampleBlocks
      .filter((x) => !x.text.includes("OCCUPATION"))
      .slice(0, 4);
    const res = extractAdversaries([{ ...flow[0]!, blocks }], FP, {});
    expect(
      res.adversaries.find((x) => x.name === "Adelard Took"),
    ).toBeUndefined();
  });
});
