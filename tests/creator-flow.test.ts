import { describe, expect, it } from "vitest";
import {
  STEP_IDS,
  isOptionalStep,
  lostChoices,
  missingNotice,
  stepComplete,
  steps,
} from "../apps/foundry-module/src/creator-flow.js";

// Synthetic fixtures only (docs/AGENTS.md rule 2).
describe("approved step order", () => {
  it("orders culture and calling before abilities, gear checked and identity optional, review last", () => {
    expect(STEP_IDS).toEqual([
      "culture",
      "subculture",
      "calling",
      "abilities",
      "background",
      "features",
      "equipment",
      "identity",
      "patron",
      "review",
    ]);
    expect(steps[3]![1]).toBe("Ability Scores");
    expect(isOptionalStep("equipment")).toBe(false);
    expect(stepComplete("equipment", {})).toBe(false);
    expect(stepComplete("equipment", { gearComplete: true })).toBe(true);
    expect(isOptionalStep("identity")).toBe(true);
    expect(isOptionalStep("patron")).toBe(true);
    expect(isOptionalStep("review")).toBe(true);
    for (const required of ["abilities", "culture", "calling", "background"])
      expect(isOptionalStep(required)).toBe(false);
  });
});

describe("required picks validation", () => {
  it("blocks Continue until a required pick exists, unless it is already applied", () => {
    const empty = { selected: {}, applied: new Set() };
    expect(stepComplete("culture", empty)).toBe(false);
    expect(missingNotice("culture")).toMatch(/culture/i);
    expect(
      stepComplete("culture", {
        ...empty,
        selected: { culture: { uuid: "u" } },
      }),
    ).toBe(true);
    expect(
      stepComplete("calling", {
        selected: {},
        applied: new Set(["calling"]),
      }),
    ).toBe(true);
    expect(stepComplete("abilities", empty)).toBe(false);
    expect(
      stepComplete("abilities", {
        selected: {},
        applied: new Set(),
        scores: { method: "standard", values: [15, 14, 13, 12, 10, 8] },
      }),
    ).toBe(true);
    expect(stepComplete("features", { selected: {}, applied: new Set() })).toBe(
      false,
    );
    expect(
      stepComplete("features", {
        selected: {},
        applied: new Set(),
        committed: true,
      }),
    ).toBe(true);
  });

  it("never blocks optional steps", () => {
    const s = { selected: {}, applied: new Set() };
    for (const step of ["identity", "patron", "review"])
      expect(stepComplete(step, s)).toBe(true);
  });
});

describe("backtracking dependency confirmation", () => {
  it("lists dependent picks that would be lost when a choice changes", () => {
    const state = {
      selected: {
        culture: { name: "A" },
        background: { name: "B" },
      },
      applied: new Set(),
      gearSel: { group0: "1" },
    };
    expect(lostChoices("culture", state).map((l) => l.step)).toEqual([
      "background",
      "equipment",
    ]);
    expect(lostChoices("calling", state)).toEqual([]);
    expect(lostChoices("equipment", state)).toEqual([]);
  });

  it("does not promise to undo choices that are already applied", () => {
    const state = {
      selected: {
        culture: { name: "A" },
        background: { name: "B" },
      },
      applied: new Set(["background"]),
      gearSel: {},
    };
    expect(lostChoices("culture", state)).toEqual([]);
  });

  it("returns nothing when there is nothing downstream to lose", () => {
    const state = { selected: { culture: { name: "A" } }, applied: new Set() };
    expect(lostChoices("culture", state)).toEqual([]);
    expect(lostChoices("abilities", state)).toEqual([]);
  });
});
