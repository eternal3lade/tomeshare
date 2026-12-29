import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ContentEntry } from "@tomeshare/schema";
import type { Flow, FlowBlock, FlowPage } from "../flow.js";
import { actors, __test } from "./actors.js";

const FP = "e".repeat(64);
const opts = {
  fingerprint: FP,
  bookTitle: "Ruins of Eriador",
  edition: "first",
};

/* Names/values in the synthetic tests below are invented for this file; the
 * layout patterns mirror the real Ruins of Eriador flow (edge cases (a)–(l)
 * of P32-eriador/inventory/INVENTORY.md). The golden suite at the bottom
 * runs against the real flow and pins the printed values we verified there. */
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

const adv = (e: ContentEntry) =>
  e as unknown as {
    name: string;
    body: { text: string }[];
    scores: Record<string, number>;
    stats: Record<string, string>;
    traits: {
      name: string;
      usage?: { value: number; per: string; formula?: string };
    }[];
    attacks: {
      name: string;
      toHit?: string;
      damage?: string;
      usage?: { value: number; per: string };
    }[];
    activities: { name: string; usage?: { value: number; per: string } }[];
    reactions: { name: string; usage?: { value: number; per: string } }[];
    links?: { role: string; name: string; note?: string }[];
    provenance: { pages: { start: number }[] };
    warnings: { code: string }[];
  };

