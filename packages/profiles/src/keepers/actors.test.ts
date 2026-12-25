import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { FlowBlock, FlowPage } from "../flow.js";
import { actors, __test } from "./actors.js";

const FP = "c".repeat(64);
const opts = {
  fingerprint: FP,
  bookTitle: "Keepers of the Elven Rings",
  edition: "one",
};

/* All names/content below are invented for this test file; the layout
 * patterns mirror the real Keepers flow (see PROJECT_STATUS P25.1 notes). */
const b = (
  kind: FlowBlock["kind"],
  x: number,
  y: number,
  size: number,
  text: string,
): FlowBlock => ({ kind, col: 0, y, x, size, text });

const body = (x: number, y: number, text: string): FlowBlock =>
  b("body", x, y, 8, text);

const page = (n: number, blocks: FlowBlock[]): FlowPage => ({
  page: n,
  half: 0,
  width: 306,
  height: 790,
  bodySize: 8,
  blocks,
});

const pages: FlowPage[] = [
  // standard: heading above a social-format block; interleaved prose
  page(30, [
    b("heading", 79, 600, 13, "Test Hero"),
    body(
      79,
      400,
      "Medium humanoid (Elf) A biography sentence that must not reach stats. INT 14 (+2) WIS 16 (+3) CHA 12 (+1) OCCUPATION Scout, Warden ARMOUR CLASS 14 (studded leather) HIT POINTS 22 (4d8 + 4) SPEED 30 ft. An intrusion inside the block. SENSES passive Perception 12 LANGUAGES Elvish, Westron CHALLENGE 2 (450 XP) TEST TRAIT. This hero endures. ACTIONS TEST STRIKE. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 8 (1d8 + 4) slashing damage.",
    ),
  ]),
  // heading is chapter chrome (a size-20 title echoes it): the index names the block
  page(44, [
    b("heading", 79, 700, 20, "Test Villain"),
    b("heading", 79, 650, 13, "Test Villain"),
    body(
      79,
      400,
      "Large beast (Yeth Hound) STR DEX CON INT WIS CHA 20 (+5) 12 (+1) 18 (+4) 6 (-2) 14 (+2) 8 (-1) OCCUPATION Guardian ARMOUR CLASS 16 (natural armour) HIT POINTS 100 (15d10) S AVING THROWS Str +7 SPEED 30 ft. ACTIONS MAUL. Melee Weapon Attack: +7 to hit, one target.",
    ),
  ]),
  // lead-name + orphan social row: the split heading sits in the LEFT
  // column (no block below it); the real block starts with prose naming
  // the NPC and lives in the right column.
  page(57, [
    b("heading", 79, 650, 12, "INT 18 (+4) WIS 18 (+4) CHA 20 (+5) Split Name"),
    body(
      323,
      400,
      "Split Name belongs to the royalty of the Grey Elves. OCCUPATION Ruler DISTINCTIVE FEATURES Lordly, Wary SENSES truesight 120 ft., passive Perception 20 LANGUAGES Elvish",
    ),
  ]),
  page(150, [
    b(
      "body",
      79,
      400,
      6,
      "Test Hero 26 T Test Villain 40 T Split Name 53 Forgotten Hall 30 Nenya, the Ring of Water 20 The 21",
    ),
  ]),
];

