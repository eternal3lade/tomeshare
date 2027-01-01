import { describe, expect, it } from "vitest";
import {
  ContentEntrySchema,
  validateEntry,
  type ContentEntry,
} from "@tomeshare/schema";
import {
  FLAG_KEY,
  MAPPER_VERSION,
  type TomeshareFlags,
  formatCitation,
  mapEntries,
  mapEntry,
  planImport,
  planIndex,
  sanitizeHtml,
} from "./index.js";

const FP = "a".repeat(64);
const prov = {
  book: { fingerprint: FP, title: "Synthetic Testbook" },
  pages: [{ start: 12 }, { start: 13, end: 14 }],
  sectionPath: ["Tests"],
};

/** Parse through the schema so fixtures are true validated output types. */
function entry(raw: unknown): ContentEntry {
  const r = ContentEntrySchema.safeParse(raw);
  if (!r.success) throw new Error(JSON.stringify(r.error.issues));
  return r.data;
}

const feature = entry({
  id: "f1a2b3c4d5e6f708",
  kind: "feature",
  name: "Example Feature",
  body: [
    { type: "paragraph", text: "Gain +1 to made-up rolls." },
    {
      type: "list",
      ordered: false,
      items: [{ text: "First effect." }, { text: "Second effect." }],
    },
  ],
  tags: ["test"],
  provenance: prov,
  warnings: [],
});

describe("mapEntry → dnd5e feat payload", () => {
  const payload = mapEntry(feature, "b".repeat(16))!;

  it("targets Item/feat with verified dnd5e 6.x system fields", () => {
    expect(payload.documentType).toBe("Item");
    const d = payload.data as Record<string, any>;
    expect(d.type).toBe("feat");
    expect(d.system.description.value).toContain(
      "<p>Gain +1 to made-up rolls.</p>",
    );
    expect(d.system.description.value).toContain("<ul><li>First effect.</li>");
    expect(d.system.source.custom).toBe("Synthetic Testbook, pp. 12, 13–14");
    expect(d.system.type.value).toBe("general");
  });

  it("embeds round-trip identity flags", () => {
    const flags = (payload.data as any).flags[FLAG_KEY];
    expect(flags.entryId).toBe("f1a2b3c4d5e6f708");
    expect(flags.bundleId).toBe("b".repeat(16));
    expect(flags.provenance.pages).toHaveLength(2);
  });

  it("fixture passes the schema entry validator", () => {
    expect(validateEntry(feature).ok).toBe(true);
  });
});

it("adds ASI advancements for printed ability-increase bullets", () => {
  const e = entry({
    id: "a1b2c3d4e5f60718",
    kind: "feature",
    name: "Test Virtue",
    body: [
      { type: "paragraph", text: "Flavour prose." },
      {
        type: "list",
        ordered: false,
        items: [
          { text: "Increase your Wisdom score by 1, to a maximum of 20." },
          {
            text: "Increase your Strength or Dexterity score by 2, to a maximum of 20.",
          },
          { text: "You may do a made-up thing." },
        ],
      },
    ],
    provenance: prov,
    tags: [],
    links: [],
    warnings: [],
  });
  const doc = mapEntry(e, "bnd")!;
  expect(doc.documentType).toBe("Item");
  const system = (doc.data as Record<string, unknown>).system as Record<
    string,
    unknown
  >;
  const adv = system.advancement as Record<string, unknown>[];
  expect(adv).toHaveLength(2);
  const [wis, choice] = adv;
  expect(wis.type).toBe("AbilityScoreImprovement");
  expect(wis.level).toBe(0);
  const wisCfg = wis.configuration as Record<string, unknown>;
  expect(wisCfg.points).toBe(0);
  expect((wisCfg.fixed as Record<string, number>).wis).toBe(1);
  expect(wisCfg.locked).toEqual([]);
  const chCfg = choice.configuration as Record<string, unknown>;
  expect(chCfg.points).toBe(2);
  expect(chCfg.cap).toBe(2);
  expect(Object.values(chCfg.fixed as Record<string, number>)).toEqual([
    0, 0, 0, 0, 0, 0,
  ]);
  expect(chCfg.locked).toEqual(["con", "int", "wis", "cha"]);
  // ids are deterministic per entry+text
  const again = mapEntry(e, "bnd")!.data as Record<string, unknown>;
  const advAgain = (again.system as Record<string, unknown>)
    .advancement as Record<string, unknown>[];
  expect(advAgain.map((a) => a._id)).toEqual(adv.map((a) => a._id));
  for (const a of adv.concat(advAgain))
    expect(String(a._id)).toMatch(/^[a-zA-Z0-9]{16}$/);
  // printed bullets stay in the description either way
  expect(JSON.stringify(system.description)).toContain("made-up thing");
});

it("adds skill-proficiency Trait advancements only when every printed option resolves", () => {
  const e = entry({
    id: "a1b2c3d4e5f60719",
    kind: "feature",
    name: "Test Way",
    body: [
      {
        type: "list",
        ordered: false,
        items: [
          {
            text: "You gain proficiency in one of the following skills of your choice: Explore, Hunting, or Travel. If you are already proficient in each of them, you add double your proficiency bonus.",
          },
          {
            text: "You have proficiency in two of the following skills of your choice: Deception, Insight, and Old Lore.",
          },
        ],
      },
    ],
    provenance: prov,
    tags: [],
    links: [],
    warnings: [],
  });
  const skillKeys = {
    explore: "exp",
    hunting: "hun",
    travel: "tra",
    deception: "dec",
    insight: "ins",
    "old lore": "lor",
  };
  const system = (
    mapEntry(e, "bnd", { skillKeys })!.data as Record<string, unknown>
  ).system as Record<string, unknown>;
  const adv = system.advancement as Record<string, any>[];
  expect(adv).toHaveLength(2);
  expect(adv.map((a) => a.type)).toEqual(["Trait", "Trait"]);
  expect(adv[0].configuration.choices).toEqual([
    { count: 1, pool: ["skills:exp", "skills:hun", "skills:tra"] },
  ]);
  expect(adv[0].configuration.mode).toBe("default");
  expect(adv[0].configuration.grants).toEqual([]);
  expect(adv[1].configuration.choices).toEqual([
    { count: 2, pool: ["skills:dec", "skills:ins", "skills:lor"] },
  ]);
  // ids deterministic per entry+text
  const again = (
    mapEntry(e, "bnd", { skillKeys })!.data as Record<string, unknown>
  ).system as Record<string, unknown>;
  expect(
    (again.advancement as Record<string, unknown>[]).map((a) => a._id),
  ).toEqual(adv.map((a) => a._id));
  // without a resolver, or with an unresolvable option, prose stays alone
  expect(
    (
      (mapEntry(e, "bnd")!.data as Record<string, unknown>).system as Record<
        string,
        unknown
      >
    ).advancement,
  ).toBeUndefined();
  expect(
    (
      (
        mapEntry(e, "bnd", { skillKeys: { explore: "exp" } })!.data as Record<
          string,
          unknown
        >
      ).system as Record<string, unknown>
    ).advancement,
  ).toBeUndefined();
});