describe("eriador actors grammar", () => {
  it("parses every printed use-counter wording", () => {
    expect(__test.parseUsage("(3/day)")).toEqual({ value: 3, per: "day" });
    expect(__test.parseUsage("(1/scene)")).toEqual({ value: 1, per: "scene" });
    expect(__test.parseUsage("(Recharge 5–6)")).toEqual({
      value: 1,
      per: "recharge",
      formula: "5",
    });
    expect(__test.parseUsage("(Recharges after a Long rest)")).toEqual({
      value: 1,
      per: "long",
    });
    expect(__test.parseUsage("(Recharges after a Short or Long Rest)")).toEqual(
      { value: 1, per: "short" },
    );
  });

  it("keeps qualifier parens in the name and takes the use-counter as usage", () => {
    const items = __test.parseItems(
      "HATRED (HOBBITS) (Recharges after a Short or Long Rest). As a bonus action, X rages. YELL OF TRIUMPH (Recharges after a Short or Long Rest). Each creature gains advantage.",
    );
    expect(items.map((i) => i.name)).toEqual([
      "HATRED (HOBBITS)",
      "YELL OF TRIUMPH",
    ]);
    expect(items[0]?.usage).toEqual({ value: 1, per: "short" });
    expect(items[1]?.usage).toEqual({ value: 1, per: "short" });
  });

  it("infers unlabelled defensive traits between CHALLENGE and ACTIONS", () => {
    const p = __test.parseStatBlock(
      "Medium undead STR DEX CON INT WIS CHA 6 (−2) 14 (+2) 14 (+2) 10 (+0) 12 (+1) 14 (+2) ARMOUR CLASS 13 HIT POINTS 22 (3d8 + 9) SPEED 20 ft. LANGUAGES Westron CHALLENGE 1 (200 XP, proficiency bonus +2) DEATHLESS. If damage reduces it to 0 hit points, it persists. SUNLIGHT SENSITIVITY. While in sunlight it squints. ACTIONS MULTIATTACK. It makes two attacks. CLAWS. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 4 (1d6 + 1) slashing damage.",
    );
    expect(p.traits.map((t) => t.name)).toEqual([
      "DEATHLESS",
      "SUNLIGHT SENSITIVITY",
    ]);
    expect(p.actions.map((a) => a.name)).toEqual(["MULTIATTACK", "CLAWS"]);
    expect(
      __test.classifyActions(p.actions).attacks.map((a) => a.name),
    ).toEqual(["CLAWS"]);
    expect(
      __test.classifyActions(p.actions).activities.map((a) => a.name),
    ).toEqual(["MULTIATTACK"]);
  });

  it("normalises letter-spaced labels (S KILLS, S AVING THROWS)", () => {
    const p = __test.parseStatBlock(
      "Medium humanoid (Man) INT 9 (−1) WIS 16 (+3) CHA 10 (+0) OCCUPATION Copyist S KILLS Investigation +1 S AVING THROWS Int +2 LANGUAGES Westron",
    );
    expect(p.stats["skills"]).toBe("Investigation +1");
    expect(p.stats["saving_throws"]).toBe("Int +2");
  });

  it("does not require a word boundary before the size word (p.34 fused anchor)", () => {
    const p = __test.parseStatBlock(
      "woven cloak for some underMedium humanoid (Man) water giant. The Hungry One hides in the waters. INT 10 (+0) WIS 12 (+1) CHA 10 (+0) OCCUPATION Mistress of Hynda’s House folk make offerings S KILLS Hunting +3, Insight +3, Nature +4 Hungry One lurks. SENSES passive Perception 11 LANGUAGES Westron the Fisher-folk; they call this madness.",
    );
    expect(p.scores).toEqual({ int: 10, wis: 12, cha: 10 });
    expect(p.stats["occupation"]).toBe("Mistress of Hynda's House");
    expect(p.stats["skills"]).toBe("Hunting +3, Insight +3, Nature +4");
    expect(p.stats["languages"]).toBe("Westron");
    expect(JSON.stringify(p.stats)).not.toContain("water giant");
    expect(p.prose.join(" ")).toContain("water giant");
    // labels glued with NO separator (FisherOCCUPATION) split too
    const glued = __test.parseStatBlock(
      "Medium humanoid (Man) INT 9 (−1) WIS 12 (+1) CHA 10 (+0) the FisherOCCUPATION Mistress of Examples folk make offerings SENSES passive Perception 11 LANGUAGES Westron the Fisher-folk; they call this madness.",
    );
    expect(glued.stats["occupation"]).toBe("Mistress of Examples");
    expect(glued.stats["languages"]).toBe("Westron");
  });

  it("drops an orphaned leading CHA cell from the glued block (p.117)", () => {
    const p = __test.parseStatBlock(
      "CHA Medium undead 18 (+4) STR DEX CON INT WIS CHA 13 (+1) 6 (−2) 16 (+3) 3 (−4) 6 (−2) 5 (−3) ARMOUR CLASS 8 HIT POINTS 22 (3d8 + 9) SPEED 20 ft. CHALLENGE 1/4 (50 XP, proficiency bonus +2) ACTIONS CLAWS. Melee Weapon Attack: +3 to hit, one target. Hit: 4 (1d6 + 1) slashing damage.",
    );
    expect(p.scores).toEqual({
      str: 13,
      dex: 6,
      con: 16,
      int: 3,
      wis: 6,
      cha: 5, // never the orphaned 18
    });
    expect(p.stats["armour_class"]).toBe("8");
    expect(p.stats["challenge_rating"]).toBe("1/4");
  });

  it("splits REACTIONS out of ACTIONS", () => {
    const p = __test.parseStatBlock(
      "Medium humanoid (Orc) STR DEX CON INT WIS CHA 16 (+3) 14 (+2) 14 (+2) 10 (+0) 10 (+0) 14 (+2) CHALLENGE 3 (700 XP, proficiency bonus +2) ACTIONS ORC-AXE. Melee Weapon Attack: +5 to hit, one target. Hit: 7 (1d8 + 3) slashing damage. REACTIONS PARRY. Adds 2 to its AC against one melee attack.",
    );
    expect(p.actions.map((a) => a.name)).toEqual(["ORC-AXE"]);
    expect(p.reactions.map((r) => r.name)).toEqual(["PARRY"]);
  });

  it("merges split-pair headings and ignores display-type chapter initials", () => {
    const entries = actors(
      [
        page(100, [
          b("heading", 74, 700, 16, "S"),
          b("heading", 86, 700, 24, "wanfleet"),
          b("heading", 79, 600, 13, "Hugh Example,"),
          b("heading", 79, 588, 13, "Master of Town"),
          body(
            79,
            400,
            "Medium humanoid (Man) INT 9 (−1) WIS 10 (+0) CHA 8 (−1) OCCUPATION Mayor LANGUAGES Westron",
          ),
        ]),
      ],
      opts,
    );
    expect(entries.map((e) => e.name)).toEqual([
      "Hugh Example, Master of Town",
    ]);
  });

  it("emits a delegation entry: biography, occupation, features, relationship — no invented numbers", () => {
    const entries = actors(
      [
        page(20, [
          b("heading", 323, 373, 13, "Gwilleth the Scout"),
          body(
            323,
            300,
            "Gwilleth is a scout of the Company of the Ring who works in the shadows.",
          ),
          body(
            323,
            257,
            "Medium humanoid (Man) OCCUPATION Brigand, Spy DISTINCTIVE FEATURES Secretive, Wary Use the same stats as Arin and Beinion found on page 182 of The Lord of the Rings Roleplaying.",
          ),
        ]),
      ],
      opts,
    );
    expect(entries).toHaveLength(1);
    const g = adv(entries[0]!);
    expect(g.name).toBe("Gwilleth the Scout");
    expect(g.scores).toEqual({}); // never invented
    expect(g.stats["occupation"]).toBe("Brigand, Spy");
    expect(g.stats["distinctive_features"]).toBe("Secretive, Wary");
    expect(g.body.map((p) => p.text).join(" ")).toContain(
      "scout of the Company",
    );
    expect(g.links?.[0]?.role).toBe("stats-delegation");
    expect(g.links?.[0]?.name).toBe("Arin and Beinion");
    expect(g.links?.[0]?.note).toContain("page 182");
    expect(g.warnings).toEqual([]);
  });

  it("parses a social-only block end to end (edge case c)", () => {
    const entries = actors(
      [
        page(15, [
          b("heading", 79, 457, 13, "Agna the Librarian"),
          body(
            79,
            197,
            "Medium humanoid (Man) INT 9 (−1) WIS 16 (+3) CHA 10 (+0) OCCUPATION Copyist DISTINCTIVE FEATURES Wary S KILLS Investigation +1, Old Lore +1 TOOLS Calligrapher’s supplies +7 SENSES passive Perception 13 LANGUAGES Westron",
          ),
        ]),
      ],
      opts,
    );
    expect(entries).toHaveLength(1);
    const a = adv(entries[0]!);
    expect(a.name).toBe("Agna the Librarian");
    expect(a.scores).toEqual({ int: 9, wis: 16, cha: 10 });
    expect(a.stats["occupation"]).toBe("Copyist");
    expect(a.stats["distinctive_features"]).toBe("Wary");
    expect(a.stats["skills"]).toBe("Investigation +1, Old Lore +1");
    expect(a.stats["tools"]).toBe("Calligrapher's supplies +7");
    expect(a.stats["senses"]).toBe("passive Perception 13");
    expect(a.stats["languages"]).toBe("Westron");
    expect(a.stats["armour_class"]).toBeUndefined();
    expect(a.stats["challenge_rating"]).toBeUndefined();
  });
});