describe("keepers actors", () => {
  it("names a heading-attached social block and keeps prose out of stats", () => {
    const es = actors(pages, opts);
    const hero = es.find((e) => e.name === "Test Hero");
    expect(hero).toBeDefined();
    if (!hero || hero.kind !== "adversary") throw new Error("unreachable");
    expect(hero.scores).toMatchObject({ int: 14, wis: 16, cha: 12 });
    expect(hero.stats.occupation).toBe("Scout, Warden");
    expect(hero.stats.armour_class).toMatch(/^14/);
    expect(hero.stats.senses).toContain("passive Perception 12");
    expect(hero.attacks[0]?.name).toBe("TEST STRIKE");
    expect(hero.stats.challenge).toBe("2 (450 XP)");
    expect(hero.traits[0]?.name).toBe("TEST TRAIT");
    // prose stays in body, never inside a stats field
    const text = JSON.stringify(hero.stats);
    expect(text).not.toContain("biography sentence");
    expect(text).not.toContain("intrusion");
    expect(hero.body.map((p) => p.type)).toContain("paragraph");
    expect(JSON.stringify(hero.body)).toContain("biography sentence");
    expect(hero.provenance.pages[0]?.start).toBe(30);
  });

  it("rejects chapter-chrome headings and falls back to the index", () => {
    const es = actors(pages, opts);
    const v = es.find((e) => e.name === "Test Villain");
    expect(v).toBeDefined();
    if (!v || v.kind !== "adversary") throw new Error("unreachable");
    expect(v.scores).toMatchObject({
      str: 20,
      dex: 12,
      con: 18,
      int: 6,
      wis: 14,
      cha: 8,
    });
    expect(v.stats.occupation).toBe("Guardian");
    expect(v.stats.speed).toBe("30 ft.");
    expect(v.stats.saving_throws).toBe("Str +7");
    expect(v.attacks[0]?.name).toBe("MAUL");
    // index-only locations and items never name a block
    expect(es.some((e) => e.name.startsWith("Forgotten Hall"))).toBe(false);
    expect(es.some((e) => e.name.includes("Nenya"))).toBe(false);
    expect(es.some((e) => e.name === "The")).toBe(false);
  });

  it("names a lead-identified block and injects the orphan social row", () => {
    const es = actors(pages, opts);
    const s = es.find((e) => e.name === "Split Name");
    expect(s).toBeDefined();
    if (!s || s.kind !== "adversary") throw new Error("unreachable");
    expect(s.scores).toMatchObject({ int: 18, wis: 18, cha: 20 });
    expect(s.stats.occupation).toBe("Ruler");
    expect(JSON.stringify(s.stats)).not.toContain("royalty");
    expect(JSON.stringify(s.body)).toContain("royalty of the Grey Elves");
  });

  it("tags patron entries", () => {
    const es = actors(
      [
        page(60, [
          b("heading", 79, 600, 13, "Lady Galadriel"),
          body(
            79,
            400,
            "Medium humanoid (Elf) INT 20 (+5) WIS 20 (+5) CHA 20 (+5) OCCUPATION Ruler ARMOUR CLASS 15",
          ),
        ]),
      ],
      opts,
    );
    expect(es.map((e) => [e.name, e.tags.includes("patron")] as const)).toEqual(
      [["Lady Galadriel", true]],
    );
  });

  it("trims glued prose tails and detects tracking noise", () => {
    expect(
      __test.trimHeadingTail(
        "Zagruk, the Voice From Beyond on a staff topped with an owl skull for support.",
      ),
    ).toBe("Zagruk, the Voice From Beyond");
    expect(
      __test.trimHeadingTail("Osklhûg cover the presence of the Dragon."),
    ).toBe("Osklhûg");
    expect(__test.trimHeadingTail("Nenya, the Ring of Water")).toBe(
      "Nenya, the Ring of Water",
    );
    expect(__test.isTrackedNoise("W ay l ayers and P i l grims")).toBe(true);
    expect(__test.isTrackedNoise("Glorfindel")).toBe(false);
  });

  it("drops unnamed blocks with a warning instead of mislabelling them", () => {
    const orphan = page(90, [
      body(
        79,
        400,
        "Medium humanoid (Elf) INT 10 (+0) WIS 10 (+0) CHA 10 (+0) OCCUPATION Nobody ARMOUR CLASS 10",
      ),
    ]);
    const es = actors([orphan, ...pages], opts);
    const w = es
      .flatMap((e) => e.warnings)
      .find((x) => x.code === "adversary.not_found");
    expect(w?.message).toContain("p. 90");
  });
});

