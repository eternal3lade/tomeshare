import { afterEach, expect, it, vi } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { ContentEntry } from "@tomeshare/schema";
import { mapEntries } from "../packages/foundry-adapter/src/map.ts";
import { planBackground } from "../apps/foundry-module/src/creator-background-choices.js";

afterEach(() => vi.unstubAllGlobals());

const row = {
  synthetic: true,
  entry: "synthetic:background",
  name: "Synthetic background",
};
const actor = { synthetic: true, system: { details: { level: 1 } }, items: [] };

function background(advancement) {
  return {
    synthetic: true,
    name: row.name,
    type: "background",
    system: { advancement },
    flags: { tomeshare: { entryId: row.entry, bundleId: "synthetic" } },
  };
}

function installManager(data) {
  const steps = Object.values(data.system.advancement).map((node) => ({
    type: "forward",
    flow: { advancement: node, level: node.level ?? 0 },
  }));
  const manager = { steps, render: vi.fn() };
  const forNewItem = vi.fn(() => manager);
  vi.stubGlobal("dnd5e", {
    applications: { advancement: { AdvancementManager: { forNewItem } } },
  });
  return { manager, forNewItem };
}

it("returns no descriptors for fixed background advancements without rendering", async () => {
  const data = background({
    fixed: {
      _id: "fixed",
      type: "Trait",
      level: 0,
      configuration: { grants: ["skills:ath"], choices: [] },
    },
  });
  const { manager, forNewItem } = installManager(data);
  await expect(planBackground(actor, row, data)).resolves.toEqual([]);
  expect(forNewItem).toHaveBeenCalledWith(actor, data, {
    automaticApplication: true,
  });
  expect(manager.render).not.toHaveBeenCalled();
});

it("treats a singleton trait pool as fixed", async () => {
  const data = background({
    fixed: {
      _id: "fixed",
      type: "Trait",
      level: 0,
      configuration: {
        grants: [],
        choices: [{ count: 1, pool: ["skills:ath"] }],
      },
    },
  });
  installManager(data);
  await expect(planBackground(actor, row, data)).resolves.toEqual([]);
});

it("plans skill and tool choices from native manager steps", async () => {
  const data = background({
    pick: {
      _id: "pick",
      type: "Trait",
      level: 0,
      configuration: {
        grants: ["skills:dec"],
        choices: [{ count: 1, pool: ["skills:ath", "tool:art:smith"] }],
      },
    },
  });
  installManager(data);
  const choices = await planBackground(actor, row, data);
  expect(choices).toHaveLength(1);
  expect(choices[0]).toMatchObject({ id: "pick", type: "Trait", count: 1 });
  expect(choices[0]!.options.map((option) => option.value)).toEqual([
    "skills:ath",
    "tool:art:smith",
  ]);
  expect(choices[0]!.options.every((option) => option.label)).toBe(true);
});

it("plans ASI choices and treats fixed ASI and hit points as automatic", async () => {
  const data = background({
    asi: {
      _id: "asi",
      type: "AbilityScoreImprovement",
      level: 0,
      configuration: { points: 1, fixed: { wis: 1 }, locked: ["int"] },
    },
    fixedAsi: {
      _id: "fixedAsi",
      type: "AbilityScoreImprovement",
      level: 0,
      configuration: { points: 0, fixed: { con: 1 }, locked: [] },
    },
    hp: { _id: "hp", type: "HitPoints", level: 1, configuration: {} },
  });
  installManager(data);
  const choices = await planBackground(actor, row, data);
  expect(choices).toHaveLength(1);
  expect(choices[0]).toMatchObject({
    id: "asi",
    type: "AbilityScoreImprovement",
    count: 1,
  });
  expect(choices[0]!.options.map((option) => option.value)).not.toContain(
    "int",
  );
  expect(choices[0]!.options.map((option) => option.value)).toContain("wis");
});

it("plans size choices but not a single fixed size", async () => {
  const data = background({
    size: {
      _id: "size",
      type: "Size",
      level: 0,
      configuration: { sizes: new Set(["sm", "med"]) },
    },
    fixedSize: {
      _id: "fixedSize",
      type: "Size",
      level: 0,
      configuration: { sizes: new Set(["med"]) },
    },
  });
  installManager(data);
  const choices = await planBackground(actor, row, data);
  expect(choices).toHaveLength(1);
  expect(choices[0]).toMatchObject({ id: "size", type: "Size", count: 1 });
  expect(choices[0]!.options.map((option) => option.value)).toEqual([
    "sm",
    "med",
  ]);
});

