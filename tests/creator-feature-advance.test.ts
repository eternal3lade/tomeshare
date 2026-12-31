import { expect, it, vi } from "vitest";
import { creatorItemManager } from "../apps/foundry-module/src/creator-feature-advance.js";

// rc.67 instruments managers through the Foundry hook bus; tests never
// render a manager, so an inert bus is enough.
vi.stubGlobal("Hooks", { on: () => 0, off: () => {} });

function step(type: string, configuration: object, automatic: unknown = false) {
  const native = vi.fn(async () => automatic);
  const flow = {
    // rc.67 guards dnd5e's render bootstrap by wrapping advancement.apply;
    // the fake must carry one like the real class does.
    advancement: {
      type,
      configuration,
      allowFeat: false,
      apply: async () => true,
    },
    getAutomaticApplicationValue: native,
  };
  return {
    type: "forward",
    flow,
    native,
    error: undefined as Error | undefined,
  };
}

function setup(type: string, ...steps: ReturnType<typeof step>[]) {
  const actor = {};
  const data = { type };
  const manager = {
    steps: [...steps, { type: "forward", automatic: true, level: 1 }],
  };
  const forNewItem = vi.fn(() => manager);
  expect(creatorItemManager({ forNewItem }, actor, data)).toBe(manager);
  return { forNewItem, actor, data };
}

it("uses native auto application for mandatory feature grants, without rendering or submitting early", async () => {
  const grant = step(
    "ItemGrant",
    { items: [{ uuid: "A" }] },
    { selected: ["A"] },
  );
  const { forNewItem, actor, data } = setup("feat", grant);
  expect(forNewItem).toHaveBeenCalledWith(actor, data, {
    automaticApplication: true,
  });
  expect(grant.native).not.toHaveBeenCalled();
  expect(await grant.flow.getAutomaticApplicationValue()).toEqual({
    selected: ["A"],
  });
});

it.each(["race", "class", "background", "subclass"])(
  "delegates unhandled %s flows to the native value",
  async (type) => {
    // rc.67 wraps every forward flow: for Trait the wrapper is a passthrough
    // (plus error suppression), so the native evaluation is preserved.
    const trait = step("Trait", {}, { selected: ["x"] });
    const { forNewItem, actor, data } = setup(type, trait);
    expect(forNewItem).toHaveBeenCalledWith(actor, data, {
      automaticApplication: true,
    });
    expect(await trait.flow.getAutomaticApplicationValue()).toEqual({
      selected: ["x"],
    });
    expect(trait.native).toHaveBeenCalled();
  },
);

it("supplies only fixed ASI assignments alongside a player-selected improvement", async () => {
  const fixed = { str: 0, dex: 1 };
  const bonus = step("AbilityScoreImprovement", { points: 0, fixed });
  const choice = step("AbilityScoreImprovement", { points: 1, fixed });
  setup("feat", bonus, choice);
  expect(await bonus.flow.getAutomaticApplicationValue()).toEqual({
    type: "asi",
    assignments: fixed,
  });
  expect(await choice.flow.getAutomaticApplicationValue()).toBe(false);
  bonus.flow.advancement.allowFeat = true;
  expect(await bonus.flow.getAutomaticApplicationValue()).toBe(false);
});

it("never auto-picks the first of multiple sizes (native 6.1.2 checks the Set itself)", async () => {
  const small = step("Size", { sizes: new Set(["sm"]) }, "sm");
  const choice = step("Size", { sizes: new Set(["sm", "med"]) }, "sm");
  setup("feat", small, choice);
  expect(await choice.flow.getAutomaticApplicationValue()).toBe(false);
  expect(await small.flow.getAutomaticApplicationValue()).toEqual({
    size: "sm",
  });
});

it("keeps optional grants, replacements, and player picks interactive; errors do not auto-retry", async () => {
  const mandatory = step("Trait", { choices: [] }, { chosen: ["skills:ste"] });
  const choices = [
    step("Trait", {
      choices: [{ count: 1, pool: ["skills:ste", "skills:ath"] }],
    }),
    step("Trait", { allowReplacements: true, choices: [] }),
    step("ItemGrant", { items: [{ uuid: "A", optional: true }] }),
    step("ItemChoice", {}),
    step("HitPoints", {}, { value: 6 }),
    step("Unknown", {}, {}),
  ];
  setup("feat", mandatory, ...choices);
  expect(await mandatory.flow.getAutomaticApplicationValue()).toEqual({
    chosen: ["skills:ste"],
  });
  mandatory.error = new Error("Rejected");
  for (const entry of [mandatory, ...choices])
    expect(await entry.flow.getAutomaticApplicationValue()).toBe(false);
});
