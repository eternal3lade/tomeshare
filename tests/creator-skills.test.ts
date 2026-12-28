import { afterEach, expect, it, vi } from "vitest";
import {
  collectToolKeys,
  reconcileSkills,
} from "../apps/foundry-module/src/creator-skills.js";
it("transfers one unconditional per-level HP bonus on a culture copy only", () => {
  const item = {
    synthetic: true,
    type: "race",
    effects: [],
    system: { advancement: {} },
    flags: {
      tomeshare: {
        creatorReview: {
          details: [
            {
              name: "Hardy",
              body: "<p>Your hit point maximum increases by 1, and it increases by an additional 1 every time you gain a level.</p>",
            },
          ],
        },
      },
    },
  };
  const conditional = structuredClone(item);
  conditional.flags.tomeshare.creatorReview.details[0]!.body +=
    " While outdoors.";
  reconcileSkills(conditional, {});
  expect(conditional.effects).toEqual([]);
  reconcileSkills(item, {});
  reconcileSkills(item, {});
  expect(item.effects).toMatchObject([
    {
      transfer: true,
      system: {
        changes: [
          {
            key: "system.attributes.hp.bonuses.level",
            type: "add",
            value: "1",
          },
        ],
      },
    },
  ]);
});
const skills = {
  hunting: "hun",
  nature: "nat",
  travel: "tra",
  athletics: "ath",
};
it("replaces a stale background fallback without touching tools", () => {
  const configuration = { grants: ["skills:sur", "skills:nat", "tool:art"] };
  reconcileSkills(
    {
      type: "background",
      system: {
        advancement: { a: { type: "Trait", level: 0, configuration } },
      },
      flags: {
        tomeshare: { creatorReview: { skills: ["Hunting", "Nature"] } },
      },
    },
    skills,
  );
  expect(configuration.grants).toEqual([
    "skills:hun",
    "skills:nat",
    "tool:art",
  ]);
});
it.each(["missing", "stale"])(
  "reconciles a %s primary skill choice alongside level-one Expertise",
  (state) => {
    const expertise = {
      type: "Trait",
      level: 1,
      configuration: {
        mode: "expertise",
        choices: [{ count: 2, pool: ["skills:*", "tool:*"] }],
      },
    };
    const advancement = {
      expertise: structuredClone(expertise),
      ...(state === "stale" && {
        primary: {
          type: "Trait",
          level: 1,
          classRestriction: "primary",
          configuration: {
            mode: "default",
            choices: [{ count: 1, pool: ["skills:sur", "skills:ath"] }],
          },
        },
      }),
    };
    const choices = [
      {
        source: "Skills",
        level: 1,
        min: 1,
        max: 1,
        options: ["Travel", "Athletics"],
      },
    ];
    const data = {
      type: "class",
      system: { advancement },
      flags: { tomeshare: { creatorReview: { choices } } },
    };
    for (let pass = 0; pass < 2; pass++) {
      reconcileSkills(data, skills);
      expect(advancement.expertise).toEqual(expertise);
      const other = Object.values(advancement).filter(
        (node) => node !== advancement.expertise,
      );
      expect(other).toMatchObject([
        {
          type: "Trait",
          level: 1,
          classRestriction: "primary",
          configuration: {
            mode: "default",
            choices: [{ count: 1, pool: ["skills:tra", "skills:ath"] }],
          },
        },
      ]);
    }
  },
);
it("restores a missing primary skill choice once, only with a complete mapping", () => {
  const advancement = {};
  const data = {
    type: "class",
    system: { advancement },
    flags: {
      tomeshare: {
        creatorReview: {
          choices: [
            {
              source: "Skills",
              level: 1,
              min: 1,
              max: 1,
              options: ["Travel", "Athletics"],
            },
          ],
        },
      },
    },
  };
  reconcileSkills(data, { athletics: "ath" });
  expect(advancement).toEqual({});
  reconcileSkills(data, skills);
  reconcileSkills(data, skills);
  expect(Object.values(advancement)).toMatchObject([
    {
      classRestriction: "primary",
      configuration: {
        choices: [{ count: 1, pool: ["skills:tra", "skills:ath"] }],
      },
    },
  ]);
});

afterEach(() => vi.unstubAllGlobals());

it("collects the native Pipe proficiency key", () => {
  vi.stubGlobal("game", {
    i18n: { lang: "en", localize: (key: string) => key },
    settings: { get: () => true },
    system: { id: "dnd5e" },
    modules: { get: () => undefined },
  });
  vi.stubGlobal("CONFIG", {
    DND5E: {
      toolProficiencies: { pipe: { label: "LOTR.ToolPipeProf" } },
      tools: {
        pipes: {
          id: "Compendium.lotr-core.items.Pipe",
          label: "Pipe",
        },
      },
    },
  });
  expect(collectToolKeys()).toMatchObject({ pipe: "pipes", pipes: "pipes" });
  vi.stubGlobal("CONFIG", { DND5E: { toolProficiencies: { pipes: {} } } });
  expect(collectToolKeys()).toEqual({ pipe: "pipes", pipes: "pipes" });
});

it("translates removed stock skill IDs in Creator advancements", () => {
  vi.stubGlobal("game", {
    i18n: { lang: "en", localize: (key: string) => key },
    settings: { get: () => true },
    system: { id: "dnd5e" },
    modules: { get: () => undefined },
  });
  vi.stubGlobal("CONFIG", {
    DND5E: {
      skills: {
        lor: { label: "LOTR.SkillLor" },
        rid: { label: "LOTR.SkillRid" },
        tra: { label: "LOTR.SkillTra" },
        mdc: { label: "LOTR.SkillMdc" },
      },
    },
  });
  const data = {
    system: {
      advancement: {
        one: {
          type: "Trait",
          configuration: {
            grants: [
              "skills:sur",
              "skills:his",
              "skills:rel",
              "skills:arc",
              "skills:med",
            ],
          },
        },
      },
    },
  };
  reconcileSkills(data, {});
  expect(data.system.advancement.one.configuration.grants).toEqual([
    "skills:tra",
    "skills:lor",
    "skills:rid",
    "skills:mdc",
  ]);
});
