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