it("plans only the level-one ItemChoice with resolvable item labels", async () => {
  const uuid = "Compendium.world.synthetic.Item.0123456789abcdef";
  const data = background({
    feature: {
      _id: "feature",
      type: "ItemChoice",
      level: 0,
      configuration: {
        pool: [{ uuid, name: "Synthetic feat" }],
        choices: { 1: { count: 1 }, 2: { count: 1 } },
      },
    },
    later: {
      _id: "later",
      type: "ItemChoice",
      level: 2,
      configuration: { pool: [{ uuid }], choices: { 2: { count: 1 } } },
    },
  });
  installManager(data);
  const choices = await planBackground(actor, row, data);
  expect(choices).toHaveLength(1);
  expect(choices[0]).toMatchObject({
    id: "feature",
    type: "ItemChoice",
    count: 1,
  });
  expect(choices[0]!.options).toEqual([
    { value: uuid, label: "Synthetic feat" },
  ]);
});

it("emits the fighting-style pick with key/text style options", async () => {
  const data = background({});
  data.flags.tomeshare.creatorStyles = {
    level: 1,
    options: [
      { key: "archery", text: "Aim." },
      { key: "defence", text: "Guard." },
    ],
  };
  installManager(data);
  const choices = await planBackground(actor, row, data);
  expect(choices).toHaveLength(1);
  expect(choices[0]).toMatchObject({
    id: "creatorStylePick",
    type: "style",
    count: 1,
  });
  expect(choices[0]!.styleOptions).toEqual([
    { key: "archery", text: "Aim." },
    { key: "defence", text: "Guard." },
  ]);
  expect(choices[0]!.options.map((option) => option.key)).toEqual([
    "archery",
    "defence",
  ]);
});

it("omits singleton native trait choices that apply automatically", async () => {
  const select = {
    asOptions: () => [{ value: "skills:ath", label: "Athletics" }],
    asSet: () => new Set(["skills:ath"]),
  };
  const data = background({
    fixedTrait: {
      _id: "fixedTrait",
      type: "Trait",
      level: 0,
      name: "Proficiencies",
      configuration: {
        grants: [],
        choices: [{ count: 1, pool: ["skills:ath"] }],
      },
      value: { chosen: new Set() },
      availableChoices: async () => ({
        choices: select,
        label: "Proficiencies",
      }),
      unfulfilledChoices: async () => ({
        available: [{ type: "choice", choices: select }],
      }),
      automaticApplicationValue: async () => ({ chosen: ["skills:ath"] }),
    },
  });
  const { manager } = installManager(data);
  await expect(planBackground(actor, row, data)).resolves.toEqual([]);
  expect(manager.render).not.toHaveBeenCalled();
});

it("omits advancements and style picks supplied by the caller", async () => {
  const data = background({
    pick: {
      _id: "pick",
      type: "Trait",
      level: 0,
      configuration: {
        grants: [],
        choices: [{ count: 1, pool: ["skills:ath"] }],
      },
    },
  });
  data.flags.tomeshare.creatorStyles = {
    level: 1,
    options: [
      { key: "archery", text: "Aim." },
      { key: "defence", text: "Guard." },
    ],
  };
  installManager(data);
  await expect(
    planBackground(actor, row, data, {
      pick: ["skills:ath"],
      creatorStylePick: "archery",
    }),
  ).resolves.toEqual([]);
});

it("expands native category tool pools instead of returning wildcard labels", async () => {
  vi.stubGlobal("CONFIG", {
    DND5E: {
      skills: { ath: { label: "Athletics" } },
      tools: {
        smith: { label: "Smith’s tools" },
        bagpipes: { label: "Bagpipes" },
      },
      toolProficiencies: {
        art: "Artisan",
        game: "Gaming set",
        music: "Musical instrument",
      },
    },
  });
  const data = background({
    pick: {
      _id: "pick",
      type: "Trait",
      level: 0,
      configuration: {
        grants: [],
        choices: [{ count: 1, pool: ["tool:game:*", "tool:music:*"] }],
      },
    },
  });
  const choices = await planBackground(actor, row, data);
  const values = choices[0]!.options.map((option) => option.value);
  expect(values).toContain("tool:game:cards");
  expect(values).toContain("tool:music:flute");
  expect(values.every((value) => !value.endsWith(":*"))).toBe(true);
});

it("reports unsupported advancement types explicitly", async () => {
  const data = background({
    subclass: {
      _id: "subclass",
      type: "Subclass",
      level: 1,
      configuration: {},
    },
  });
  installManager(data);
  await expect(planBackground(actor, row, data)).rejects.toThrow(
    "Unsupported background advancement type Subclass at subclass.",
  );
});

const auditRoot = "../TomeShare-workspace";
function chunkDirectories(root: string): string[] {
  const directories: string[] = [];
  const visit = (directory: string) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const child = join(directory, entry.name);
      if (entry.name === "chunks") directories.push(child);
      else visit(child);
    }
  };
  visit(root);
  return directories;
}
const auditDirs = existsSync(auditRoot) ? chunkDirectories(auditRoot) : [];
const auditOffline = auditDirs.length > 0;

