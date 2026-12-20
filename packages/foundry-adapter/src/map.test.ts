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

describe("journal / table / actor mappings", () => {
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
        body: [],
        results: [
          { text: "<b onclick=bad>Alpha</b>", weight: 2 },
          { text: "Beta", weight: 1 },
        ],
      }),
      "b".repeat(16),
    )!;
    expect(p.documentType).toBe("RollTable");
    const d = p.data as any;
    expect(d.formula).toBe("1d3");
    expect(d.results).toMatchObject([
      { type: "text", description: "<b>Alpha</b>", weight: 2 },
      { type: "text", description: "Beta", weight: 1 },
    ]);
    expect(d.results.map((r: any) => r.range)).toEqual([
      [1, 2],
      [3, 3],
    ]);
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
    expect(sys.attributes.ac.override).toBe(13);
    expect(sys.attributes.hp.max).toBe(45);
    expect(sys.attributes.movement.speeds.walk).toBe(30);
    expect(sys.attributes.movement.speeds.climb).toBe(30);
    expect(sys.attributes.senses.ranges.darkvision).toBe(60);
    expect(sys.skills).toEqual({
      ste: { ability: "dex", value: 1 },
      sur: { ability: "wis", value: 1 },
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

  it("uses CR for expertise, preserves unusual bonuses and ignores unknown keys", () => {
    const sys = npc({
      challenge: "5",
      skills:
        "Sleight of Hand +9, perception +3, Animal Handling -1, Explore +7",
      senses: "passive Perception 15",
    });
    expect(sys.skills).toEqual({
      slt: { ability: "dex", value: 2 },
      prc: { ability: "wis", value: 1, bonuses: { passive: "2" } },
      ani: { ability: "wis", value: 0, roll: { bonus: "-1" } },
    });
    expect(sys.details.biography.value).toContain("Explore +7");
  });

  it("keeps extra stats and attack prose in sanitized biography HTML", () => {
    const sys = npc({ saving_throws: "Dex +5", speed: "Fly 40 ft." });
    expect(sys.attributes.movement.speeds).toEqual({ fly: 40 });
    expect(sys.details.biography.value).toContain(
      "Saving Throws.</strong> Dex +5",
    );
    expect(sys.details.biography.value).toContain("reach 5 ft.");
  });

  it("embeds trait items and renders full stat block in biography", () => {
    const d = payload.data as any;
    expect(d.items).toHaveLength(2);
    expect(d.items[1].name).toBe("Claws");
    expect(d.items[1].system.description.value).toContain("reach 5 ft.");
    expect(Object.values(d.items[1].system.activities)).toMatchObject([
      { type: "attack" },
    ]);
    expect(d.items[0].name).toBe("Burrowing Sense");
    expect(d.items[0].system.description.value).toContain("tremorsense");
    expect(d.system.details.biography.value).toContain("Burrowing Sense");
    expect(d.system.details.biography.value).toContain("Claws");
    expect(d.system.details.biography.value).toContain(
      "10 (2d6 + 3) piercing damage",
    );
    expect(d.system.details.biography.value).toContain("darkvision 60 ft.");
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
    expect(MAPPER_VERSION).toBe("1.8");
  });

  it("maps damage resistances to native traits.dr with template-valid values only", () => {
    const dr = d().system.traits.dr;
    expect(dr.value).toEqual([]);
    expect(
      npc({ damage_resistances: "fire, cold; piercing and slashing from iron" })
        .traits.dr.value,
    ).toEqual(["cold", "fire"]);
    expect(
      npc({ condition_immunities: "paralysed, stunned" }).traits.ci.value,
    ).toEqual(["paralyzed", "stunned"]);
    expect(dr.custom).toBe("");
    expect(dr.bypasses).toEqual([]);
    // Nothing matched for vulnerabilities/immunities → native fields absent.
    expect(d().system.traits.dv).toBeUndefined();
    expect(d().system.traits.di).toBeUndefined();
  });

  it("maps condition immunities, ignoring unmatched prose in the native field", () => {
    const ci = d().system.traits.ci;
    expect(ci.value).toEqual(["charmed"]);
    expect(ci.custom).toBe("");
  });

  it("keeps unmatched strings prose-only in the biography with proper labels", () => {
    const bio: string = d().system.details.biography.value;
    expect(bio).toContain("Damage Resistances.</strong> bludgeoning");
    expect(bio).toContain(
      "Condition Immunities.</strong> charmed; trapped by fairy bargains",
    );
    expect(bio).toContain("Saving Throws.</strong> Con +6, Wis +3");
    expect(bio).toContain("Proficiency Bonus.</strong> +2");
  });

  it("maps printed creature size", () => {
    expect(npc({ creature_type: "Large beast" }).traits.size).toBe("lg");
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

  it("falls back to 0 for non-numeric CR while keeping the raw line in biography", () => {
    const sys = npc({
      challenge_rating: "See Table 06",
      challenge: "See Table 06",
    });
    expect(sys.details.cr).toBe(0);
    expect(sys.details.biography.value).toContain("See Table 06");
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

  it("renders a Reactions section in the biography and keeps reactions in flags", () => {
    const bio: string = d().system.details.biography.value;
    expect(bio).toContain("<h3>Reactions</h3>");
    expect(bio).toContain("Parry.</strong>");
    expect(bio).toContain("Redirect Attack.</strong>");
    expect(d().flags[FLAG_KEY].structured.reactions).toEqual([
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