it("never adds advancements for prose-only or unrecognised bullets", () => {
  const system = (mapEntry(feature, "bnd")!.data as Record<string, unknown>)
    .system as Record<string, unknown>;
  expect(system.advancement).toBeUndefined();
});

describe("journal / table / actor mappings", () => {
  it("maps journal anchors and only explicit reference roles", () => {
    const ref = { role: "reference", name: "Target", target: feature.id };
    const link = { role: "optional", name: "Optional" };
    const d = mapEntry(
      entry({
        ...feature,
        kind: "journal",
        links: [ref, link, { ...ref, role: "mentions" }],
      }),
      "b".repeat(16),
    )!.data;
    expect(d.flags).toMatchObject({ tomeshare: { references: [ref, link] } });
    expect(d.pages).toMatchObject([
      {
        _id: feature.id,
        text: { content: expect.stringContaining('id="page-12"') },
      },
    ]);
    expect(d.sort).toBe(1200000);
  });
  it("preserves dice, deliberate gaps and overlaps, weights and notes", () => {
    const table = entry({
      ...feature,
      kind: "table",
      formula: "2d6",
      results: [
        { text: "A", range: { min: 2, max: 5 }, weight: 7 },
        { text: "B", range: { min: 5, max: 7 } },
        { text: "C", range: { min: 9, max: 12 } },
      ],
    });
    const d = mapEntry(table, "b".repeat(16))!.data;
    expect(d.formula).toBe("2d6");
    expect(d.description).toContain("Gain");
    expect(d.results).toMatchObject([
      { range: [2, 5], weight: 7 },
      { range: [5, 7] },
      { range: [9, 12] },
    ]);
  });
  it("rejects executable formulas, impossible bounds and ambiguous mixes", () => {
    const row = { text: "A", range: { min: 1, max: 6 } };
    const base = { ...feature, kind: "table", results: [row] };
    expect(
      ContentEntrySchema.safeParse({ ...base, formula: "1d6 + @actor" })
        .success,
    ).toBe(false);
    for (const input of [
      { ...base, formula: "2d6" },
      { ...base, results: [row, { text: "B" }] },
    ])
      expect(() => mapEntry(entry(input), "b".repeat(16))).toThrow();
  });
  it("journal → JournalEntry pages payload", () => {
    const p = mapEntry(
      entry({
        ...feature,
        id: "0000000000000001",
        kind: "journal",
        name: "Example Lore",
      }),
      "b".repeat(16),
    )!;
    expect(p.documentType).toBe("JournalEntry");
    expect((p.data as any).pages[0].text.content).toContain("<p>");
  });

  it("table → RollTable results payload (weighted)", () => {
    const p = mapEntry(
      entry({
        ...feature,
        id: "0000000000000002",
        kind: "table",
        name: "Example Table",
        // Preamble prose stays in the description; the printed grid is the
        // same rows the results list renders, so it is not repeated there.
        body: [
          { type: "paragraph", text: "Roll on the table below." },
          {
            type: "table",
            page: 12,
            header: ["Roll"],
            rows: [[{ text: "Grid row" }]],
          },
        ],
        results: [
          { text: "<b onclick=bad>Alpha</b>", weight: 2 },
          { text: "Beta", weight: 1 },
          {
            text: "Short Cut — The fatigue save DC increases by +1.",
            weight: 1,
          },
        ],
      }),
      "b".repeat(16),
    )!;
    expect(p.documentType).toBe("RollTable");
    const d = p.data as any;
    expect(d.formula).toBe("1d4");
    expect(d.description).toContain("Roll on the table below.");
    expect(d.description).not.toContain("<table>");
    expect(d.description).not.toContain("Grid row");
    // v13+ chat renders each result once: `name` bold + `description` body.
    // Rows whose printed text carries a separable short heading ("Heading —
    // body") are split; anything else stays verbatim in `name` only.
    expect(d.results).toMatchObject([
      { type: "text", name: "<b onclick=bad>Alpha</b>", weight: 2 },
      { type: "text", name: "Beta", weight: 1 },
      {
        type: "text",
        name: "Short Cut",
        description: "<p>The fatigue save DC increases by +1.</p>",
        weight: 1,
      },
    ]);
    expect(d.results[0]).not.toHaveProperty("description");
    expect(d.results[1]).not.toHaveProperty("description");
    expect(d.results.map((r: any) => r.range)).toEqual([
      [1, 2],
      [3, 3],
      [4, 4],
    ]);
  });
  it("does not treat sentence prose as a result heading", () => {
    const p = mapEntry(
      entry({
        ...feature,
        id: "0000000000000002",
        kind: "table",
        name: "Ambiguous Table",
        results: [
          { text: "You fall. — or maybe you do not", weight: 1 },
          { text: "No heading here at all", weight: 1 },
        ],
      }),
      "b".repeat(16),
    )!;
    const d = p.data as any;
    expect(d.results[0].name).toBe("You fall. — or maybe you do not");
    expect(d.results[0]).not.toHaveProperty("description");
    expect(d.results[1].name).toBe("No heading here at all");
    expect(d.results[1]).not.toHaveProperty("description");
  });

  it("adversary → npc actor with biography", () => {
    const p = mapEntry(
      entry({
        ...feature,
        id: "0000000000000003",
        kind: "adversary",
        name: "Example Beast",
      }),
      "b".repeat(16),
    )!;
    expect(p.documentType).toBe("Actor");
    expect((p.data as any).type).toBe("npc");
  });
});

describe("P06: background (heroic culture) → JournalEntry with structured flags", () => {
  const bg = entry({
    id: "1111111111111111",
    kind: "background",
    name: "Gilded Folk",
    body: [{ type: "paragraph", text: "Hill-folk of the synthetic vales." }],
    skillProficiencies: ["Explore", "Insight"],
    toolProficiencies: ["Navigator's tools"],
    features: ["aaaa1111bbbb2222"],
    relationships: [
      { type: "feature", name: "Debt-Singers", entryId: "aaaa1111bbbb2222" },
      { type: "background", name: "Caravan Ward" },
    ],
    provenance: prov,
  });
  const payload = mapEntry(bg, "b".repeat(16))!;

  it("targets JournalEntry with a content page (v14 pages[].text)", () => {
    expect(payload.documentType).toBe("JournalEntry");
    const d = payload.data as Record<string, any>;
    const html = d.pages[0].text.content;
    expect(html).toContain("Hill-folk");
    expect(html).toContain("Explore, Insight");
    expect(html).toContain("Debt-Singers");
    expect(html).toContain("Caravan Ward");
  });

  it("carries structured features/relationships in round-trip flags", () => {
    const flags = (payload.data as any).flags[FLAG_KEY];
    expect(flags.entryId).toBe("1111111111111111");
    expect(flags.features).toEqual(["aaaa1111bbbb2222"]);
    expect(flags.relationships.map((r: any) => r.name)).toEqual([
      "Debt-Singers",
      "Caravan Ward",
    ]);
  });

  it("legacy prose-only background still maps (no structure fields)", () => {
    const legacy = entry({
      ...bg,
      id: "2222222222222222",
      skillProficiencies: undefined,
      features: undefined,
      relationships: undefined,
    });
    const p = mapEntry(legacy, "b".repeat(16))!;
    expect(p.documentType).toBe("JournalEntry");
    const flags = (p.data as any).flags[FLAG_KEY];
    expect(flags.features).toEqual([]);
  });
});