it.runIf(auditOffline)(
  "audits every real mapped background without rendering",
  async () => {
    vi.stubGlobal("CONFIG", {
      DND5E: {
        skills: { ath: { label: "Athletics" } },
        tools: {
          smith: { label: "Smith’s tools" },
          bagpipes: { label: "Bagpipes" },
        },
        toolProficiencies: {
          art: "Artisan",
          game: "Gaming set",
          music: "Musical instrument",
        },
        abilities: {
          str: { label: "Strength" },
          dex: { label: "Dexterity" },
          con: { label: "Constitution" },
          int: { label: "Intelligence" },
          wis: { label: "Wisdom" },
          cha: { label: "Charisma" },
        },
        actorSizes: { sm: { label: "Small" }, med: { label: "Medium" } },
      },
    });
    const skillKeys: Record<string, string> = {
      acrobatics: "acr",
      "animal handling": "ani",
      athletics: "ath",
      deception: "dec",
      exploration: "exp",
      explore: "exp",
      hunting: "hun",
      insight: "ins",
      intimidation: "itm",
      investigation: "inv",
      medicine: "mdc",
      nature: "nat",
      perception: "prc",
      performance: "prf",
      persuasion: "per",
      riddle: "rid",
      stealth: "ste",
      travel: "tra",
      tradition: "tra",
      "old lore": "lor",
      lore: "lor",
    };
    const toolKeys: Record<string, string> = {
      "smith's tools": "art:smith",
      "mason's tools": "art:mason",
      "jeweler's tools": "art:jeweler",
      "jeweller's tools": "art:jeweler",
      "cartographer's tools": "art:cartographer",
      "cobbler's tools": "art:cobbler",
      "leatherworker's tools": "art:leatherworker",
      "weaver's tools": "art:weaver",
      "cook's utensils": "art:cook",
      "herbalism kit": "herb",
      "woodcarver's tools": "art:woodcarver",
      "calligrapher's supplies": "art:calligrapher",
      "navigator's tools": "navg",
      "land vehicles": "vehicle:land",
      "water vehicles": "vehicle:water",
      "gaming set": "game:*",
      "musical instrument": "music:*",
      "thieves' tools": "thief",
    };
    type AuditItem = {
      name: string;
      type: string;
      system: Record<string, unknown>;
      flags?: { tomeshare?: { entryId?: string } };
    };
    const documents: {
      data: AuditItem;
      row: { entry: string; name: string };
    }[] = [];
    const mappingFailures: { name: string; error: string }[] = [];
    const backgroundIds = new Set<string>();
    const auditedEntries = new Set<string>();
    for (const dir of auditDirs) {
      for (const file of readdirSync(dir)) {
        if (!file.endsWith(".json")) continue;
        const chunk = JSON.parse(readFileSync(`${dir}/${file}`, "utf8")) as {
          entries: ContentEntry[];
        };
        for (const entry of chunk.entries) {
          if (entry.kind !== "background") continue;
          backgroundIds.add(entry.id);
          let payloads;
          try {
            payloads = mapEntries(
              { ...entry, relationships: entry.relationships ?? [] },
              "synthetic",
              {
                skillKeys,
                toolKeys,
              },
            );
          } catch (error) {
            mappingFailures.push({ name: entry.name, error: String(error) });
            continue;
          }
          for (const payload of payloads) {
            const data = payload.data as AuditItem;
            if (!data?.type || !data?.system) continue;
            auditedEntries.add(entry.id);
            const entryId =
              data.flags?.tomeshare?.entryId ?? `${entry.id}:background`;
            documents.push({ data, row: { entry: entryId, name: data.name } });
          }
        }
      }
    }
    expect(mappingFailures).toEqual([]);
    expect(auditedEntries.size).toBe(backgroundIds.size);
    expect(documents.length).toBeGreaterThan(0);
    let planned = 0;
    let fixed = 0;
    for (const { data, row: sourceRow } of documents) {
      const choices = await planBackground({}, sourceRow, data);
      if (!choices.length) fixed++;
      planned += choices.length;
      for (const choice of choices) {
        expect(choice.id).toBeTypeOf("string");
        expect(choice.type).toBeTypeOf("string");
        expect(choice.label).toBeTypeOf("string");
        expect(choice.count).toBeGreaterThan(0);
        expect(choice.options.length).toBeGreaterThan(0);
        expect(new Set(choice.options.map((option) => option.value)).size).toBe(
          choice.options.length,
        );
        for (const option of choice.options) {
          expect(option.value).toBeTypeOf("string");
          expect(option.label).toBeTypeOf("string");
          expect(option.label.length).toBeGreaterThan(0);
        }
      }
    }
    expect(planned).toBeGreaterThan(0);
    expect(fixed).toBeGreaterThan(0);
    const hunter = documents.find(
      ({ data }) => data.name === "A Patient Hunter",
    );
    expect(hunter).toBeDefined();
    const hunterChoices = await planBackground({}, hunter!.row, hunter!.data);
    expect(
      hunterChoices.some((choice) =>
        choice.options.some(
          (option) => option.value === "tool:art:leatherworker",
        ),
      ),
    ).toBe(true);
  },
  60000,
);
