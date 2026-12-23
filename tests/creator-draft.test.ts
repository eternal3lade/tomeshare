import { expect, it } from "vitest";
import {
  startDraft,
  choose,
  plan,
} from "../apps/foundry-module/src/creator-draft.js";
const base = {
  synthetic: true,
  uuid: "Actor.a",
  isOwner: true,
  type: "character",
  toObject: () => ({ name: "Sample", items: [] }),
};
const scope = { world: "test", user: "one" };
it("changing culture drops dependent choices but preserves calling, scores and identity", () => {
  let draft = startDraft(base, scope);
  for (const step of [
    "culture",
    "calling",
    "background",
    "features",
    "equipment",
    "identity",
  ])
    draft = choose(draft, step, step);
  draft = choose(draft, "abilities", [15, 14, 13, 12, 10, 8]);
  expect(choose(draft, "calling", "calling")).toEqual(draft);
  expect(Object.keys(choose(draft, "culture", "other").choices).sort()).toEqual(
    ["abilities", "calling", "culture", "identity"],
  );
  expect(Object.keys(choose(draft, "calling", "other").choices).sort()).toEqual(
    ["abilities", "background", "calling", "culture", "identity"],
  );
});
it("rejects stale or out of scope plans", () => {
  const draft = startDraft(base, scope);
  for (const actor of [
    { ...base, isOwner: false },
    { ...base, uuid: "Actor.b" },
    { ...base, toObject: () => ({ items: [1] }) },
  ])
    expect(() => plan(draft, actor, scope)).toThrow();
  expect(() => plan(draft, base, { ...scope, user: "other" })).toThrow();
  expect(() => choose(draft, "__proto__", "invalid")).toThrow();
});
it("stages independent copies and plans abilities before class without writing", () => {
  const initial = startDraft(base, scope);
  const scores = [15, 14, 13, 12, 10, 8];
  const draft = choose(
    choose(initial, "calling", "Item.c"),
    "abilities",
    scores,
  );
  scores[0] = 3;
  expect(initial.choices).toEqual({});
  expect(plan(draft, base, scope)).toEqual([
    ["abilities", [15, 14, 13, 12, 10, 8]],
    ["calling", "Item.c"],
  ]);
});
