import { existsSync, readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ContentEntry } from "@tomeshare/schema";
import { mapEntries } from "../packages/foundry-adapter/src/map.ts";
import { prepareBranch } from "../apps/foundry-module/src/creator-subculture.js";
import {
  autoAnswer,
  planChoices,
  validateChoices,
} from "../apps/foundry-module/src/creator-choices.js";

// Every inline fixture is synthetic: "synthetic": true.
type Option = { value: string; label: string };
type Group = {
  step: string;
  id: string;
  label: string;
  count: number;
  options: Option[];
};
type Node = {
  _id: string;
  type: string;
  level?: number;
  name?: string;
  configuration?: Record<string, unknown>;
};
type ItemData = {
  name?: string;
  type?: string;
  system?: { advancement?: Record<string, Node> };
  flags?: Record<string, unknown>;
};

const source = (step: string, data: ItemData, entry = "synthetic:source") => ({
  step,
  row: { entry, name: data.name ?? "Synthetic" },
  data,
});
const item = (advancement: Record<string, Node>): ItemData => ({
  name: "Synthetic choice",
  type: "background",
  system: { advancement },
  flags: { tomeshare: { entryId: "synthetic:source" } },
});
const trait = (
  id: string,
  pool: string[],
  grants: string[] = [],
  level = 1,
): Node => ({
  _id: id,
  type: "Trait",
  level,
  configuration: {
    mode: "default",
    allowReplacements: false,
    grants,
    choices: [{ count: 1, pool }],
  },
});

