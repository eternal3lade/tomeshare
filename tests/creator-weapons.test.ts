import { expect, it } from "vitest";
import { reconcileSkills } from "../apps/foundry-module/src/creator-skills.js";

function calling(weapons: string[]) {
  const primary = {
    type: "Trait",
    classRestriction: "primary",
    level: 1,
    configuration: { mode: "default", grants: ["armor:lgt", "weapon:sim"] },
  };
  const creatorReview = { proficiencies: { weapons } };
  return {
    type: "class",
    flags: { tomeshare: { creatorReview } },
    system: { advancement: { primary } },
  };
}

it.each(["short sword", "short swords"])(
  "grants only the explicit %s once, independently of skill choices",
  (label) => {
    const data = calling(["Simple weapons", label, "swords"]);
    reconcileSkills(data, {});
    reconcileSkills(data, {});
    expect(data.system.advancement.primary.configuration.grants).toEqual([
      "armor:lgt",
      "weapon:sim",
      "weapon:mar:shortsword",
    ]);
  },
);

it("does not infer proficiency from generic swords or modify secondary grants", () => {
  const data = calling(["Simple weapons", "swords"]);
  const before = structuredClone(data.system);
  reconcileSkills(data, {});
  expect(data.system).toEqual(before);
  data.flags.tomeshare.creatorReview.proficiencies.weapons.push("short sword");
  data.system.advancement.primary.classRestriction = "secondary";
  reconcileSkills(data, {});
  expect(data.system.advancement.primary.configuration.grants).toEqual([
    "armor:lgt",
    "weapon:sim",
  ]);
});