describe("P06: adversary → dnd5e npc with stats, trait items, attacks", () => {
  const adv = entry({
    id: "3333333333333333",
    kind: "adversary",
    name: "Bog Crawler",
    body: [{ type: "paragraph", text: "Skitters across the synthetic flats." }],
    scores: { str: 14, dex: 16, con: 14, int: 3, wis: 10, cha: 7 },
    stats: {
      creature_type: "Medium monstrosity",
      armor_class: "13 (natural armor)",
      hit_points: "45 (7d8 + 14)",
      speed: "30 ft., climb 30 ft.",
      skills: "Stealth +5, Survival +2",
      senses: "darkvision 60 ft., passive Perception 10",
      languages: "understands Synthetic but can't speak",
      challenge: "2 (450 XP, proficiency bonus +2)",
    },
    traits: [
      {
        name: "Burrowing Sense",
        body: [{ type: "paragraph", text: "Vibration-based tremorsense." }],
      },
    ],
    attacks: [
      {
        name: "Claws",
        toHit: "+5",
        damage: "10 (2d6 + 3) piercing damage",
        body: [
          {
            type: "paragraph",
            text: "Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 10 (2d6 + 3) piercing damage.",
          },
        ],
      },
    ],
    provenance: prov,
  });
  const payload = mapEntry(adv, "b".repeat(16))!;

  it("gives attacks stable IDs distinct from traits", () => {
    const items = payload.data.items as { _id: string }[];
    expect(items[1]?._id).toMatch(/^[a-zA-Z0-9]{16}$/);
    expect(items[1]?._id).not.toBe(items[0]?._id);
    expect(mapEntry(adv, "b".repeat(16))!.data.items).toEqual(items);
  });
  it("maps ability scores with modifiers", () => {
    expect(payload.documentType).toBe("Actor");
    const sys = (payload.data as any).system;
    expect(sys.abilities.str).toEqual({ value: 14, mod: 2 });
    expect(sys.abilities.dex).toEqual({ value: 16, mod: 3 });
    expect(sys.abilities.int).toEqual({ value: 3, mod: -4 });
  });

  it("maps AC, HP, movement, senses, skills, CR", () => {
    const sys = (payload.data as any).system;
    expect(sys.attributes.ac.flat).toBe(13);
    expect(sys.attributes.ac.calc).toBe("flat");
    expect(sys.attributes.ac.value).toBe(13);
    expect(sys.attributes.hp.max).toBe(45);
    expect(sys.attributes.movement.speeds.walk).toBe(30);
    expect(sys.attributes.movement.speeds.climb).toBe(30);
    expect(sys.attributes.senses.ranges.darkvision).toBe(60);
    expect(sys.skills).toEqual({
      ste: { ability: "dex", value: 1, roll: { bonus: "" } },
      sur: { ability: "wis", value: 1, roll: { bonus: "" } },
    });
    expect(sys.details.cr).toBe(2);
  });

  function npc(stats: Record<string, string>) {
    return mapEntry(entry({ ...adv, stats }), "b".repeat(16))!.data
      .system as Record<string, any>;
  }

  it.each([
    ["1/8 (25 XP)", 0.125],
    ["1 / 4", 0.25],
    ["½", 0.5],
    ["0.5", 0.5],
    ["1/0", 0],
  ] as const)("maps CR %s to a finite number", (challenge, expected) => {
    expect(npc({ challenge }).details.cr).toBe(expected);
  });

  it("parses skill totals through interleaved-column contamination", () => {
    // The p.135/p.70 boxes print the next row of the FACING column
    // straight onto the skill line ("Intimidation +4 or 15 (2d10 + 4)" /
    // "...Intimidation +3 15 (+2) 12 (+1) ..."). The leading "Name +N"
    // total is still the box's own and must parse; trailing garbage must
    // not veto the entry.
    const sys = npc({
      challenge: "5",
      skills: "Intimidation +4 or 15 (2d10 + 4)",
    });
    // CHA 7 (-2), CR 5 -> PB +3: +4 = -2 + 2*3 -> expertise.
    expect(sys.skills.itm).toEqual({
      ability: "cha",
      value: 2,
      roll: { bonus: "" },
    });
  });

  it("uses CR for expertise, preserves unusual bonuses and ignores unknown keys", () => {
    const sys = npc({
      challenge: "5",
      skills:
        "Sleight of Hand +9, perception +3, Animal Handling -1, Explore +7",
      senses: "passive Perception 15",
    });
    expect(sys.skills).toEqual({
      // Proficiency-shaped skills still emit an explicit empty roll.bonus
      // so pack updates (deep-merge) clear any stale flat bonus.
      slt: { ability: "dex", value: 2, roll: { bonus: "" } },
      prc: {
        ability: "wis",
        value: 1,
        roll: { bonus: "" },
        bonuses: { passive: "2" },
      },
      ani: { ability: "wis", value: 0, roll: { bonus: "-1" } },
      // P26: Explore now resolves against the LOTR5e skill list too.
      exp: { ability: "wis", value: 0, roll: { bonus: "7" } },
    });
    // Mechanics are not restated in the biography (the sheet renders them);
    // an entirely unmapped skill line survives verbatim in the flags.
    expect(sys.details.biography.value).not.toContain("Explore +7");
    expect(
      (
        mapEntry(
          entry({ ...adv, stats: { skills: "Whistling +7" } }),
          "b".repeat(16),
        )!.data as any
      ).flags[FLAG_KEY].structured.stats.skills,
    ).toBe("Whistling +7");
  });

  it("maps printed TOOLS lines to tool flags plus rollable tool items", () => {
    // CR 2 → proficiency bonus 2. The printed lines mirror the audited
    // inventory across the supported books (Ruins of Eriador pp.15-49,
    // Core p.191). Printed numbers are TOTALS for the actor's ability
    // scores (str +2, dex +3, wis 0, int −4 in this fixture), so only
    // deltas that match the proficiency bonus become proficiency values.
    const payload = mapEntry(
      entry({
        ...adv,
        stats: {
          ...adv.stats,
          challenge: "2",
          tools:
            "Brewer's Supplies +4, Calligrapher's Supplies +5, Herbalism Kit +7, Smith's Tools +7, Pipes +5",
        },
      }),
      "b".repeat(16),
    )!;
    const sys = payload.data.system as Record<string, any>;
    expect(sys.tools).toEqual({
      brewer: { value: 0, ability: "int", roll: { bonus: "8" } },
      // delta 5−3 = +2 == pb → proficiency, bonus actively cleared
      calligrapher: { value: 1, ability: "dex", roll: { bonus: "" } },
      herb: { value: 0, ability: "int", roll: { bonus: "11" } },
      smith: { value: 0, ability: "str", roll: { bonus: "5" } },
      pipes: { value: 0, ability: "wis", roll: { bonus: "5" } },
    });
    const items = payload.data.items as Record<string, any>[];
    const toolItems = items.filter((i) => i.type === "tool");
    expect(toolItems).toHaveLength(5);
    const smith = toolItems.find((i) => i.name === "Smith's Tools")!;
    expect(smith.system.type).toEqual({
      value: "art",
      subtype: "",
      baseItem: "smith",
    });
    expect(smith.system.ability).toBe("str");
    expect(smith.system.bonus).toBe("");
    expect(smith.system.prof.value).toBe(0);
    // The check activity carries no associated tools: the system resolves an
    // empty association to the item's own baseItem (dnd5e BaseCheckActivityData).
    const activity = Object.values(smith.system.activities)[0] as any;
    expect(activity.type).toBe("check");
    expect(activity.check.associated).toEqual([]);
    expect(activity.check.ability).toBe("str");
  });

  it("maps Water Vehicles to the custom vehicle subtype base item", () => {
    const sys = npc({
      challenge: "1/2",
      tools: "Water Vehicles +4",
    });
    expect(sys.tools).toEqual({
      // delta +4 == 2×pb (CR ½ still carries pb +2) → expertise-shaped,
      // bonus actively cleared (same rule as mapSkills).
      waterVehicles: { value: 2, ability: "wis", roll: { bonus: "" } },
    });
  });

  it("fails loudly on an unmapped printed tool", () => {
    expect(() => npc({ tools: "Glassblower's Implements +3" })).toThrow(
      /Unmapped printed tool/,
    );
  });

  it("splits printed languages into config keys plus verbatim custom text", () => {
    // Names with a dnd5e equivalent become config keys so the sheet renders
    // them natively; the rest stay verbatim in `custom`, in source order.
    // dnd5e 6.x reads languages from system.traits, not system.details.
    expect(
      npc({ languages: "LANGUAGES Dunlendish, Westron" }).traits.languages,
    ).toEqual({
      value: ["common"],
      custom: "Dunlendish",
    });
    expect(
      npc({ languages: "Khuzdul, Orcish, Adûnaic" }).traits.languages,
    ).toEqual({
      value: ["dwarvish", "orc"],
      custom: "Adûnaic",
    });
    // A prose line with no language list is custom-only; absent stats add nothing.
    expect(
      npc({ languages: "understands Synthetic but can't speak" }).traits
        .languages,
    ).toEqual({ value: [], custom: "understands Synthetic but can't speak" });
    expect(npc({}).traits?.languages).toBeUndefined();
  });

  it("keeps mechanics out of the biography and extra stats/attack prose where they render", () => {
    const data = mapEntry(
      entry({
        ...adv,
        stats: { saving_throws: "Dex +5", speed: "Fly 40 ft." },
      }),
      "b".repeat(16),
    )!.data as any;
    const sys = data.system;
    expect(sys.attributes.movement.speeds).toEqual({ fly: 40 });
    // The printed extra-stat line lives on the structured flags, not the bio;
    // attack prose stays on the attack item.
    expect(sys.details.biography.value).not.toContain("Saving Throws");
    expect(sys.details.biography.value).not.toContain("reach 5 ft.");
    expect(data.flags[FLAG_KEY].structured.stats.saving_throws).toBe("Dex +5");
    expect(
      (data.items as any[]).find((i) => i.name === "Claws").system.description
        .value,
    ).toContain("reach 5 ft.");
    // The biography is still sanitized HTML: flavor prose is rendered, unsafe
    // markup from the source stays inert.
    const prose = mapEntry(
      entry({
        ...adv,
        body: [
          {
            type: "paragraph",
            text: "Skitters <b>boldly</b> past <img src=x onerror=alert(1)>.",
          },
        ],
      }),
      "b".repeat(16),
    )!.data as any;
    const bio: string = prose.system.details.biography.value;
    expect(bio).toContain("<b>boldly</b>");
    expect(bio).not.toContain("<img");
  });

  it("embeds trait items and keeps the stat block on native fields and flags", () => {
    const d = payload.data as any;
    expect(d.items).toHaveLength(2);
    expect(d.items[1].name).toBe("Claws");
    expect(d.items[1].system.description.value).toContain("reach 5 ft.");
    expect(Object.values(d.items[1].system.activities)).toMatchObject([
      { type: "attack" },
    ]);
    expect(d.items[0].name).toBe("Burrowing Sense");
    expect(d.items[0].system.description.value).toContain("tremorsense");
    // The stat block is no longer duplicated in the Details tab: traits and
    // attacks are embedded items, senses are a native field, and the printed
    // lines remain in flags.structured for round-trip.
    const bio: string = d.system.details.biography.value;
    expect(bio).not.toContain("Burrowing Sense");
    expect(bio).not.toContain("Claws");
    expect(bio).not.toContain("darkvision 60 ft.");
    expect(d.items[1].system.description.value).toContain(
      "10 (2d6 + 3) piercing damage",
    );
    expect(d.system.attributes.senses.ranges.darkvision).toBe(60);
    expect(d.flags[FLAG_KEY].structured.stats.senses).toContain(
      "darkvision 60 ft.",
    );
    expect(d.flags[FLAG_KEY].structured.attacks).toEqual([
      { name: "Claws", toHit: "+5", damage: "10 (2d6 + 3) piercing damage" },
    ]);
  });

  it("keeps attacks structured in flags for machine round-trip", () => {
    const flags = (payload.data as any).flags[FLAG_KEY];
    expect(flags.structured.attacks).toEqual([
      { name: "Claws", toHit: "+5", damage: "10 (2d6 + 3) piercing damage" },
    ]);
  });

  it("handles a scores-less adversary without crashing", () => {
    const bare = mapEntry(
      entry({ ...adv, id: "4444444444444444", scores: {}, stats: {} }),
      "b".repeat(16),
    )!;
    expect(bare.documentType).toBe("Actor");
    const sys = (bare.data as any).system;
    expect(sys.attributes.ac.value ?? 0).toBeLessThanOrEqual(0);
  });
});

