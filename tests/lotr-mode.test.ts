import { it, expect } from "vitest";
import { nativeLotrActive } from "../apps/foundry-module/src/lotr-mode.js";
it("requires explicit world opt-in and yields to an active external provider", () => {
  const world = (active: boolean, enabled: boolean, id = "dnd5e") => ({
    system: { id },
    modules: new Map([["lotr5e", { active }]]),
    settings: {
      get: (module: string, key: string) =>
        module === "tomeshare-import" && key === "nativeLotr" && enabled,
    },
  });
  expect(nativeLotrActive(world(false, true))).toBe(true);
  expect(nativeLotrActive(world(true, true))).toBe(false);
  expect(nativeLotrActive(world(false, false))).toBe(false);
  expect(nativeLotrActive(world(false, true, "other"))).toBe(false);
});
it("an imported book's stamped game system turns its sheet rules on", () => {
  const stamped = (systemId: string, id = "dnd5e") => ({
    system: { id },
    modules: new Map(),
    settings: {
      get: (_module: string, key: string) =>
        key === "system" ? systemId : false,
    },
  });
  expect(nativeLotrActive(stamped("lotr5e"))).toBe(true);
  expect(nativeLotrActive(stamped("lotr5e", "other"))).toBe(false);
  expect(nativeLotrActive(stamped(""))).toBe(false);
  expect(nativeLotrActive(stamped("unregistered-system"))).toBe(false);
});