// P27.2: the golden is the CURRENT (P26.3) extraction — flow4-keepers,
// verified 0 `word - word` margin artifacts and byte-identical to the P27.1
// browser probe re-extraction. The pre-P26.3 goldens (fixed/, audit-*,
// flow2/) carried 627 margin artifacts and did not exercise the fix.
const GOLDEN = "../TomeShare-workspace/P25-keepers/flow4-keepers/flow.json";
describe("keepers actors against the real flow", () => {
  const candidates = [process.env.KEEPERS_FLOW, GOLDEN].filter(
    (p): p is string => Boolean(p),
  );
  const flowPath = candidates.find((p) => existsSync(p));
  it.skipIf(!flowPath)(
    "separates adjacent entities on the corrected (P25.0) flow",
    async () => {
      const { readFile } = await import("node:fs/promises");
      const flow = JSON.parse(await readFile(flowPath as string, "utf8")) as {
        flow: FlowPage[];
      };
      const es = actors(flow.flow, opts);
      const names = es.map((e) => e.name);
      for (const want of [
        "Celeborn",
        "Galadriel",
        "Vorag the Elf-hunter",
        "Morlhoss, the Dark Whisper",
      ])
        expect(names, `missing ${want}`).toContain(want);
      // descriptive spread headings and drifting section titles are not people
      for (const bad of [
        "The Lord and Lady of Lórien",
        "Waylayers and Pilgrims",
      ])
        expect(names, `bogus entity ${bad}`).not.toContain(bad);
      // the Orc stat table on p.67 belongs to Vorag (its traits name him),
      // not to the robber who appears on p.68 without a stat block
      const sc = (n: string) =>
        ((
          es.find((e) => e.name === n) as unknown as {
            scores: Record<string, number>;
          }
        )?.scores ?? {}) as Record<string, number>;
      expect(sc("Vorag the Elf-hunter").str).toBe(16);
      // P27.2 re-pin: the old golden interleaved Galadriel's p.58 stat
      // block into Celeborn's column, so the pair was shifted by one
      // (Celeborn carried CHA 20 / "Lordly, Wary"). Against the clean
      // extraction each entry carries its own printed block: the
      // "Lady Galadriel" heading (p.58 x79 y541) sits above the
      // INT18/WIS18/CHA20 "Lordly, Wary" block in the same column, and
      // "Lord Celeborn"'s heading column (p.58 x323) is followed by his
      // INT16/WIS20/CHA18 "Fair-spoken, Lordly" block on p.59. (The
      // live world still carries the old pairing — it predates this
      // pipeline and needs a re-import.)
      expect(sc("Celeborn").cha).toBe(18);
      expect(sc("Celeborn").wis).toBe(20);
      expect(sc("Galadriel").cha).toBe(20);
      expect(sc("Galadriel").wis).toBe(18);
    },
  );
  it.skipIf(!flowPath)(
    "names every expected figure on the real audit flow",
    async () => {
      const { readFile } = await import("node:fs/promises");
      const flow = JSON.parse(await readFile(flowPath as string, "utf8")) as {
        flow: FlowPage[];
      };
      const es = actors(flow.flow, opts);
      const names = es.map((e) => e.name);
      for (const want of [
        "Celeborn",
        "Galadriel",
        "Glorfindel",
        "Elladan",
        "Elrohir",
        "Arwen Undómiel",
        "Morlhoss, the Dark Whisper",
        "Zagruk, the Voice From Beyond",
        "Daegûr, the Shadow of Death",
        "Dorlas the Messenger",
        "Edrain, Steward of the Dwarf House",
      ])
        expect(names).toContain(want);
      // no degenerate names and no sentence-shaped names
      for (const n of names)
        expect(n.length, `degenerate name ${n}`).toBeGreaterThan(2);
      expect(
        names.some((n) => /[a-z]{4,}\s+[a-z]{4,}\s+[a-z]{4,}\s+\./.test(n)),
      ).toBe(false);
      // patrons tagged
      expect(
        es.filter((e) => e.tags.includes("patron")).length,
      ).toBeGreaterThanOrEqual(2);
      // stat integrity: most entries carry ability scores
      const scored = es.filter(
        (e) => e.kind === "adversary" && Object.keys(e.scores).length >= 3,
      ).length;
      expect(scored).toBeGreaterThanOrEqual(Math.floor(es.length * 0.8));
      // ALL-CAPS multi-word attack names survive intact
      const elladan = es.find(
        (e): e is Extract<(typeof es)[number], { kind: "adversary" }> =>
          e.kind === "adversary" && e.name === "Elladan",
      );
      const attackNames = (elladan?.attacks ?? []).map((a) => a.name);
      expect(attackNames).toContain("MAGIC GREAT BOW");
      const elladanStats = (elladan as { stats: Record<string, string> }).stats;
      expect(elladanStats["speed"]).toBe("40 ft.");
      expect(elladanStats["saving_throws"]).toContain("Con +5");
      expect((elladan?.traits ?? []).map((t) => t.name)).toContain(
        "AGAINST THE UNSEEN",
      );
      // column-interleaved prose must not bleed into stat values
      // (P27.2 re-pin — see the corrected-pair note above: Celeborn
      // carries his own p.59 block, Galadriel hers on p.58)
      const celeborn = es.find((e) => e.name === "Celeborn");
      const cstats = (celeborn as { stats: Record<string, string> }).stats;
      expect(cstats["distinctive_features"]).toBe("Fair-spoken, Lordly");
      const galadriel = es.find((e) => e.name === "Galadriel");
      const gstats = (galadriel as { stats: Record<string, string> }).stats;
      expect(gstats["distinctive_features"]).toBe("Lordly, Wary");
      const osk = es.find((e) => e.name === "Osklhûg");
      const ostats = (osk as { stats: Record<string, string> }).stats;
      expect(ostats["speed"]).toBe("40 ft., burrow 20 ft.");
      expect(ostats["saving_throws"]).toBe("Str +7, Con +7");
      expect(attackNames.some((n) => n === "IKE" || n === "BOW")).toBe(false);
    },
  );
});