describe("P15: adversary native traits, CR field, reactions, children stability", () => {
  // Key names/value shapes verified against the live dnd5e 6.1.2 system
  // (dnd5e.mjs TraitsField → DamageTraitField/SimpleTraitField; CONFIG.DND5E
  // .damageTypes / conditionTypes). 6.x replaced template.json with these
  // data-field classes; system.traits.{dr,di,dv} = {value,custom,bypasses},
  // system.traits.ci = {value,custom}.
  const chief = entry({
    id: "7777777777777777",
    kind: "adversary",
    name: "Great Orc Chief",
    body: [
      {
        type: "paragraph",
        text: "A towering warlord of the synthetic mountains.",
      },
    ],
    scores: { str: 20, dex: 12, con: 16, int: 10, wis: 12, cha: 12 },
    stats: {
      creature_type: "Medium humanoid (orc)",
      armor_class: "18 (plate)",
      hit_points: "93 (11d8 + 33)",
      speed: "30 ft.",
      saving_throws: "Con +6, Wis +3",
      damage_resistances:
        "bludgeoning, piercing, and slashing from nonmagical attacks",
      damage_vulnerabilities: "",
      damage_immunities: "",
      condition_immunities: "charmed; trapped by fairy bargains",
      skills: "Intimidation +6, Stealth +3",
      senses: "darkvision 60 ft., passive Perception 11",
      languages: "Common, Orc",
      challenge: "4 (1,100 XP, proficiency bonus +2)",
      challenge_rating: "4",
      proficiency_bonus: "+2",
    },
    traits: [
      {
        name: "Magic Resistance",
        body: [
          {
            type: "paragraph",
            text: "The chief has advantage on saving throws against spells.",
          },
        ],
      },
    ],
    reactions: [
      {
        name: "Parry",
        body: [
          {
            type: "paragraph",
            text: "The chief adds 2 to its AC against one melee attack that would hit it.",
          },
        ],
      },
      {
        name: "Redirect Attack",
        body: [
          {
            type: "paragraph",
            text: "When a creature the chief can see misses it with a melee attack, the chief can use its reaction to make the attack hit another creature within 5 feet.",
          },
        ],
      },
    ],
    provenance: prov,
  });
  const payload = mapEntry(chief, "b".repeat(16))!;
  const d = () => payload.data as any;

  function npc(stats: Record<string, string>) {
    return mapEntry(entry({ ...chief, stats }), "b".repeat(16))!.data
      .system as Record<string, any>;
  }

  it("bumps the mapper version so stale payloads re-upload", () => {
    // 1.10: biography is flavor-only, RollTable results use name/range
    // (v13+ schema). 1.13: languages move to system.traits.languages and
    // table results split printed heading (name) from body (description).
    // 1.14: printed skill-proficiency choices map to live CONFIG.DND5E
    // skill keys (advancement emitted only when every option resolves).
    // 1.17: printed AC uses the flat calc mode, printed saving throws become
    // abilities.x.save flat bonuses, LOTR5e skill labels resolve, Occupation
    // / Distinctive Features surface in biography, Action/Reaction labels
    // prefix feature descriptions, (N/day) use counters, non-weapon actions
    // like Multiattack become feat items instead of being dropped. 1.18:
    // those P26 fields written in their real dnd5e 6.x shapes — printed
    // saves ride abilities.x.save.roll.bonus (a plain number was stripped
    // by the schema), (N/day) counters use the UsesField
    // (uses.max/spent/recovery), and v6 feats carry no activation field.
    // 1.19: Actions/Reactions become real dnd5e 6.x activities (utility /
    // attack activities with valid 16-char ids and activation types) so the
    // sheet groups them instead of dumping every item in Features; the
    // printed-type labels come out of descriptions.
    expect(MAPPER_VERSION).toBe("1.26");
  });

  it("maps damage resistances to native traits.dr, qualifying nonmagical clauses", () => {
    const dr = d().system.traits.dr;
    // P26.2 (defect-audit D4): "bludgeoning, piercing, and slashing from
    // nonmagical attacks" is dnd5e's qualified form — physical types plus
    // the mgc bypass. It is no longer dropped, and never recorded
    // unqualified.
    expect(dr.value).toEqual(["bludgeoning", "piercing", "slashing"]);
    expect(dr.bypasses).toEqual(["mgc"]);
    expect(
      npc({ damage_resistances: "fire, cold; piercing and slashing from iron" })
        .traits.dr.value,
    ).toEqual(["cold", "fire"]);
    expect(
      npc({ condition_immunities: "paralysed, stunned" }).traits.ci.value,
    ).toEqual(["paralyzed", "stunned"]);
    // A qualifier that cannot map to a bypasses tag ("from iron", "from
    // silvered or magical attacks" — reversed polarity) keeps the clause
    // unmechanised rather than asserting an unconditional immunity.
    expect(
      npc({
        damage_immunities: "bludgeoning from silvered or magical attacks",
      }).traits.di.value,
    ).toEqual([]);
    expect(dr.custom).toBe("");
    // Nothing matched for vulnerabilities/immunities → native fields absent.
    expect(d().system.traits.dv).toBeUndefined();
    expect(d().system.traits.di).toBeUndefined();
  });

  it("maps rest-recovery and recharge wordings into the UsesField (P26.2 D5)", () => {
    const withUsage = (usage: {
      value: number;
      per: string;
      formula?: string;
    }) =>
      mapEntry(
        entry({
          ...chief,
          traits: [
            {
              name: "YELL OF TRIUMPH",
              body: [{ type: "paragraph", text: "d3+1 temporary hit points." }],
              usage,
            },
          ],
        }),
        "b".repeat(16),
      )!.data as any;
    // "(Recharges after a Long rest)" → the long-rest recovery period.
    expect(
      withUsage({ value: 1, per: "long" }).items.find(
        (i: any) => i.name === "YELL OF TRIUMPH",
      ).system.uses,
    ).toMatchObject({
      max: "1",
      recovery: [{ period: "lr", type: "recoverAll" }],
    });
    // "(Recharge 5–6)" → the native recharge period carrying its printed
    // range minimum (the engine defaults to 6 without the formula).
    expect(
      withUsage({ value: 1, per: "recharge", formula: "5" }).items.find(
        (i: any) => i.name === "YELL OF TRIUMPH",
      ).system.uses,
    ).toMatchObject({
      max: "1",
      recovery: [{ period: "recharge", type: "recoverAll", formula: "5" }],
    });
  });

  it("maps condition immunities, ignoring unmatched prose in the native field", () => {
    const ci = d().system.traits.ci;
    expect(ci.value).toEqual(["charmed"]);
    expect(ci.custom).toBe("");
  });

  it("keeps unmatched stat prose out of the biography and verbatim in the flags", () => {
    const d0 = d();
    const bio: string = d0.system.details.biography.value;
    // Mechanics never reach the Details tab, matched or not; the sheet renders
    // what it can natively and the printed lines stay in structured flags.
    for (const mechanic of [
      "Damage Resistances",
      "Condition Immunities",
      "Saving Throws",
      "Proficiency Bonus",
      "bludgeoning",
      "trapped by fairy bargains",
      "Con +6",
      "+2",
    ])
      expect(bio).not.toContain(mechanic);
    const stats = d0.flags[FLAG_KEY].structured.stats;
    expect(stats.damage_resistances).toBe(
      "bludgeoning, piercing, and slashing from nonmagical attacks",
    );
    expect(stats.condition_immunities).toBe(
      "charmed; trapped by fairy bargains",
    );
    expect(stats.saving_throws).toBe("Con +6, Wis +3");
    expect(stats.proficiency_bonus).toBe("+2");
    // What maps natively is on the sheet field, matched values only.
    expect(d0.system.traits.ci.value).toEqual(["charmed"]);
  });

  it("maps printed creature size", () => {
    expect(npc({ creature_type: "Tiny beast" }).traits.size).toBe("tiny");
    expect(npc({ creature_type: "Large beast" }).traits.size).toBe("lg");
    expect(npc({ creature_type: "Gargantuan dragon" }).traits.size).toBe("grg");
  });
  it("reads details.cr from stats.challenge_rating", () => {
    expect(d().system.details.cr).toBe(4);
    expect(
      npc({ challenge_rating: "1/8", challenge: "1/8 (25 XP)" }).details.cr,
    ).toBe(0.125);
    expect(
      npc({ challenge_rating: "1/2", challenge: "4 (x)" }).details.cr,
    ).toBe(0.5);
  });

  it("falls back to 0 for non-numeric CR while keeping the raw line in the flags", () => {
    const data = mapEntry(
      entry({
        ...chief,
        stats: {
          ...(chief as any).stats,
          challenge_rating: "See Table 06",
          challenge: "See Table 06",
        },
      }),
      "b".repeat(16),
    )!.data as any;
    expect(data.system.details.cr).toBe(0);
    // The unparseable printed line is not restated in the biography; it is
    // preserved verbatim for round-trip in the structured flags.
    expect(data.system.details.biography.value).not.toContain("See Table 06");
    expect(data.flags[FLAG_KEY].structured.stats.challenge_rating).toBe(
      "See Table 06",
    );
  });

  it("maps reactions to feat items with deterministic ids, like trait items", () => {
    const items = d().items as any[];
    const byName = (n: string) => items.find((i) => i.name === n);
    expect(byName("Parry")?.type).toBe("feat");
    expect(byName("Parry")?.system.description.value).toContain(
      "adds 2 to its AC",
    );
    expect(byName("Redirect Attack")?.system.description.value).toContain(
      "another creature within 5 feet",
    );
    const trait = byName("Magic Resistance")!;
    const parry = byName("Parry")!;
    const redirect = byName("Redirect Attack")!;
    // 16-char alphanumeric ids, deterministic per (entry, section, name).
    expect(trait._id).toMatch(/^[a-z0-9]{16}$/);
    expect(parry._id).toMatch(/^[a-z0-9]{16}$/);
    expect(new Set([trait._id, parry._id, redirect._id]).size).toBe(3);
  });

  it("embeds reactions as items, not in the biography, and keeps them in flags", () => {
    const d0 = d();
    const bio: string = d0.system.details.biography.value;
    // Reactions render as embedded feat items (see the item test); duplicating
    // them in the Details tab would restate the same text twice.
    expect(bio).not.toContain("<h3>Reactions</h3>");
    expect(bio).not.toContain("Parry.</strong>");
    expect(bio).not.toContain("Redirect Attack.</strong>");
    const names = (d0.items as any[]).map((i) => i.name);
    expect(names).toEqual(expect.arrayContaining(["Parry", "Redirect Attack"]));
    expect(d0.flags[FLAG_KEY].structured.reactions).toEqual([
      { name: "Parry" },
      { name: "Redirect Attack" },
    ]);
  });

  it("produces byte-identical Actor children across repeated mappings", () => {
    const again = mapEntry(chief, "b".repeat(16))!;
    const b = again.data as any;
    const a = payload.data as any;
    expect(JSON.stringify(b.items)).toBe(JSON.stringify(a.items));
    expect(JSON.stringify(b.system.traits)).toBe(
      JSON.stringify(a.system.traits),
    );
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });
});