const GOLDEN = "../TomeShare-workspace/P32-eriador/flow.json";

/** The COMPLETE derived-inventory denominator: every printed stat-block name
 * from P32-eriador/inventory/eriador-derived-inventory.json, verbatim. */
const INVENTORY_NAMES = [
  "Agna the Librarian",
  "Milton the Brewer",
  "Jan the Frog",
  "Roper Grey",
  "Amelia Kern, Burglar and Treasure Hunter",
  "Gurnow, Captain of the Haven",
  "Lady Stock",
  "Tharnow, son of Gurnow",
  "Gwilleth the Scout",
  "Tom Brass, Watch Lieutenant",
  "Hugh Blackbriar, Master of Swantown",
  "Mother Wendreth, Wise-woman",
  "Lord Mjolin, Master of Harmelt",
  "Hjolin, Dwarven Lore-master",
  "Hynda Greengrass",
  "Zoril",
  "Usapthon",
  "Captain Nerek",
  "The Lord of the Lash",
  "Black Númenórean Spies",
  "Corsairs of Umbar",
  "Black Númenórean Soldiers",
  "Arcinyas the Healer",
  "Frecana, the Dunlending Princess",
  "Drustan the Mercenary",
  "Ivoch the Legless",
  "Tembur, the Forgoil-Bane",
  "Eater of Ghosts",
  "The Beast, Terror of Angmar",
  "Snow-wights",
  "Braswen the Custodian",
  "Woleth of Orthanc",
  "Edris of Lindon",
  "Tree-folk Warriors",
  "Thunir Blood-drinker",
  "Celerwen, Daughter of Celegond",
  "The Doom of Nenuial, Lake Monster",
  "Brethil",
  "Sulrien",
  "Randur",
  "Aranwe",
  "Guardians of the Grove",
  "Herunen",
  "Queen Nimue",
  "Johan Fleet",
  "Haldane",
  "Hurin Doorward",
  "Enfys the Fisher",
  "Falmir Fairbairns",
  "Alis the Singer",
  "Nalien of Lindon",
  "Drameth the Houseless",
  "Hill-troll Marauder",
  "The Ghost Bird",
  "Marsh-snakes",
  "The Evil in the Shadows",
  "Forgotten Dead",
  "Radgul, the Orc-chieftain",
  "Balder the Boatman",
  "Hildilid the River-hag",
  "Giant Spider",
  "Dolomedia, the Monstrous Water Spider",
  "Gnarsh, the Orc-wraith",
  "Arasil",
];

const candidates = [process.env["ERIADOR_FLOW"], GOLDEN].filter(
  (p): p is string => Boolean(p),
);
const flowPath = candidates.find((p) => existsSync(p));
const loadFlow = (): Flow | null =>
  flowPath ? (JSON.parse(readFileSync(flowPath, "utf8")) as Flow) : null;