describe("creator choice planning", () => {
  it("blocks actor and fixed proficiencies without mutating its inputs", async () => {
    const data = item({
      trait1: trait(
        "trait1",
        ["skills:ath", "skills:ste", "tool:art:smith", "tool:music:lute"],
        ["skills:ath", "tool:art:smith"],
      ),
    });
    const actor = {
      system: {
        skills: { ath: { value: 1 } },
        tools: { smith: { value: 1 } },
      },
      flags: {},
    };
    const before = JSON.stringify({ actor, data });
    const groups = (await planChoices(actor, [
      source("background", data),
    ])) as Group[];
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({
      step: "background",
      id: "trait1",
      count: 1,
    });
    expect(groups[0]!.options.map((option) => option.value)).toEqual([
      "skills:ste",
      "tool:music:lute",
    ]);
    expect(groups[0]!.options.every((option) => option.label.length > 0)).toBe(
      true,
    );
    expect(JSON.stringify({ actor, data })).toBe(before);
  });

  it("plans ASI, size and level-one ItemChoice values but not later levels", async () => {
    const uuid = "Compendium.world.synthetic.Item.0123456789abcdef";
    const data = item({
      asi: {
        _id: "asi",
        type: "AbilityScoreImprovement",
        level: 0,
        configuration: { points: 1, fixed: { wis: 2 }, locked: ["int"] },
      },
      size: {
        _id: "size",
        type: "Size",
        level: 0,
        configuration: { sizes: ["sm", "med"] },
      },
      feature: {
        _id: "feature",
        type: "ItemChoice",
        configuration: {
          pool: [{ uuid }],
          choices: { 1: { count: 1 }, 3: { count: 1 } },
        },
      },
      later: trait("later", ["skills:ath"], [], 2),
    });
    const groups = (await planChoices({}, [
      source("calling", data),
    ])) as Group[];
    expect(groups.map((group) => group.id)).toEqual(["asi", "size", "feature"]);
    const asi = groups.find((group) => group.id === "asi")!;
    expect(asi.options.map((option) => option.value)).not.toContain("int");
    expect(asi.options.map((option) => option.value)).toContain("wis");
    expect(
      groups.find((group) => group.id === "size")!.options.map((o) => o.value),
    ).toEqual(["sm", "med"]);
    expect(
      groups.find((group) => group.id === "feature")!.options[0]!.value,
    ).toBe(uuid);
  });

  it("auto-answers a subculture-covered tool instead of asking for it twice", async () => {
    const data = item({
      asi: {
        _id: "asi",
        type: "AbilityScoreImprovement",
        level: 0,
        configuration: { points: 0, fixed: { con: 2 }, locked: [] },
      },
      tools: trait("tools", [
        "tool:art:jeweler",
        "tool:art:mason",
        "tool:art:smith",
      ]),
    });
    data.type = "race";
    data.name = "Dwarves of Durin’s Folk";
    data.flags = { tomeshare: { entryId: "dwarves:culture" } };
    const pick = { id: "erebor", tool: "smith", source: "dwarves:culture" };
    prepareBranch(data, { name: data.name, entry: "dwarves:culture" }, pick);
    const actor = { flags: { "tomeshare-import": { subculture: pick } } };
    const groups = (await planChoices(actor, [
      source("culture", data, "dwarves:culture"),
    ])) as Group[];
    // The native node is still applied, so the plan must keep the group and
    // carry the subculture pick as its answer (the live failure was
    // "Missing choices for tsCulture0000002: expected 1, received 0").
    expect(groups.map((group) => group.id)).toEqual(["tools"]);
    expect(autoAnswer(groups[0]!)).toEqual(["tool:art:smith"]);
    expect(groups[0]!.count).toBe(1);
    // The shipped message names the group by label, not by internal id.
    expect(validateChoices(groups, { culture: {} })).toMatch(
      /Tool Proficiencies/i,
    );
    expect(
      validateChoices(groups, { culture: { tools: ["tool:art:smith"] } }),
    ).toBe("");
  });

  it("does not auto-answer a culture tool outside the subculture's picks", async () => {
    const data = item({
      asi: {
        _id: "asi",
        type: "AbilityScoreImprovement",
        level: 0,
        configuration: { points: 0, fixed: { con: 2 }, locked: [] },
      },
      tools: trait("tools", [
        "tool:art:jeweler",
        "tool:art:mason",
        "tool:art:smith",
      ]),
    });
    data.type = "race";
    data.name = "Dwarves of Durin’s Folk";
    data.flags = { tomeshare: { entryId: "dwarves:culture" } };
    // Blue Mountains grants musical instruments, not the culture's craft tool.
    const pick = { id: "blue", tool: "lute", source: "dwarves:culture" };
    prepareBranch(data, { name: data.name, entry: "dwarves:culture" }, pick);
    const actor = { flags: { "tomeshare-import": { subculture: pick } } };
    const groups = (await planChoices(actor, [
      source("culture", data, "dwarves:culture"),
    ])) as Group[];
    const tools = groups.find((group) => group.id === "tools")!;
    expect(tools).toBeTruthy();
    expect(autoAnswer(tools)).toBeNull();
  });

  it("allows repeated ability assignments without allowing duplicate traits", () => {
    const asi = {
      step: "calling",
      id: "asi",
      label: "Ability Score Increase",
      count: 2,
      options: [
        { value: "str", label: "Strength" },
        { value: "dex", label: "Dexterity" },
      ],
    };
    expect(validateChoices([asi], { calling: { asi: ["str", "str"] } })).toBe(
      "",
    );
    expect(validateChoices([asi], { calling: { asi: ["str", "dex"] } })).toBe(
      "",
    );
  });

  it("validates required, unknown, duplicate and cross-group answers", async () => {
    const data = item({
      one: trait("one", ["skills:ath", "skills:ste"]),
      two: trait("two", ["skills:ath", "skills:ste"]),
    });
    const groups = (await planChoices({}, [
      source("background", data),
    ])) as Group[];
    const valid = {
      background: { one: ["skills:ath"], two: ["skills:ste"] },
    };
    expect(validateChoices(groups, valid)).toBe("");
    expect(
      validateChoices(groups, { background: { one: ["skills:ath"] } }),
    ).toMatch(/Skill Proficiencies/i);
    expect(
      validateChoices(groups, {
        background: { one: ["skills:ath", "skills:ste"], two: ["skills:ste"] },
      }),
    ).toMatch(/exactly/i);
    expect(
      validateChoices(groups, {
        background: { one: ["skills:unknown"], two: ["skills:ste"] },
      }),
    ).toMatch(/no longer available/i);
    expect(
      validateChoices(groups, {
        background: { one: ["skills:ath"], two: ["skills:ath"] },
      }),
    ).toMatch(/already chosen/i);
  });

  it("ignores saved answers from other Creator steps when validating one step", () => {
    const groups = [
      {
        step: "background",
        id: "tools",
        label: "Proficiencies",
        count: 1,
        options: [{ value: "tool:herb", label: "Herbalism kit" }],
      },
    ];
    expect(
      validateChoices(groups, {
        calling: { style: ["archery"] },
        background: { tools: ["tool:herb"] },
      }),
    ).toBe("");
  });
});