describe("sanitizeHtml allowlist", () => {
  it("keeps allowed tags, drops all others and their attributes", () => {
    const out = sanitizeHtml(
      '<script>alert(1)</script><p onclick="x()">Text <b>bold</b> <a href="y">link</a> <td colspan="4" data-x="1">c</td>',
    );
    expect(out).toContain("<p>Text <b>bold</b>");
    expect(out).toContain("&lt;script&gt;");
    expect(out).toContain('colspan="4"');
    expect(out).not.toContain("onclick");
    expect(out).not.toContain("<a");
  });

  it("escapes raw text leaves so injection is inert", () => {
    expect(sanitizeHtml("<img src=x onerror=alert(1)>")).toBe(
      "&lt;img src=x onerror=alert(1)&gt;",
    );
  });
});

function cultureEntry(extra = {}) {
  return entry({
    ...feature,
    id: "1234567890abcdef",
    kind: "background",
    name: "Cloud Folk",
    tags: ["heroic-culture"],
    skillProficiencies: ["Arcana"],
    toolProficiencies: [],
    body: [
      { type: "heading", text: "Cultural Traits", level: 2 },
      { type: "definition", term: "Size", text: "Your size is Small." },
      {
        type: "definition",
        term: "Speed",
        text: "Your base walking speed is 20 feet.",
      },
    ],
    ...extra,
  });
}