describe.skipIf(!flowPath)("eriador actors against the real flow", () => {
  const flow = loadFlow()!;
  const entries = actors(flow, opts);
  const byName = new Map(entries.map((e) => [e.name, adv(e)]));
  const get = (n: string) => {
    const e = byName.get(n);
    if (!e) throw new Error(`entry not emitted: ${n}`);
    return e;
  };

  it("covers the inventory denominator exactly: 64 blocks, no invented ones", () => {
    const names = entries.map((e) => e.name);
    expect(names).toHaveLength(64);
    expect(new Set(names).size).toBe(64);
    expect([...names].sort()).toEqual([...INVENTORY_NAMES].sort());
    // the index (P3 fallback resolver) never wins: the printed heading does
    expect(names).not.toContain("Ivoch the Boneless");
    // chapter display names are never stat names
    for (const chapter of ["Swanfleet", "Weathertop", "Mount Gram"])
      expect(names).not.toContain(chapter);
  });

  it("drops no block with a not_found warning", () => {
    const dropped = entries.filter((e) =>
      e.warnings.some((w) => w.code === "adversary.not_found"),
    );
    expect(dropped).toHaveLength(0);
  });

  it("emits no incomplete_scores warnings (edge cases b, g: every printed score lands)", () => {
    for (const e of entries) {
      const w = e.warnings.map((x) => x.code);
      expect(w, e.name).not.toContain("adversary.incomplete_scores");
    }
    // five-cell headers complete via the side-column CHA cell
    expect(get("The Evil in the Shadows").scores).toEqual({
      str: 16,
      dex: 10,
      con: 16,
      int: 10,
      wis: 14,
      cha: 18,
    });
    expect(get("Thunir Blood-drinker").scores.cha).toBe(5);
    expect(get("Hugh Blackbriar, Master of Swantown").scores.cha).toBe(14);
  });

  it("names social-only blocks through their subhead headings (edge case a)", () => {
    // Agna prints under a size-13 heading; Drustan under a size-13 SUBHEAD
    // (earlier notes that Drustan was heading-less were wrong — the subhead
    // is there). Both must resolve from the heading, not the index.
    for (const n of [
      "Agna the Librarian",
      "Drustan the Mercenary",
      "Celerwen, Daughter of Celegond",
      "Tree-folk Warriors",
      "Arasil",
    ]) {
      expect(byName.has(n), n).toBe(true);
    }
  });

  it("parses the named social-only block Agna exactly (edge case c)", () => {
    const a = get("Agna the Librarian");
    expect(a.scores).toEqual({ int: 9, wis: 16, cha: 10 });
    expect(a.stats["occupation"]).toBe("Copyist");
    expect(a.stats["distinctive_features"]).toBe("Wary");
    expect(a.stats["skills"]).toBe("Investigation +1, Old Lore +1"); // S KILLS normalised
    expect(a.stats["tools"]).toBe("Calligrapher's supplies +7");
    expect(a.stats["senses"]).toBe("passive Perception 13");
    expect(a.stats["languages"]).toBe("Westron");
    expect(a.stats["armour_class"]).toBeUndefined();
    expect(a.stats["hit_points"]).toBeUndefined();
    expect(a.stats["speed"]).toBeUndefined();
    expect(a.stats["challenge_rating"]).toBeUndefined();
  });

  it("emits the delegation entries without invented numbers (edge case d)", () => {
    for (const [name, occupation] of [
      ["Gwilleth the Scout", "Brigand, Spy"],
      ["Celerwen, Daughter of Celegond", "Ranger"],
    ] as const) {
      const e = get(name);
      expect(e.scores, name).toEqual({});
      expect(e.stats["occupation"], name).toBe(occupation);
      expect(e.stats["distinctive_features"], name).toBeTruthy();
      expect(e.links?.[0]?.role, name).toBe("stats-delegation");
      expect(e.links?.[0]?.name, name).toBe("Arin and Beinion");
      expect(e.links?.[0]?.note, name).toContain(
        "page 182 of The Lord of the Rings Roleplaying",
      );
    }
    // biography survives for Gwilleth (printed between heading and block)
    expect(get("Gwilleth the Scout").body.length).toBeGreaterThan(0);
  });

  it("merges split-pair headings into ONE name (edge case e)", () => {
    for (const n of [
      "Hugh Blackbriar, Master of Swantown",
      "Amelia Kern, Burglar and Treasure Hunter",
      "Dolomedia, the Monstrous Water Spider",
    ]) {
      expect(byName.has(n), n).toBe(true);
    }
    expect(byName.has("Hugh Blackbriar")).toBe(false);
    expect(byName.has("Dolomedia")).toBe(false);
  });

  it("resolves cross-page and cross-column continuations (edge case f)", () => {
    // cross-page: the anchor sits at the top of the next page
    expect(get("Gurnow, Captain of the Haven").provenance.pages[0]?.start).toBe(
      19,
    );
    for (const n of [
      "Lady Stock",
      "Tom Brass, Watch Lieutenant",
      "Arcinyas the Healer",
      "Edris of Lindon",
      "Falmir Fairbairns",
    ])
      expect(byName.has(n), n).toBe(true);
    // cross-column: heading at the bottom of one column, stats top of the next
    for (const n of [
      "Jan the Frog",
      "Amelia Kern, Burglar and Treasure Hunter",
      "Tharnow, son of Gurnow",
      "Radgul, the Orc-chieftain",
      "Hildilid the River-hag",
      "Gnarsh, the Orc-wraith",
    ])
      expect(byName.has(n), n).toBe(true);
  });

  it("continues a stat box to the top of the next page (p.44 -> p.45)", () => {
    // The Black Númenórean Soldiers box runs off the bottom of the right
    // column of p.44 and resumes at the top of the LEFT column of p.45 —
    // the continuation must carry the whole remainder, not just AC/HP/HP.
    const e = get("Black Númenórean Soldiers");
    expect(e.stats["skills"]).toBe("Intimidation +3, Perception +3");
    expect(e.stats["senses"]).toBe("passive Perception 13");
    expect(e.stats["languages"]).toBe("Westron");
    expect(e.stats["challenge_rating"]).toBe("2");
    expect(e.traits.map((t) => t.name)).toEqual([
      "DARK DEVOTION",
      "MARTIAL ADVANTAGE",
    ]);
    expect(e.attacks.map((a) => [a.name, a.toHit])).toEqual([
      ["LONG SWORD", "+5"],
      ["GREAT BOW", "+4"],
    ]);
  });

  it("does not swallow the orphaned CHA cell into Forgotten Dead (edge case g)", () => {
    const fd = get("Forgotten Dead");
    expect(fd.scores).toEqual({
      str: 13,
      dex: 6,
      con: 16,
      int: 3,
      wis: 6,
      cha: 5,
    });
    expect(fd.stats["armour_class"]).toBe("8");
    expect(fd.stats["hit_points"]).toBe("22 (3d8 + 9)");
    expect(fd.stats["challenge_rating"]).toBe("1/4");
    expect(fd.stats["challenge"]).toBe("1/4 (50 XP, proficiency bonus +2)");
    expect(fd.traits.map((t) => t.name)).toEqual(["DEATHLESS"]);
    expect(fd.attacks.map((a) => a.name)).toEqual(["CLAWS"]);
    expect(fd.attacks[0]?.toHit).toBe("+3");
  });

  it("parses the p.34 prose-fused anchor Hynda (edge case h) without prose in stats", () => {
    const h = get("Hynda Greengrass");
    expect(h.scores).toEqual({ int: 10, wis: 12, cha: 10 });
    expect(h.stats["occupation"]).toBe("Mistress of Hynda's House");
    expect(h.stats["distinctive_features"]).toBe("Wary");
    expect(h.stats["skills"]).toBe("Hunting +3, Insight +3, Nature +4");
    expect(h.stats["senses"]).toBe("passive Perception 11");
    expect(h.stats["languages"]).toBe("Westron");
    expect(JSON.stringify(h.stats)).not.toContain("water giant");
    // the interleaved lore paragraph became biography, not stat values
    const joined = h.body.map((p) => p.text).join(" ");
    expect(joined).toContain("Hungry One");
  });

  it("keeps interleaved biography out of every stats/scores field (edge case i)", () => {
    for (const e of entries) {
      const a = adv(e);
      for (const [k, v] of Object.entries(a.stats)) {
        expect(
          /\b(?:player-heroes|Player-heroes|the Lore-master|You will notice|If the Company)\b/.test(
            v,
          ),
          `${a.name}.${k}`,
        ).toBe(false);
      }
      for (const s of Object.values(a.scores))
        expect(Number.isInteger(s), a.name).toBe(true);
    }
  });

  it("prefers printed names over index names (edge case k)", () => {
    expect(byName.has("Ivoch the Legless")).toBe(true);
    expect(byName.has("Ivoch the Boneless")).toBe(false);
  });

  it("parses Thunir Blood-drinker field-by-field against the printed block (p.76)", () => {
    const t = get("Thunir Blood-drinker");
    expect(t.scores).toEqual({
      str: 18,
      dex: 8,
      con: 20,
      int: 5,
      wis: 10,
      cha: 5,
    });
    expect(t.stats["armour_class"]).toBe("15 (natural armour)");
    expect(t.stats["hit_points"]).toBe("136 (13d10 + 65)");
    expect(t.stats["speed"]).toBe("20 ft.");
    expect(t.stats["saving_throws"]).toBe("Str +7, Con +8"); // S AVING THROWS
    expect(t.stats["skills"]).toBe("Intimidation +2, Stealth +2");
    expect(t.stats["damage_resistances"]).toBe("poison");
    expect(t.stats["condition_immunities"]).toBe("blinded, deafened");
    expect(t.stats["senses"]).toBe(
      "blindsight 60 ft.(blind beyond this radius), passive Perception 10",
    );
    expect(t.stats["languages"]).toBe("—");
    expect(t.stats["challenge"]).toBe("5 (1,800 XP, proficiency bonus +3)");
    expect(t.stats["challenge_rating"]).toBe("5");
    expect(t.stats["proficiency_bonus"]).toBe("3");
    expect(t.activities.map((x) => x.name)).toEqual(["MULTIATTACK", "CRUSH"]);
    expect(t.attacks.map((x) => x.name)).toEqual(["SLAM"]);
    expect(t.attacks[0]?.toHit).toBe("+7");
    expect(t.attacks[0]?.damage).toMatch(/^13 \(2d8 \+ 4\) bludgeoning damage/);
  });

  it("parses Radgul, the Orc-chieftain field-by-field against the printed block (p.118)", () => {
    const r = get("Radgul, the Orc-chieftain");
    expect(r.provenance.pages[0]?.start).toBe(118);
    expect(r.scores).toEqual({
      str: 16,
      dex: 14,
      con: 14,
      int: 10,
      wis: 10,
      cha: 14,
    });
    expect(r.stats["armour_class"]).toBe("17 (orc-mail, shield)");
    expect(r.stats["hit_points"]).toBe("65 (10d8 + 20)");
    expect(r.stats["speed"]).toBe("30 ft.");
    expect(r.stats["skills"]).toBe("Insight +2, Intimidation +4");
    expect(r.stats["senses"]).toBe("darkvision 120 ft., passive Perception 10");
    expect(r.stats["languages"]).toBe("Orkish, Westron");
    expect(r.stats["challenge_rating"]).toBe("3");
    expect(r.stats["proficiency_bonus"]).toBe("2");
    // positional traits between CHALLENGE and ACTIONS (edge case b)
    expect(r.traits.map((x) => x.name)).toEqual([
      "HATRED (HOBBITS)",
      "SNEAK ATTACK",
      "SUNLIGHT SENSITIVITY",
    ]);
    expect(r.traits[0]?.usage).toEqual({ value: 1, per: "short" });
    expect(r.activities.map((x) => x.name)).toEqual([
      "MULTIATTACK",
      "YELL OF TRIUMPH",
    ]);
    expect(r.activities[1]?.usage).toEqual({ value: 1, per: "short" });
    expect(r.attacks.map((x) => x.name)).toEqual([
      "ORC-AXE",
      "SHIELD BASH",
      "SPEAR",
    ]);
    expect(r.attacks[0]?.toHit).toBe("+5");
    expect(r.attacks[0]?.damage).toMatch(/^7 \(1d8 \+ 3\) slashing damage/);
    expect(r.reactions.map((x) => x.name)).toEqual(["PARRY"]);
    // biography interleaved around the block became body, never stats
    expect(r.body.map((p) => p.text).join(" ")).toContain("Mount Gram");
  });

  it("resolves the interleaved-heading-below block Dolomedia (edge case e/f)", () => {
    const d = get("Dolomedia, the Monstrous Water Spider");
    expect(d.stats["armour_class"]).toBe("14 (natural armour)");
    expect(d.stats["challenge"]).toBe("1 (200 XP, proficiency bonus +2)");
    expect(d.stats["challenge_rating"]).toBe("1");
    expect(d.stats["languages"]).toBe("Spider-speech");
    expect(d.traits.map((x) => x.name)).toEqual([
      "SPIDER CLIMB",
      "SUNLIGHT SENSITIVITY",
      "WEB SENSE",
      "WEB WALKER",
    ]);
    expect(d.attacks.map((x) => x.name[0])).toContain("B");
    expect(d.attacks.length).toBeGreaterThan(0);
    expect(JSON.stringify(d.stats)).not.toContain("Ungoliant");
  });

  it("gives the Evil in the Shadows its cross-column actions and traits", () => {
    const e = get("The Evil in the Shadows");
    expect(e.traits.map((t) => t.name)).toEqual([
      "DEATHLESS",
      "SUNLIGHT SENSITIVITY",
    ]);
    expect(e.attacks.map((a) => a.name)).toEqual(["LONG SWORD", "ICY TOUCH"]);
    expect(e.activities.map((a) => a.name)).toEqual([
      "MULTIATTACK",
      "NECROMANTIC SPELL",
      "STRIKE FEAR",
    ]);
    expect(e.stats["senses"]).toBe("truesight 120 ft., passive Perception 12");
  });

  it("emits the printed size+type as creature_type for every block (live-pass regression)", () => {
    // Without creature_type the mapper silently defaults every NPC to
    // Medium — the first live pass shipped 64/64 Medium because the
    // profile parsed the size+type anchor but never emitted it.
    const sizes = new Set([
      "tiny",
      "small",
      "medium",
      "large",
      "huge",
      "gargantuan",
    ]);
    for (const e of entries) {
      const ct = e.stats["creature_type"];
      expect(
        typeof ct === "string" && sizes.has(ct.split(/\s+/)[0].toLowerCase()),
        `missing/invalid creature_type: ${e.name}`,
      ).toBe(true);
    }
    // Printed values verbatim, including the swarm and glued-anchor cases.
    expect(get("Marsh-snakes").stats["creature_type"]).toBe("Tiny beast");
    expect(get("Guardians of the Grove").stats["creature_type"]).toBe(
      "Medium swarm of Tiny beasts",
    );
    expect(get("Hill-troll Marauder").stats["creature_type"]).toBe(
      "Large giant",
    );
    expect(get("Herunen").stats["creature_type"]).toBe("Medium elemental");
    // p.117 column glue: the CHA orphan must not corrupt this anchor.
    expect(get("Forgotten Dead").stats["creature_type"]).toBe("Medium undead");
    expect(get("Hynda Greengrass").stats["creature_type"]).toBe(
      "Medium humanoid (Man)",
    );
  });

  it("restores the four cross-page / paren-broken limited uses (live-pass regression 2)", () => {
    // The first live import shipped these 12 use-counters but silently
    // dropped 13-printed-4: their text crosses a page boundary or breaks
    // the printed "NAME (paren)." grammar in book-specific ways.
    const beast = get("The Beast, Terror of Angmar");
    const hd = beast.traits.find((t) => t.name === "HIDEOUS TOUGHNESS");
    expect(hd?.usage).toEqual({ value: 1, per: "short" });
    const alis = get("Alis the Singer");
    const song = alis.activities.find((a) => a.name === "SONG OF TRIUMPH");
    expect(song?.usage).toEqual({ value: 1, per: "short" });
    const drameth = get("Drameth the Houseless");
    expect(drameth.activities.map((a) => a.name)).toContain("STRIKE FEAR");
    const dolo = get("Dolomedia, the Monstrous Water Spider");
    const web = dolo.attacks.find((a) => a.name === "WEB");
    expect(web?.usage).toEqual({ value: 1, per: "recharge", formula: "5" });
    // BITE completes across the page cut and keeps its dice contiguous
    const bite = dolo.attacks.find((a) => a.name === "BITE");
    const bt = bite?.body.map((p) => p.text).join(" ") ?? "";
    expect(bt).toContain("damage on a successful one");
    expect(bt).not.toContain("prudence");
    expect(bt).toContain("taking 9 (2d8) poison damage");
  });

  it("carries exactly 15 printed use-counters across the whole book", () => {
    let n = 0;
    for (const e of entries)
      for (const k of [
        "traits",
        "actions",
        "activities",
        "attacks",
        "reactions",
      ] as const)
        for (const i of (e[k] ?? []) as { usage?: unknown }[]) if (i.usage) n++;
    expect(n).toBe(15);
  });

  it("never attributes facing-column biography prose over a page break", () => {
    // Lady Stock p.60: the facing column's mid-sentence tail belongs to
    // another NPC ("…grind his kinfolk into the river mud") — the
    // mid-sentence continuation rule must refuse non-stat prose.
    expect(
      get("Lady Stock")
        .body.map((p) => p.text)
        .join(" "),
    ).not.toContain("grind his kinfolk");
    expect(
      get("Amelia Kern, Burglar and Treasure Hunter")
        .body.map((p) => p.text)
        .join(" "),
    ).not.toContain("looted barrows");
  });

  it("keeps adjacent entries and site prose out of neighbouring boxes (live-pass regression 3)", () => {
    // Corsairs of Umbar p.44: their box runs from the left column into the
    // top of the right; the Black Númenórean Soldiers heading printed right
    // after it must end the run. The old exhausted gate ignored the other
    // column, "ran out" anyway, and pulled the Soldiers' next-page
    // skills/senses/languages items into the Corsairs.
    const c = get("Corsairs of Umbar");
    expect(c.stats["skills"]).toBe("Athletics +4, Intimidation +2");
    expect(c.stats["senses"]).toBe("passive Perception 10");
    expect(c.stats["languages"]).toBe("Haradric, Westron");
    expect(
      [...c.traits, ...c.activities, ...c.attacks].map((i) => i.name),
    ).toEqual(["MULTIATTACK", "SCIMITAR", "HATCHET"]);
    const s = get("Black Númenórean Soldiers");
    expect(s.stats["skills"]).toContain("Intimidation +3");
    // Woleth p.66: the site section "THE LIBRARY:" prints the same
    // ALL-CAPS-lead shape as item text but at prose size (8.5 vs 8.0) —
    // only stat-size joined. (THE FLETS p.84 is the same shape.)
    const w = get("Woleth of Orthanc");
    expect(w.stats["languages"]).toBe("Sindarin, Westron");
    expect(
      [...w.traits, ...w.activities, ...w.attacks].map((i) => i.name),
    ).toEqual([]);
    expect(
      get("Edris of Lindon")
        .body.map((p) => p.text)
        .join(" "),
    ).not.toContain("magnificent terrace");
    expect(
      get("Guardians of the Grove").activities.map((a) => a.name),
    ).not.toContain("THE FLETS");
  });

  it("recovers an entire dropped ability column from its orphaned page cell", () => {
    // Sulrien p.84, Braswen p.68, the Beast p.60: the column header is
    // lost entirely and the value cell is printed inside an unrelated
    // paragraph ("emerge from the 12 (+1) ground", "awaiting her 12 (+1)
    // turn"). Only exact-one-unclaimed-candidate pages may be repaired.
    expect(get("Sulrien").scores.cha).toBe(12);
    expect(get("Braswen the Custodian").scores.cha).toBe(12);
    expect(get("The Beast, Terror of Angmar").scores.cha).toBe(7);
    // social-only three-column blocks must not reach for a fourth
    expect(get("Woleth of Orthanc").scores).toEqual({
      int: 16,
      wis: 14,
      cha: 14,
    });
    expect(get("Aranwe").scores).toEqual({
      int: 14,
      wis: 14,
      cha: 16,
    });
  });

  it("recovers a lost score-table column instead of gluing it onto items", () => {
    // Giant Spider p.122: only five column headers print; the CHA cell
    // surfaces orphaned inside its attack line and the CHA header glues
    // onto "BITE".
    const gs = __test.parseStatBlock(
      "Medium monstrosity STR DEX CON INT WIS 14 (+2) 16 (+3) 14 (+2) 10 (+0) 11 (+0) OCCUPATION Hunter " +
        "DISTINCTIVE FEATURES Silent ARMOUR CLASS 14 (natural armour) HIT POINTS 26 (4d8+8) SPEED 30 ft., climb 30 ft. " +
        "SENSES blindsight 60 ft., tremorsense 120 ft., passive Perception 12 LANGUAGES — CHALLENGE 1/2 (100 XP)\n\n" +
        "WEBS. The spider makes a DC 12 grapple.\nACTIONS CHA BITE. Melee Weapon Attack: +5 to hit, reach 5 ft., one 8 (−1) target. " +
        "Hit: 7 (1d8 + 3) piercing damage.",
    );
    expect(gs.scores.cha).toBe(8);
    const bite = [...(gs.actions ?? []), ...(gs.attacks ?? [])].find(
      (a) => a.name === "BITE",
    );
    expect(bite).toBeTruthy();
    expect((bite!.body ?? []).map((b) => b.text).join(" ")).not.toContain(
      "(−1)",
    );
    // With all six headers printed, an ability abbreviation in an item
    // title is printed prose (Randur-style) and must survive.
    const full = __test.parseStatBlock(
      "Medium humanoid (Elf) STR DEX CON INT WIS CHA 8 (−1) 14 (+2) 10 (+0) 16 (+3) 16 (+3) 12 (+1) ARMOUR CLASS 15 " +
        "HIT POINTS 22 (5d8) SPEED 30 ft. SENSES passive Perception 15 LANGUAGES Sindarin CHALLENGE 1/2 (100 XP)\n\n" +
        "CHA ELVEN-SKILL (2/day). Randur adds his proficiency once.\nSTAFF. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 6 (1d6+3) bludgeoning damage.",
    );
    expect(full.scores.cha).toBe(12);
    const elven = [...(full.traits ?? []), ...(full.actions ?? [])].find(
      (t) => t.name === "CHA ELVEN-SKILL",
    );
    expect(elven).toBeTruthy();
  });

  it("normalizes both printed usage-paren grammar breaks", () => {
    // p.64 variant: no period after the paren; p.94 variant: period lands
    // BEFORE the paren. Both must parse as one canonical usage-bearing item.
    const p = __test.parseStatBlock(
      `Medium beast STR DEX CON INT WIS CHA 20 (+5) 12 (+1) 18 (+4) 7 (-2) 12 (+1) 16 (+3) ARMOUR CLASS 15 HIT POINTS 138 (13d10 + 65) SPEED 40 ft. SENSES passive Perception 10 LANGUAGES — CHALLENGE 5 (1,800 XP, proficiency bonus +3)
HIDEOUS TOUGHNESS (Recharges after a Short or Long Rest) If the Beast takes damage that reduces it to 0 hit points, roll 1d10.`,
    );
    expect(p.traits.map((t) => t.name)).toContain("HIDEOUS TOUGHNESS");
    expect(p.traits.find((t) => t.name === "HIDEOUS TOUGHNESS")?.usage).toEqual(
      { value: 1, per: "short" },
    );
    const q = __test.parseStatBlock(
      `Medium humanoid (Man) STR DEX CON INT WIS CHA 10 (+0) 14 (+2) 12 (+1) 13 (+1) 12 (+1) 16 (+3) ARMOUR CLASS 12 HIT POINTS 27 (5d8 + 5) SPEED 30 ft.
ACTIONS
SONG OF TRIUMPH. (Recharges after a Short or Long rest). Each creature that hears the song gains advantage on its next Fear saving throw.`,
    );
    expect(
      __test
        .classifyActions(q.actions)
        .activities.find((a) => a.name === "SONG OF TRIUMPH")?.usage,
    ).toEqual({ value: 1, per: "short" });
  });
});
