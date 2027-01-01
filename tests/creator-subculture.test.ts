import { expect, it } from "vitest";
import { stepComplete } from "../apps/foundry-module/src/creator-flow.js";
const culture = {
  name: "Hobbits of the Shire",
  type: "race",
  entry: "synthetic:culture",
  uuid: "synthetic",
};
it("requires the branch and its valid tool before leaving subculture", () => {
  const selected = { culture };
  expect(stepComplete("culture", { selected })).toBe(true);
  expect(stepComplete("subculture", { selected })).toBe(false);
  expect(
    stepComplete("subculture", {
      selected,
      subculture: { id: "harfoot", tool: "lute" },
    }),
  ).toBe(false);
  expect(
    stepComplete("subculture", {
      selected,
      subculture: { id: "harfoot", tool: "herb" },
    }),
  ).toBe(true);
});
import {
  serializeDraft,
  restoreDraft,
} from "../apps/foundry-module/src/creator-persistence.js";
it("retains only picks attached to a restorable culture", () => {
  const subculture = { id: "stoor", tool: "water" };
  const scope = { user: "u", actor: "a", world: "w" };
  const draft = serializeDraft({ selected: { culture }, subculture }, scope);
  expect(restoreDraft(draft, { scope, rows: [culture] }).subculture).toEqual(
    subculture,
  );
  expect(restoreDraft(draft, { scope, rows: [] }).subculture).toEqual({});
});
import * as sub from "../apps/foundry-module/src/creator-subculture.js";
const cases = [
  ["Hobbits of the Shire", "fallohide", "cha", "lute", ""],
  ["Hobbits of the Shire", "harfoot", "wis", "herb", ""],
  ["Hobbits of the Shire", "stoor", "con", "water", ""],
  ["Dwarves of Durin’s Folk", "erebor", "cha", "smith", ""],
  ["Dwarves of Durin’s Folk", "blue", "int", "horn", "lor"],
  ["Dwarves of Durin’s Folk", "iron", "str", "", ""],
  ["Dwarves of Durin’s Folk", "wandering", "wis", "", "tra"],
  ["Elves of Lindon", "lindon", "dex", "water", "med"],
  ["High Elves", "high", "wis", "smith", "inv"],
  ["Wood-elves", "wood", "wis", "", "ste"],
];
it.each(cases)(
  "stages the correct native ASI and sheet grants for %s / %s",
  async (name, id, ability, tool, skill) => {
    const row = { ...culture, name };
    const cfg = { fixed: {}, points: id === "high" ? 1 : 0 };
    const data = {
      name,
      type: "race",
      flags: { tomeshare: { entryId: row.entry } },
      system: {
        advancement: {
          a: { type: "AbilityScoreImprovement", configuration: cfg },
        },
        description: {
          value: "<p>Skilful with Tools. Synthetic test rule.</p>",
        },
      },
    };
    const pick = { id, tool, skill };
    sub.prepareBranch(data, row, pick);
    expect(cfg.fixed).toMatchObject({
      [ability]: ["wood", "high"].includes(id) ? 2 : 1,
    });
    if (id === "lindon") expect(cfg.fixed).toMatchObject({ int: 1 });
    const items: { name: string }[] = [];
    const writes: Record<string, unknown>[] = [];
    const actor = {
      items,
      system: { tools: { smith: { value: 1 } }, skills: {} },
      flags: {},
      createEmbeddedDocuments: async (
        _type: string,
        docs: { name: string }[],
      ) => {
        items.push(...docs);
        return docs;
      },
      update: async (p: Record<string, unknown>) => {
        writes.push(p);
        Object.assign(actor.flags, {
          "tomeshare-import": {
            subculture: p["flags.tomeshare-import.subculture"],
          },
        });
      },
    };
    await sub.applyBranch(actor, data);
    await sub.applyBranch(actor, data);
    expect(writes).toHaveLength(1);
    const patch = writes[0]!;
    expect(patch["flags.tomeshare-import.subculture"]).toMatchObject({ id });
    if (tool && id !== "high")
      expect(patch["system.tools." + tool + ".value"]).toBe(
        id === "erebor" ? 2 : 1,
      );
    if (skill) expect(patch["system.skills." + skill + ".value"]).toBe(1);
    if (id === "iron")
      expect(patch["system.traits.armorProf.value"]).toEqual([
        "lgt",
        "med",
        "hvy",
        "shl",
      ]);
    if (id === "harfoot")
      expect(items.map((x) => x.name)).toEqual(["Skilful with Tools"]);
  },
);
it("routes an incomplete saved heritage back to the new step", () => {
  const scope = { user: "u", actor: "a", world: "w" };
  const draft = serializeDraft(
    { step: "calling", selected: { culture }, subculture: { id: "harfoot" } },
    scope,
  );
  expect(restoreDraft(draft, { scope, rows: [culture] }).step).toBe(
    "subculture",
  );
});
