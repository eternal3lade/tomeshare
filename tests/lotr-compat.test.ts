import { afterEach, expect, it, vi } from "vitest";
import {
  collectSkillKeys,
  reconcileSkills,
} from "../apps/foundry-module/src/creator-skills.js";
import {
  collectLanguageKeys,
  reconcileLanguages,
} from "../apps/foundry-module/src/lotr-compat.js";
const native = vi.hoisted(() => ({ active: true }));
vi.mock("../apps/foundry-module/src/lotr-mode.js", () => ({
  nativeLotrActive: () => native.active,
}));
afterEach(() => {
  vi.unstubAllGlobals();
  native.active = true;
});
it("collapses legacy Pipe grants and choices without changing the source", () => {
  const configuration = {
    grants: ["tool:pipe", "tool:pipes", "tool:bagpipes"],
    choices: [{ pool: ["tool:pipe:pipes", "tool:pipe", "tool:flute"] }],
  };
  const data = {
    synthetic: true,
    system: { advancement: [{ type: "Trait", configuration }] },
  };
  const result = reconcileLanguages(data);
  expect(result.system.advancement[0].configuration).toEqual({
    grants: ["tool:pipes", "tool:bagpipes"],
    choices: [{ pool: ["tool:pipes", "tool:flute"] }],
  });
  expect(configuration.grants[0]).toBe("tool:pipe");
});

function cfg(skills = {}, children = {}) {
  vi.stubGlobal("CONFIG", {
    DND5E: {
      skills: {
        med: { label: "DND5E.SkillMedicine" },
        ath: { label: "DND5E.SkillAthletics" },
        ...skills,
      },
      languages: {
        standard: {
          children: {
            common: "LOTR.LanguagesCommon",
            dwarvish: "LOTR.LanguagesDwarvish",
            ...children,
          },
        },
        exotic: { children: { orquish: "LOTR.LanguagesOrkish" } },
      },
    },
  });
  vi.stubGlobal("game", {
    i18n: {
      localize: (x) =>
        ({
          "DND5E.SkillMedicine": "Medecine",
          "LOTR.LanguagesCommon": "Ouistrain",
          "LOTR.LanguagesDwarvish": "LOTR.LanguagesDwarvish",
        })[x] || x,
    },
  });
}
it("native skill aliases require live config while stock behavior remains unchanged", () => {
  cfg();
  native.active = false;
  expect(collectSkillKeys()).not.toHaveProperty("medicine");
  cfg({
    mdc: { label: "LOTR.SkillMed" },
    lor: { label: "LOTR.SkillLor" },
    tra: { label: "LOTR.SkillTra" },
  });
  native.active = true;
  expect(collectSkillKeys()).toMatchObject({
    medicine: "mdc",
    "old lore": "lor",
    travel: "tra",
  });
  expect(collectSkillKeys().medicine).not.toBe("med");
});
it("language aliases target live paths while unknown printed names remain custom", () => {
  cfg({}, { dalish: "LOTR.LanguagesDalish" });
  native.active = false;
  expect(collectLanguageKeys()).not.toHaveProperty("khuzdul");
  native.active = true;
  expect(collectLanguageKeys()).toMatchObject({
    westron: "standard:common",
    ouistrain: "standard:common",
    khuzdul: "standard:dwarvish",
    dalish: "standard:dalish",
  });
  expect(
    reconcileLanguages({
      flags: { tomeshare: { creatorReview: { languages: ["Villager"] } } },
      system: { advancement: {} },
    }).system.advancement,
  ).toEqual({});
});
it("reconciles review grants, repairs known legacy trait keys and is idempotent", () => {
  cfg(
    {
      mdc: { label: "LOTR.SkillMed" },
      lor: { label: "LOTR.SkillLor" },
      tra: { label: "LOTR.SkillTra" },
    },
    { dalish: "LOTR.LanguagesDalish" },
  );
  const one = {
    type: "background",
    system: { advancement: {} },
    flags: {
      tomeshare: {
        creatorReview: {
          skills: ["Travel", "Riddle", "Invisible Skill"],
          languages: ["Khuzdul", "Dalish", "Villager"],
        },
      },
    },
  };
  let out = one;
  for (let i = 0; i < 2; i++) out = reconcileLanguages(reconcileSkills(out));
  const grants = Object.values(out.system.advancement)
    .flatMap((x) => x.configuration.grants)
    .sort();
  expect(grants).toEqual(
    ["languages:standard:dalish", "languages:standard:dwarvish"].sort(),
  );
  expect(one.system.advancement).toEqual({});
  const legacy = {
    type: "background",
    system: {
      advancement: {
        x: {
          type: "Trait",
          configuration: {
            grants: [
              "skills:med",
              "skills:lore",
              "languages:standard:dwarvish",
              "skills:his",
            ],
          },
        },
      },
    },
    flags: { tomeshare: {} },
  };
  const fixed = reconcileLanguages(reconcileSkills(legacy));
  expect(fixed.system.advancement.x.configuration.grants).toEqual([
    "skills:med",
    "skills:lor",
    "languages:standard:dwarvish",
  ]);
  const untouched = {
    type: "background",
    system: {
      advancement: { a: { configuration: { grants: ["skills:med"] } } },
    },
  };
  expect(
    reconcileSkills(untouched).system.advancement.a.configuration.grants,
  ).toEqual(["skills:med"]);
  const npc = {
    type: "feat",
    system: {
      advancement: [
        {
          _id: "a",
          configuration: { grants: ["languages:standard:dwarvish"] },
        },
      ],
    },
    flags: { tomeshare: { creatorReview: { languages: ["Khuzdul"] } } },
  };
  expect(reconcileLanguages(npc).system.advancement).toHaveLength(1);
  const culture = {
    type: "race",
    system: { advancement: {} },
    flags: { tomeshare: { creatorReview: { languages: ["Orkish"] } } },
  };
  expect(
    reconcileLanguages(culture).system.advancement.tsLotrLanguages1
      .configuration.grants,
  ).toEqual(["languages:exotic:orquish"]);
});
it("leaves stock worlds unchanged", () => {
  cfg();
  native.active = false;
  const d = {
    system: { advancement: {} },
    flags: { tomeshare: { creatorReview: { languages: ["Villager"] } } },
  };
  expect(reconcileLanguages(d)).toBe(d);
});
it("preserves ordered choices and translates known paths", () => {
  cfg({ med: undefined, mdc: { label: "Medicine" } });
  const d = {
    system: {
      advancement: [
        {
          _id: "z",
          configuration: {
            choices: [
              {
                pool: [
                  "skills:med",
                  "languages:Khuzdul",
                  "languages:standard:common",
                  "languages:*",
                ],
              },
            ],
          },
        },
        { configuration: { grants: ["languages:Unknown"] } },
      ],
    },
  };
  const result = reconcileLanguages(reconcileSkills(d));
  expect(result.system.advancement[0]._id).toBe("z");
  expect(result.system.advancement[0].configuration.choices[0].pool).toEqual([
    "skills:mdc",
    "languages:standard:dwarvish",
    "languages:standard:common",
    "languages:*",
  ]);
  expect(result.system.advancement[1].configuration.grants).toEqual([
    "languages:Unknown",
  ]);
});