it("passes live proficiency maps to companion documents", () => {
  const e = cultureEntry({
    tags: ["backgrounds"],
    skillProficiencies: ["Hunting", "Old Lore", "Riddle", "Travel"],
    toolProficiencies: ["Pipe"],
    body: [{ type: "paragraph", text: "Native background." }],
  });
  const docs = mapEntries(e, "b".repeat(16), {
    skillKeys: {
      hunting: "hun",
      "old lore": "lor",
      riddle: "rid",
      travel: "tra",
    },
    toolKeys: { pipe: "pipes" },
  });
  const item = docs.find((doc) => doc.documentType === "Item")!;
  const advancement = (item.data as any).system.advancement;
  const cfg = Object.values(advancement)[0].configuration;
  expect(cfg.grants).toEqual([
    "skills:hun",
    "skills:lor",
    "skills:rid",
    "skills:tra",
    "tool:pipes",
  ]);
});

it("uses live proficiency maps for culture advancements", () => {
  const e = cultureEntry({
    body: [
      { type: "heading", text: "Cultural Traits", level: 2 },
      {
        type: "definition",
        term: "Skills",
        text: "You have proficiency in the Hunting skill. You have proficiency in the Old Lore skill. You have proficiency in the Riddle skill. You have proficiency in the Travel skill.",
      },
      {
        type: "definition",
        term: "Tools",
        text: "You have proficiency with Pipe",
      },
    ],
  });
  const docs = mapEntries(e, "b".repeat(16), {
    skillKeys: {
      hunting: "hun",
      "old lore": "lor",
      riddle: "rid",
      travel: "tra",
    },
    toolKeys: { pipe: "pipes" },
  });
  const race = docs.find((doc) => (doc.data as any).type === "race")!;
  const advancement = Object.values((race.data as any).system.advancement);
  const grants = advancement.flatMap(
    (node: any) => node.configuration.grants ?? [],
  );
  expect(grants).toEqual(
    expect.arrayContaining([
      "skills:hun",
      "skills:lor",
      "skills:rid",
      "skills:tra",
      "tool:pipes",
    ]),
  );
});

