import { afterEach, expect, it, vi } from "vitest";
import { ensureCultureGrants } from "../apps/foundry-module/src/creator-culture-grants.js";

afterEach(() => vi.unstubAllGlobals());
function race(name: string, names: string[] = []) {
  return {
    synthetic: true,
    type: "race",
    name,
    flags: {
      tomeshare: {
        schemaVersion: 1,
        entryId: name + ":culture",
        bundleId: "test",
        creatorReview: {
          features: names,
          details: names.map((name) => ({
            name,
            level: 0,
            body: `<p>Test ${name}</p>`,
          })),
        },
      },
    },
    system: { source: { custom: "Test source" } },
  };
}
type Item = { name: string; type: string };
function sheet(items: Item[] = []) {
  return {
    items,
    system: { skills: {}, tools: {} },
    update: vi.fn(),
    createEmbeddedDocuments: vi.fn(async (_kind: string, docs: Item[]) => {
      items.push(...docs);
      return docs;
    }),
  };
}
it("adds only missing fixed feats from the embedded culture, without replaying native choices", async () => {
  const hobbit = race("Hobbits of the Shire", [
    "Hobbit Elusiveness",
    "Hobbit-sense",
    "Pipe-weed Lore",
    "Unobtrusive",
    "Subculture",
    "Riverside Dweller",
  ]);
  const actor = sheet([hobbit, { type: "feat", name: "Hobbit Elusiveness" }]);
  await ensureCultureGrants(actor, hobbit);
  expect(actor.items.slice(2).map((i) => i.name)).toEqual([
    "Hobbit-sense",
    "Pipe-weed Lore",
    "Unobtrusive",
  ]);
  expect(actor.items[3]).toMatchObject({
    type: "feat",
    system: {
      type: { value: "race" },
      description: { value: "<p>Test Pipe-weed Lore</p>" },
      source: { custom: "Test source" },
    },
  });
  await ensureCultureGrants(actor, hobbit);
  expect(actor.createEmbeddedDocuments).toHaveBeenCalledTimes(1);
});

it("backfills pipe proficiency on existing imports even with a native feat, never lowering expertise", async () => {
  const bree = race("Men of Bree", [
    "Pipe-weed Lore",
    "See Through a Brick Wall in Time",
    "Starting Virtue",
  ]);
  const actor = sheet([bree, { type: "feat", name: "Pipe-weed Lore" }]);
  await ensureCultureGrants(actor, bree);
  expect(actor.items.slice(2).map((i) => i.name)).toEqual([
    "See Through a Brick Wall in Time",
  ]);
  expect(actor.update).toHaveBeenCalledWith(
    expect.objectContaining({ "system.tools.pipes.value": 1 }),
  );
  actor.system.tools = { pipes: { value: 2 } };
  await ensureCultureGrants(actor, bree);
  expect(actor.update).toHaveBeenCalledTimes(1);
});

const elf = [
  "Elvish Dreams",
  "Elven-skill",
  "Immortal Folk",
  "Keen Eyes of the Elves",
];
it.each([
  [
    "High Elves",
    [
      "High-elven Lore",
      "Fading Years of the Eldar",
      "Skilled in Words and Craft",
      "Extra Language",
    ],
  ],
  ["Wood-elves", ["Silvan Folk"]],
] as const)(
  "inherits only base elf feats, perception, size, speed and languages for %s",
  async (name, traits) => {
    const core = race("Elves of Lindon", [...elf, "Subculture", "Elven-lore"]);
    const pack = {
      collection: "world.core",
      metadata: { packageType: "world" },
      documentName: "Item",
      visible: true,
      testUserPermission: () => true,
      getIndex: async () => [{ _id: "core", ...core }],
      getDocument: async () => core,
    };
    vi.stubGlobal("game", { packs: new Map([[pack.collection, pack]]) });
    const culture = { ...race(name, [...traits]), update: vi.fn() };
    const actor = {
      ...sheet([culture]),
      system: { traits: { languages: { custom: "Old, Quenya" } }, skills: {} },
    };
    await ensureCultureGrants(actor, culture);
    expect(
      actor.items
        .slice(1)
        .map((i) => i.name)
        .sort(),
    ).toEqual([...traits, ...elf].sort());
    expect(actor.items.find((i) => i.name === elf[0])).toMatchObject({
      system: { description: { value: "<p>Test Elvish Dreams</p>" } },
    });
    expect(culture.update).toHaveBeenCalledWith({
      "system.movement.speeds.walk": "30",
      "system.movement.units": "ft",
    });
    expect(actor.update).toHaveBeenCalledWith({
      "system.skills.prc.value": 1,
      "system.traits.size": "med",
      "system.traits.languages.custom": "Old, Quenya, Westron, Sindarin",
    });
  },
);

it("reads old race companion definitions without a review snapshot and stops before the branch", async () => {
  const legacy = {
    ...race("Hobbits of the Shire"),
    system: {
      description: {
        value:
          "<h2>Cultural Traits</h2><p><strong>Speed.</strong> Example</p><p><strong>Pipe-weed Lore.</strong> Test pipes</p><p><strong>Subculture.</strong> Test</p><p><strong>Other.</strong> Example</p>",
      },
    },
  };
  const actor = sheet([legacy]);
  await ensureCultureGrants(actor, legacy);
  expect(actor.items.slice(1)).toMatchObject([
    {
      name: "Pipe-weed Lore",
      system: { description: { value: "<p>Test pipes</p>" } },
    },
  ]);
});

it.each([
  ["Bardings", "Archers of Dale", "Great Bow"],
  ["Dwarves of Durin’s Folk", "Axes of the Dwarves", "Mattock"],
])(
  "preserves unmapped %s weapon proficiency as a custom trait without granting all martial weapons",
  async (name, feature, weapon) => {
    const culture = race(name, [feature]);
    const actor = {
      ...sheet([culture]),
      system: {
        traits: {
          weaponProf: {
            value: new Set(["battleaxe", "greataxe"]),
            custom: "Other",
          },
        },
      },
    };
    await ensureCultureGrants(actor, culture);
    expect(actor.update).toHaveBeenCalledWith({
      "system.traits.weaponProf.custom": "Other, " + weapon,
    });
    actor.system.traits.weaponProf.value.add("mar");
    await ensureCultureGrants(actor, culture);
    expect(actor.update).toHaveBeenCalledTimes(1);
  },
);

it("supports Keepers alone without borrowing restricted text, overwriting native skills or reapplying the same bonuses", async () => {
  const getDocument = vi.fn();
  vi.stubGlobal("game", {
    packs: new Map([
      [
        "world.secret",
        {
          metadata: { packageType: "world" },
          documentName: "Item",
          visible: false,
          getDocument,
        },
      ],
    ]),
  });
  const culture = {
    ...race("Wood-elves", ["Silvan Folk"]),
    system: { movement: { speeds: { walk: "30" } } },
    update: vi.fn(),
  };
  const actor = {
    ...sheet([culture]),
    system: {
      skills: { prc: { value: 2 } },
      traits: { size: "med", languages: { custom: "Westron, Sindarin" } },
    },
  };
  await ensureCultureGrants(actor, culture);
  expect(getDocument).not.toHaveBeenCalled();
  expect(actor.update).not.toHaveBeenCalled();
  expect(culture.update).not.toHaveBeenCalled();
  expect(actor.items.find((i) => i.name === "Elven-skill")).toMatchObject({
    system: {
      description: { value: "" },
      uses: {
        max: "@prof",
        spent: 0,
        recovery: [{ period: "lr", type: "recoverAll" }],
      },
    },
  });
});