/* P25.2a — P25's first real run misattributed the p.43 Elrond social
 * block to the twins, dropped score pairs whose header and values are
 * split by an interleaved biography line, and leaked biography fragments
 * into stat values. These cases pin the corrected behaviour. */
describe.skipIf(!existsSync(GOLDEN))(
  "keepers actors against the fixed flow — P25.2a corrections",
  () => {
    const flowPath = GOLDEN;
    const bodyText = (e: {
      body: Array<{
        type: string;
        text?: string;
        items?: Array<{ text: string }>;
      }>;
    }) =>
      e.body
        .map((p) =>
          p.type === "paragraph"
            ? (p.text ?? "")
            : (p.items ?? []).map((i) => i.text).join(" "),
        )
        .join(" ");
    const load = async () => {
      const { readFile } = await import("node:fs/promises");
      const flow = JSON.parse(await readFile(flowPath, "utf8")) as {
        flow: FlowPage[];
      };
      return actors(flow.flow, opts) as Array<
        Extract<ReturnType<typeof actors>[number], { kind: "adversary" }>
      >;
    };

    it("names Elrond's social block and keeps the twins' block separate", async () => {
      const es = await load();
      const byName = new Map(es.map((e) => [e.name, e]));
      const el = byName.get("Elrond Halfelven");
      expect(el).toBeDefined();
      expect(el!.scores).toMatchObject({ int: 20, wis: 18, cha: 18 });
      expect(el!.stats["occupation"]).toBe("Healer, Lore-master, Ruler");
      expect(el!.stats["skills"]).toContain("Riddle +11");
      expect(el!.provenance.pages[0]!.start).toBe(43);

      // P26: the twins print as one stat block but split into separate
      // actors (per-person SKILLS rows); shared fields stay on both.
      for (const [who, own] of [
        ["Elladan", "Bold"],
        ["Elrohir", "Eager"],
      ] as const) {
        const twin = byName.get(who);
        expect(twin).toBeDefined();
        // the p.44 block's own social fields — never Elrond's
        expect(twin!.stats["occupation"]).toBe("Scouts, Wardens");
        expect(twin!.stats["senses"]).toBe("passive Perception 18");
        expect(twin!.stats["skills"]).toContain(
          who === "Elladan" ? "Explore +8" : "Explore +5",
        );
        expect(twin!.stats["skills"]).not.toMatch(/\(/);
        expect(twin!.stats["distinctive_features"]).toContain(own);
        expect(twin!.stats["distinctive_features"]).not.toMatch(/\(/);
        expect(twin!.attacks.map((a) => a.name)).toContain("MAGIC GREAT BOW");
        expect(twin!.provenance.pages[0]!.start).toBeGreaterThanOrEqual(44);
      }
      expect(byName.get("Elladan and Elrohir")).toBeUndefined();
    });

    it("reads score pairs split by an interleaved biography line", async () => {
      const es = await load();
      const byName = new Map(es.map((e) => [e.name, e]));
      const z = byName.get("Zagruk, the Voice From Beyond");
      expect(z).toBeDefined();
      expect(z!.scores).toEqual({
        str: 12,
        dex: 14,
        con: 14,
        int: 16,
        wis: 14,
        cha: 8,
      });
      expect(z!.stats["hit_points"]).toBe("52 (8d8 + 16)");
      expect(z!.warnings).toEqual([]);
      expect(bodyText(z!)).toContain("Orcish standards");

      const o = byName.get("Osklhûg");
      expect(o).toBeDefined();
      expect(o!.scores).toEqual({
        str: 18,
        dex: 10,
        con: 18,
        int: 6,
        wis: 11,
        cha: 12,
      });
      expect(o!.stats["languages"]).toBe(
        "understands Black Speech but can't speak",
      );
      expect(o!.warnings).toEqual([]);
      // the ACTIONS block printed beside the stats block is kept with its NPC
      expect(o!.attacks.map((a) => a.name)).toEqual(
        expect.arrayContaining([
          "MULTIATTACK",
          "BITE",
          "CLAWS",
          "TAIL",
          "SMOKE BREATH",
        ]),
      );
    });

    it("keeps field values and biography fragments out of each other", async () => {
      const es = await load();
      const byName = new Map(es.map((e) => [e.name, e]));
      const c = byName.get("Círdan the Shipwright");
      expect(c).toBeDefined();
      expect(c!.stats["occupation"]).toBe("Master of the Havens");
      expect(c!.stats["skills"]).toBe(
        "Insight +17, Investigation +10, Nature +16, Old Lore +16, Perception +11, Persuasion +15",
      );

      const g = byName.get("Glorfindel");
      expect(g).toBeDefined();
      expect(g!.traits.map((t) => t.name)).toEqual(
        expect.arrayContaining([
          "FORTH TO BATTLE",
          "LIGHT OF THE BLESSED REALM",
          "MIGHT OF THE FIRSTBORN",
          "SKILL OF THE ELDAR",
        ]),
      );
      expect(g!.attacks.map((a) => a.name)).toContain("HEALING TOUCH");
      expect(g!.stats["damage_resistances"]).toBe("necrotic, psychic, radiant");
      expect(g!.stats["condition_immunities"]).toBe(
        "charmed, exhaustion, frightened",
      );
      const gbody = bodyText(g!);
      expect(gbody).not.toMatch(/STR\s+DEX/);
      expect(gbody).not.toMatch(/CON\s+INT\s+WIS/);
      expect(g!.scores).toMatchObject({
        str: 18,
        dex: 14,
        con: 14,
        int: 13,
        wis: 16,
        cha: 20,
      });

      const a = byName.get("Asfaloth");
      expect(a).toBeDefined();
      expect(a!.scores).toMatchObject({
        str: 16,
        dex: 17,
        con: 16,
        int: 6,
        wis: 15,
        cha: 15,
      });
      expect(a!.stats["languages"]).toBe(
        "understands Sindarin but can't speak",
      );
    });

    it("audits every entry: no header keys, page heads or cross-block bleed in stats fields", async () => {
      const es = await load();
      expect(es).toHaveLength(45);
      expect(es.flatMap((e) => e.warnings)).toEqual([]);
      expect(es.map((e) => e.name)).toContain("Damron the Smith");
      const KEY_HDR =
        /\b(?:STR|DEX|CON|INT|WIS|CHA)\s+(?:\d+\s*\([+−-]\d+\)\s*)+(?:STR|DEX|CON|INT|WIS|CHA)\b/;
      const PAGE_HEAD = /\s\d{1,3}\.\s*[A-Z][A-Z\s]+\s*$/;
      for (const e of es) {
        for (const [k, v] of Object.entries(e.stats)) {
          expect(`${e.name} ${k}=${v}`).not.toMatch(KEY_HDR);
          expect(`${e.name} ${k}=${v}`).not.toMatch(PAGE_HEAD);
          expect(`${e.name} ${k}=${v}`).not.toMatch(
            /Orcish standards|of the House of the Swanship/,
          );
        }
      }
    });
  },
);

describe("P26: use counters and paired stat blocks", () => {
  it("captures (N/day) use counters, keeps other parens verbatim", () => {
    const items = __test.parseItems(
      "MIGHT OF THE FIRSTBORN (1/day). Once per day, reroll a failed save. SKILL OF THE ELDAR (3/day). He has three uses. SHIELD WALL (at will). He forms a wall.",
    );
    expect(items[0]).toMatchObject({
      name: "MIGHT OF THE FIRSTBORN",
      usage: { value: 1, per: "day" },
    });
    expect(items[1]!.usage).toEqual({ value: 3, per: "day" });
    expect(items[2]!.usage).toBeUndefined();
    expect(items[2]!.text).toContain("(at will)");
  });

  it("splits a two-person stat block on its per-person SKILLS rows", () => {
    const parsed = {
      scores: {},
      stats: {
        skills:
          "(Elladan) Animal Handling +5, Explore +8 (Elrohir) Animal Handling +8, Explore +5",
        distinctive_features: "Bold (Elladan), Eager (Elrohir), Wary",
      },
      prose: [],
      traits: [],
      actions: [],
      reactions: [],
    } as never;
    const split = __test.pairedPersons(parsed, "Elladan and Elrohir");
    expect(split).toHaveLength(2);
    const names = split!.map((s) => s.name).sort();
    expect(names).toEqual(["Elladan", "Elrohir"]);
    const elladan = split!.find((s) => s.name === "Elladan")!;
    expect(elladan.skills).toBe("Animal Handling +5, Explore +8");
    expect(elladan.features).toBe("Bold, Wary");
  });

  it("never splits group blocks or unprefixed skill rows", () => {
    const g = {
      scores: {},
      stats: { skills: "Stealth +7, Perception +5" },
      prose: [],
      traits: [],
      actions: [],
      reactions: [],
    } as never;
    expect(__test.pairedPersons(g, "Dwarves of Copperhall")).toBeNull();
    expect(
      __test.pairedPersons(
        {
          ...g,
          stats: {
            skills: "(Followers) Stealth +7 (Chieftain) Perception +5",
          },
        } as never,
        "Followers of Arblaud",
      ),
    ).toBeNull();
  });
});

describe("P26.2: printed recovery lines and buried headings", () => {
  it("parses (Recharge N), (Recharge N–M) and (Recharges after a Long rest) into usage", () => {
    const items = __test.parseItems(
      "YELL OF TRIUMPH (Recharges after a Long rest) . The throng rallies, gaining d3+1 temporary hit points. SMOKE BREATH (Recharge 5–6). Exhales a 30-ft cloud. SPELL OF SLUMBER (Recharge 6). A creature falls asleep.",
    );
    expect(items.map((i) => i.name)).toEqual([
      "YELL OF TRIUMPH",
      "SMOKE BREATH",
      "SPELL OF SLUMBER",
    ]);
    expect(items[0]!.usage).toEqual({ value: 1, per: "long" });
    // The recovery tag is parsed out of the body, never left as a leading
    // "(…)" fragment (defect-audit D5).
    for (const i of items) expect(i.text).not.toMatch(/^\s*\(Recharge/i);
    expect(items[1]!.usage).toEqual({
      value: 1,
      per: "recharge",
      formula: "5",
    });
    // An unqualified "(Recharge 6)" carries its printed 6 as the formula.
    expect(items[2]!.usage).toEqual({
      value: 1,
      per: "recharge",
      formula: "6",
    });
  });

  it("detaches headings glued behind a stray fragment or the bullet dash", () => {
    const items = __test.parseItems(
      "SPEAK WITH BEASTS AND PLANTS. The Elf-maidens can communicate with beasts and plants as if they shared a language. earth UNARMOURED DEFENCE. While the Elf-maidens are wearing no armour, their AC includes their Wisdom modifier. - WALK WITHOUT SOUND OR FOOTFALL. The Elf-maidens' steps make no sound.",
    );
    expect(items.map((i) => i.name)).toEqual([
      "SPEAK WITH BEASTS AND PLANTS",
      "UNARMOURED DEFENCE",
      "WALK WITHOUT SOUND OR FOOTFALL",
    ]);
    expect(items[0]!.text).not.toMatch(/earth/);
  });
});
