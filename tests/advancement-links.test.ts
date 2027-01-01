import { expect, it } from "vitest";
import { prepareGrants } from "../apps/foundry-module/src/advancement-links.js";
const key = "0123456789abcdef";
const ref = `Compendium.world.TOMESHAREPACK.Item.${key}`;
const feature = {
  data: { type: "feat", flags: { tomeshare: { entryId: key } } },
};
function parent() {
  return {
    data: {
      type: "class",
      system: {
        description: { value: ref },
        advancement: {
          a: {
            configuration: { items: [{ uuid: ref }], pool: [{ uuid: ref }] },
          },
        },
      },
    },
  };
}
it("resolves grants and choices after feature creation without rewriting source text", () => {
  const c = parent();
  const plan = { create: [c, feature], update: [] };
  const { bind, remember } = prepareGrants(plan, [], "world.audit");
  expect(plan.create[0]).toBe(feature);
  expect(() => bind(c.data)).toThrow();
  remember({ id: "saved", ...feature.data });
  bind(c.data);
  const cfg = c.data.system.advancement.a.configuration;
  expect(cfg.items[0]?.uuid).toBe("Compendium.world.audit.Item.saved");
  expect(cfg.pool).toEqual(cfg.items);
  expect(c.data.system.description.value).toBe(ref);
});
it("refuses absent or duplicate grant targets at preflight", () => {
  const plan = { create: [], update: [parent()] };
  expect(() => prepareGrants(plan, [], "world.audit")).toThrow();
  const old = { id: "old", ...feature.data };
  expect(() => prepareGrants(plan, [old, old], "world.audit")).toThrow();
  const { bind } = prepareGrants(plan, [old], "world.audit");
  bind(plan.update[0]!.data);
  expect(
    plan.update[0]!.data.system.advancement.a.configuration.items[0]?.uuid,
  ).toBe("Compendium.world.audit.Item.old");
});