describe("heroic-culture companion items", () => {
  it("plans a race item next to the culture journal", () => {
    const e = cultureEntry();
    const plan = planImport(
      {
        bundleId: "b".repeat(16),
        entries: [e],
        hashes: new Map([[e.id, "d".repeat(64)]]),
      },
      [],
    );
    expect(plan.create.map((p) => p.documentType).sort()).toEqual([
      "Item",
      "JournalEntry",
    ]);
    const item = plan.create.find((p) => p.documentType === "Item")!;
    expect((item.data as any).type).toBe("race");
    expect((item.data as any).flags[FLAG_KEY].entryId).toBe(`${e.id}:culture`);
    expect(mapEntry(e, "b".repeat(16))!.documentType).toBe("JournalEntry");
  });
  it("keeps companion identity separate from the journal identity", () => {
    const docs = mapEntries(cultureEntry(), "b".repeat(16));
    expect(docs).toHaveLength(2);
    expect(docs[0].data.flags).not.toBe(docs[1].data.flags);
    const journalFlags = docs[0].data.flags as Record<string, TomeshareFlags>;
    journalFlags[FLAG_KEY]!.contentHash = "f".repeat(64);
    expect(
      (docs[1].data.flags as Record<string, TomeshareFlags>)[FLAG_KEY]
        .contentHash,
    ).toBeUndefined();
  });
  it("limits a per-pack plan to that document type", () => {
    const e = cultureEntry();
    const bundle = {
      bundleId: "b".repeat(16),
      entries: [e],
      hashes: new Map([[e.id, "d".repeat(64)]]),
    };
    const items = planImport(bundle, [], { documentType: "Item" });
    expect(items.create.map((p) => p.documentType)).toEqual(["Item"]);
    expect(items.skip).toEqual([]);
  });
  it("indexes companions under the culture id and updates them in place", () => {
    const e = cultureEntry();
    const plan = planImport(
      {
        bundleId: "b".repeat(16),
        entries: [e],
        hashes: new Map([[e.id, "d".repeat(64)]]),
      },
      [],
    );
    expect(planIndex(plan.create)).toEqual({
      [e.id]: [e.id, `${e.id}:culture`],
    });
    const existing = plan.create.map((p) => ({
      _id: p.documentType === "Item" ? "item-id" : "journal-id",
      liveHash: "d".repeat(64),
      flags: {
        [FLAG_KEY]: {
          entryId: (p.data as any).flags[FLAG_KEY].entryId,
          mapperVersion: MAPPER_VERSION,
          bundleId: "b".repeat(16),
          contentHash: "d".repeat(64),
          baselineHash: "d".repeat(64),
        },
      },
    }));
    const again = planImport(
      {
        bundleId: "b".repeat(16),
        entries: [e],
        hashes: new Map([[e.id, "d".repeat(64)]]),
      },
      existing,
    );
    expect(again.skip.every((s) => s.reason === "unchanged")).toBe(true);
    expect(planIndex(again.update)).toEqual({});
    const changed = {
      ...e,
      body: [...e.body, { type: "paragraph", text: "Extra grant." } as never],
    };
    const upd = planImport(
      {
        bundleId: "b".repeat(16),
        entries: [changed],
        hashes: new Map([[changed.id, "e".repeat(64)]]),
      },
      existing,
    );
    expect(upd.update.map((u) => u._id).sort()).toEqual([
      "item-id",
      "journal-id",
    ]);
  });
});

describe("planImport (duplicate-safe)", () => {
  const bundle = {
    hashes: new Map([[feature.id, "d".repeat(64)]]),
    bundleId: "b".repeat(16),
    entries: [feature],
  };
  const existingFor = (bundleId: string) => [
    { _id: "abc123", flags: { [FLAG_KEY]: { entryId: feature.id, bundleId } } },
  ];

  it("creates when no identity match exists", () => {
    const plan = planImport(bundle, []);
    expect(plan.create).toHaveLength(1);
    expect(plan.update).toHaveLength(0);
  });

  const hash = "d".repeat(64);
  const tracked = (
    liveHash = hash,
    contentHash = hash,
    mapperVersion?: string,
  ) => [
    {
      _id: "abc123",
      liveHash,
      flags: {
        [FLAG_KEY]: {
          entryId: feature.id,
          bundleId: bundle.bundleId,
          contentHash,
          baselineHash: hash,
          ...(mapperVersion === undefined
            ? {}
            : { mapperVersion: mapperVersion || undefined }),
        },
      },
    },
  ];
  const source = { ...bundle, hashes: new Map([[feature.id, hash]]) };
  it("skips unchanged content even across bundles", () => {
    expect(
      planImport(
        { ...source, bundleId: "c".repeat(16) },
        tracked(hash, hash, MAPPER_VERSION),
      ).skip[0]?.reason,
    ).toBe("unchanged");
  });
  it("re-uploads documents written by an older mapper", () => {
    // A stale (or absent) mapperVersion means the on-disk payload may
    // predate current mapping rules: same source, new output must land.
    expect(planImport(source, tracked(hash, hash, "0.1")).update[0]?._id).toBe(
      "abc123",
    );
    expect(planImport(source, tracked(hash, hash)).update[0]?._id).toBe(
      "abc123",
    );
  });
  it("updates corrected content in the same bundle", () => {
    expect(
      planImport(source, tracked(hash, "e".repeat(64))).update[0]?._id,
    ).toBe("abc123");
  });
  it("protects local changes when the source changes", () => {
    expect(
      planImport(source, tracked("f".repeat(64), "e".repeat(64))).skip[0]
        ?.reason,
    ).toBe("local_edit");
  });
  it("protects legacy docs even across bundles", () => {
    expect(
      planImport(source, existingFor("c".repeat(16))).skip[0]?.reason,
    ).toBe("no_baseline");
  });
  it("refuses ambiguous matches", () => {
    expect(
      planImport(source, [...tracked(), ...tracked()]).skip[0]?.reason,
    ).toBe("ambiguous");
  });

  it("reports protected documents stranded on an older mapper (P27.2 follow-up)", () => {
    // A local edit with an old mapper stamp will not be rewritten by this
    // import: the stranding must surface instead of hiding behind the skip.
    const localOld = planImport(
      source,
      tracked("f".repeat(64), "e".repeat(64), "0.9"),
    );
    expect(localOld.skip[0]?.reason).toBe("local_edit");
    expect(localOld.stale).toEqual([
      {
        entryId: feature.id,
        reason: "local_edit",
        liveMapperVersion: "0.9",
      },
    ]);
    // Same protection, current stamp: not stranded.
    expect(
      planImport(
        source,
        tracked("f".repeat(64), "e".repeat(64), MAPPER_VERSION),
      ).stale,
    ).toEqual([]);
    // A legacy document without any stamp is stranded too.
    const legacy = planImport(source, existingFor("c".repeat(16)));
    expect(legacy.skip[0]?.reason).toBe("no_baseline");
    expect(legacy.stale[0]).toMatchObject({
      reason: "no_baseline",
      liveMapperVersion: null,
    });
    // An unchanged document cannot be stranded: that branch already
    // requires the current stamp.
    expect(
      planImport(source, tracked(hash, hash, MAPPER_VERSION)).stale,
    ).toEqual([]);
  });

  it("never duplicates within one bundle", () => {
    const dup = { ...bundle, entries: [feature, feature] };
    const plan = planImport(dup, []);
    expect(plan.create).toHaveLength(1);
    expect(plan.skip).toEqual([
      { entryId: feature.id, reason: "duplicate_in_bundle" },
    ]);
  });
});

describe("formatCitation", () => {
  it("renders single and ranged pages", () => {
    expect(formatCitation(prov as never)).toBe(
      "Synthetic Testbook, pp. 12, 13–14",
    );
  });
});