const bookDirs = [
  "../TomeShare-workspace/extracts/p31-core/lotr-core-one-20261226/chunks",
  "../TomeShare-workspace/live-module-backup-before-rc31/bundles/keepers-p273-20261226/chunks",
];
const offline = bookDirs.every((dir) => existsSync(dir));

it.runIf(offline)(
  "covers the actual mapped Core and Keepers level-one choices offline",
  async () => {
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
    const documents: ItemData[] = [];
    for (const dir of bookDirs) {
      const entries = readdirSync(dir).flatMap(
        (file) =>
          (
            JSON.parse(readFileSync(`${dir}/${file}`, "utf8")) as {
              entries: ContentEntry[];
            }
          ).entries,
      );
      for (const entry of entries) {
        if (!["background", "class", "subclass"].includes(entry.kind)) continue;
        let payloads;
        try {
          payloads = mapEntries(
            {
              ...entry,
              relationships: entry.relationships ?? [],
            } as ContentEntry,
            "synthetic",
            { skillKeys, toolKeys },
          );
        } catch {
          continue;
        }
        for (const payload of payloads) {
          const data = payload.data as unknown as ItemData;
          if (["race", "class", "background"].includes(data.type ?? ""))
            documents.push(data);
        }
      }
    }
    const sources = documents.map((data) => {
      const step =
        data.type === "race"
          ? "culture"
          : data.type === "class"
            ? "calling"
            : "background";
      const entry = String(
        (data.flags?.tomeshare as { entryId?: string } | undefined)?.entryId ??
          `synthetic:${data.name}`,
      );
      return source(step, data, entry);
    });
    const allGroups: Group[] = [];
    const groupsFor = async (data: ItemData) => {
      const index = documents.indexOf(data);
      const planned = (await planChoices({}, [sources[index]!])) as Group[];
      allGroups.push(...planned);
      return planned;
    };
    for (const data of documents) await groupsFor(data);
    const groups = allGroups;
    expect(groups.length).toBeGreaterThan(0);
    for (const group of groups) {
      expect(group.count).toBeGreaterThan(0);
      expect(group.options.length).toBeGreaterThan(0);
      expect(new Set(group.options.map((option) => option.value)).size).toBe(
        group.options.length,
      );
    }
    const champion = documents.find((data) => data.name === "Champion")!;
    const championGroups = await groupsFor(champion);
    const championNode = Object.values(champion.system?.advancement ?? {}).find(
      (node) => node.type === "Trait" && node.configuration?.choices,
    )!;
    const championGroup = championGroups.find(
      (group) => group.id === championNode._id,
    )!;
    expect(championGroup.count).toBe(2);
    expect(championGroup.options.map((option) => option.value)).toContain(
      "skills:ath",
    );

    const hunter = documents.find((data) => data.name === "A Patient Hunter")!;
    const hunterGroups = await groupsFor(hunter);
    const hunterNode = Object.values(hunter.system?.advancement ?? {})[0]!;
    expect(
      hunterGroups.some(
        (group) =>
          group.id === hunterNode._id &&
          group.options.some(
            (option) => option.value === "tool:art:leatherworker",
          ),
      ),
    ).toBe(true);

    const elfLord = documents.find((data) => data.name === "Elf-Lord")!;
    const elfLordGroups = await groupsFor(elfLord);
    const itemChoice = Object.values(elfLord.system?.advancement ?? {}).find(
      (node) => node.type === "ItemChoice" && node.configuration?.choices,
    )!;
    expect(
      elfLordGroups.some(
        (group) =>
          group.id === itemChoice._id &&
          group.options.some((option) =>
            option.value.startsWith("Compendium."),
          ),
      ),
    ).toBe(true);

    const woodElves = documents.find((data) => data.name === "Wood-elves")!;
    const woodElvesGroups = await groupsFor(woodElves);
    const woodNode = Object.values(woodElves.system?.advancement ?? {}).find(
      (node) => node.type === "Trait" && node.configuration?.choices,
    )!;
    expect(
      woodElvesGroups.some(
        (group) =>
          group.id === woodNode._id &&
          group.options.some((option) => option.value === "skills:ste"),
      ),
    ).toBe(true);
  },
  30000,
);