describe("P26: printed saves, flat AC, LOTR skills, biography facts, action labels, uses", () => {
  const twin = entry({
    id: "9999999999999998",
    kind: "adversary",
    name: "Elladan",
    body: [{ type: "paragraph", text: "One of the twin sons of Elrond." }],
    scores: { str: 14, dex: 14, con: 14, int: 14, wis: 14, cha: 14 },
    stats: {
      creature_type: "Medium humanoid (Elf)",
      armor_class: "19 (elven-mail)",
      hit_points: "78",
      speed: "30 ft.",
      saving_throws: "Str +5, Con +5, Int +4, Cha +3",
      skills:
        "Animal Handling +5, Athletics +5, Explore +8, Hunting +8, Old Lore +4, Perception +8, Stealth +7, Travel +5, Riddle +6, Medicine +6",
      occupation: "Captain of the Guard of Rivendell",
      distinctive_features: "Bold, Wary",
      senses: "passive Perception 18",
      languages: "Elvish, Westron",
      challenge: "7",
      challenge_rating: "7",
    },
    traits: [
      {
        name: "MIGHT OF THE FIRSTBORN",
        body: [
          {
            type: "paragraph",
            text: "Once per day, he may reroll a failed saving throw.",
          },
        ],
        usage: { value: 1, per: "day" },
      },
    ],
    attacks: [
      {
        name: "MULTIATTACK",
        body: [
          {
            type: "paragraph",
            text: "He makes two attacks with his sword.",
          },
        ],
      },
      {
        name: "Sword",
        toHit: "+8",
        damage: "1d8+3 slashing",
        usage: { value: 2, per: "day" },
        body: [
          {
            type: "paragraph",
            text: "Melee Weapon Attack: +8 to hit. Hit: 8 (1d8 + 3) slashing damage.",
          },
        ],
      },
    ],
    reactions: [
      {
        name: "PARRY",
        body: [{ type: "paragraph", text: "He adds 2 to his AC." }],
      },
    ],
    provenance: prov,
  });
  const sys = () => mapEntry(twin, "b".repeat(16))!.data.system as any;
  const doc = () => mapEntry(twin, "b".repeat(16))!.data as any;

  it("stores printed saving throws as flat modifiers over the ability mod", () => {
    const s = sys();
    // str 14 = +2 mod; printed +5 → stored flat bonus +3 over the mod
    // (dnd5e 6.x save is a RollConfigField; the persisted addend is
    // save.roll.bonus — save.bonus/save.value are derived at prepare).
    expect(s.abilities.str.save).toEqual({ roll: { bonus: "3" } });
    expect(s.abilities.con.save).toEqual({ roll: { bonus: "3" } });
    expect(s.abilities.int.save).toEqual({ roll: { bonus: "2" } });
    expect(s.abilities.cha.save).toEqual({ roll: { bonus: "1" } });
    expect(s.abilities.dex.save).toBeUndefined();
  });

  it("puts printed AC into the flat calc mode, not the inert override", () => {
    expect(sys().attributes.ac).toMatchObject({
      calc: "flat",
      flat: 19,
    });
  });

  it("maps LOTR5e skill labels to their live CONFIG keys with flat bonuses", () => {
    const sk = sys().skills;
    // All these labels are absent from the dnd5e default CONFIG and were
    // silently dropped before P26.
    expect(Object.keys(sk).sort()).toEqual(
      [
        "ani",
        "ath",
        "exp",
        "hun",
        "lor",
        "mdc",
        "prc",
        "rid",
        "ste",
        "tra",
      ].sort(),
    );
    // Explore +8 with wis 14 (+2) at CR 7 (pb +3) → delta 6 = 2×pb, so it
    // encodes as double proficiency; Old Lore +4 is a nonstandard total and
    // must stay a flat +2 roll bonus.
    expect(sk.exp).toMatchObject({ ability: "wis", value: 2 });
    expect(sk.lor).toMatchObject({ roll: { bonus: "2" } });
    // Proficiency-shaped skills must still EMIT an empty roll.bonus:
    // pack updates deep-merge, and a skill that was flat-bonus before an
    // ability-score correction would otherwise keep its stale bonus and
    // render double-counted on the sheet (P32 live regression).
    expect(sk.exp.roll).toEqual({ bonus: "" });
    expect(sk.rid.ability).toBe("int");
    expect(sk.mdc.ability).toBe("int");
  });

  it("surfaces occupation and distinctive features in the biography", () => {
    const bio: string = sys().details.biography.value;
    expect(bio).toContain("Captain of the Guard of Rivendell");
    expect(bio).toContain("Bold, Wary");
    expect(bio.indexOf("Occupation")).toBeLessThan(bio.indexOf("twin sons"));
  });

  it("gives actions and reactions real activities so the sheet splits sections", () => {
    const items = doc().items as any[];
    const activityOf = (i: any) =>
      Object.values(i.system.activities ?? {})[0] as any;
    const activityIdPattern = /^[a-z0-9]{16}$/;
    const multi = items.find((i) => i.name === "MULTIATTACK");
    expect(multi).toBeDefined();
    expect(multi.type).toBe("feat");
    const multiAct = activityOf(multi);
    expect(multiAct.type).toBe("utility");
    expect(multiAct.activation).toEqual({ type: "action", scalar: false });
    expect(multiAct._id).toMatch(activityIdPattern);
    const sword = items.find((i) => i.name === "Sword");
    const swordAct = activityOf(sword);
    expect(swordAct.type).toBe("attack");
    expect(swordAct.activation.type).toBe("action");
    expect(swordAct._id).toMatch(activityIdPattern);
    const parry = items.find((i) => i.name === "PARRY");
    const parryAct = activityOf(parry);
    expect(parryAct.type).toBe("utility");
    expect(parryAct.activation.type).toBe("reaction");
    // Passive traits carry no activity — they belong in Features.
    const trait = items.find((i) => i.name === "MIGHT OF THE FIRSTBORN");
    expect(trait.system.activities).toBeUndefined();
    // The printed type labels are gone; grouping is the system's job.
    expect(multi.system.description.value).not.toMatch(/<strong>Action/);
    expect(parry.system.description.value).not.toMatch(/<strong>Reaction/);
  });

  it("carries (N/day) use counters into the feature's usage tracker", () => {
    const might = (doc().items as any[]).find(
      (i) => i.name === "MIGHT OF THE FIRSTBORN",
    );
    // dnd5e 6.x UsesField: max formula + recovery period.
    expect(might.system.uses).toMatchObject({
      max: "1",
      spent: 0,
      recovery: [{ period: "day", type: "recoverAll" }],
    });
  });

  it("carries (N/day) counters on weapon attacks too, not just traits", () => {
    const sword = (doc().items as any[]).find((i) => i.name === "Sword");
    expect(sword.system.uses).toMatchObject({
      max: "2",
      spent: 0,
      recovery: [{ period: "day", type: "recoverAll" }],
    });
  });

  it("accepts the English-edition ARMOUR CLASS spelling", () => {
    const stats = (twin as any).stats;
    const e = entry({
      ...twin,
      stats: { ...stats, armour_class: "22 (mithril-shirt)" },
    });
    delete (e as any).stats.armor_class;
    const ac = (mapEntry(e, "b".repeat(16))!.data as any).system.attributes.ac;
    expect(ac).toMatchObject({ calc: "flat", flat: 22 });
  });

  it("produces the same payload twice (stable ids survive the rework)", () => {
    expect(doc().items.map((i: any) => i._id)).toEqual(
      mapEntry(twin, "b".repeat(16))!.data.items.map((i: any) => i._id),
    );
  });
});
