import { afterEach, expect, it, vi } from "vitest";
import {
  statsStep,
  syncVitals,
  initialScores,
  scoreModel,
  changeScores,
  applyScores,
} from "../apps/foundry-module/src/creator-stats.js";

afterEach(() => vi.unstubAllGlobals());
const keys = ["str", "dex", "con", "int", "wis", "cha"];
function setup() {
  const wait = vi.fn();
  vi.stubGlobal("game", { system: { id: "dnd5e" } });
  vi.stubGlobal("foundry", { applications: { api: { DialogV2: { wait } } } });
  const abilities = Object.fromEntries(keys.map((k) => [k, { value: 10 }]));
  const hp: { max: number | null; value: number | null } = {
    max: null,
    value: null,
  };
  const items: object[] = [];
  const actor = {
    type: "character",
    isOwner: true,
    items,
    update: vi.fn(),
    _source: { system: { abilities, attributes: { hp } } },
    system: {
      abilities: { str: { value: 19 } },
      attributes: { hp: { max: 12, effectiveMax: 12 } },
      details: { level: 1 },
    },
  };
  const advancement = {
    type: "HitPoints",
    value: { 1: "max" } as Record<string, string>,
  };
  const calling = {
    type: "class",
    parent: actor,
    system: {
      levels: 1,
      hd: { denomination: "d10", spent: 0 },
      advancement: { hpId: advancement },
    },
    update: vi.fn(),
  };
  items.push(calling);
  return { actor, calling, wait, hp, abilities, advancement };
}
function assign(slots: string[]) {
  return ({
    buttons,
  }: {
    buttons: {
      action: string;
      callback: (event: null, button: unknown) => unknown;
    }[];
  }) =>
    buttons
      .find((b) => b.action === "assign")!
      .callback(null, {
        form: {
          elements: Object.fromEntries(
            keys.map((k, i) => [k, { value: slots[i] }]),
          ),
        },
      });
}
it("applies a permutation as source scores only, not prepared bonuses", async () => {
  const { actor, wait } = setup();
  wait
    .mockResolvedValueOnce("standard")
    .mockImplementationOnce(assign(["5", "1", "0", "2", "3", "4"]))
    .mockResolvedValueOnce("apply");
  expect(await statsStep(actor)).toBe(true);
  expect(actor.update).toHaveBeenCalledWith(
    Object.fromEntries(
      keys.map((k, i) => [
        `system.abilities.${k}.value`,
        [8, 14, 15, 13, 12, 10][i],
      ]),
    ),
  );
});
it("rolls once per slot, retries duplicate slots without rerolling tied scores", async () => {
  const { actor, wait } = setup();
  const evaluate = vi.fn(async () => ({ total: 12 }));
  vi.stubGlobal(
    "Roll",
    class {
      constructor(formula: string) {
        expect(formula).toBe("4d6kh3");
      }
      evaluate = evaluate;
    },
  );
  wait
    .mockResolvedValueOnce("roll")
    .mockImplementationOnce(assign(["0", "0", "2", "3", "4", "5"]))
    .mockImplementationOnce(assign(["0", "1", "2", "3", "4", "5"]))
    .mockResolvedValueOnce("apply");
  expect(await statsStep(actor)).toBe(true);
  expect(evaluate).toHaveBeenCalledTimes(6);
  expect(actor.update.mock.calls[0][0]["system.abilities.con.value"]).toBe(12);
});
it.each([
  ["keep", true],
  [null, false],
  ["cancel", false],
])("preserves scores on %s", async (action, result) => {
  const { actor, wait, abilities } = setup();
  abilities.str.value = 14;
  wait.mockResolvedValueOnce(action);
  expect(await statsStep(actor)).toBe(result);
  expect(actor.update).not.toHaveBeenCalled();
});
it("requires explicit replacement and rechecks ownership after confirmation", async () => {
  const { actor, wait, abilities } = setup();
  abilities.dex.value = 16;
  wait
    .mockResolvedValueOnce("standard")
    .mockImplementationOnce(assign(keys.map((_, i) => String(i))))
    .mockResolvedValueOnce(null);
  expect(await statsStep(actor)).toBe(false);
  wait
    .mockResolvedValueOnce("standard")
    .mockImplementationOnce(assign(keys.map((_, i) => String(i))))
    .mockImplementationOnce(() => {
      actor.isOwner = false;
      return "apply";
    });
  await expect(statsStep(actor)).rejects.toThrow(/ownership/);
  expect(actor.update).not.toHaveBeenCalled();
});
it("preserves applied ASIs in source values exactly once", async () => {
  const { actor, abilities, wait } = setup();
  abilities.str.value = 12;
  actor.items.push({
    system: {
      advancement: {
        a: {
          type: "AbilityScoreImprovement",
          value: { type: "asi", assignments: { str: 2 } },
        },
      },
    },
  });
  wait
    .mockResolvedValueOnce("standard")
    .mockImplementationOnce(assign(keys.map((_, i) => String(i))))
    .mockResolvedValueOnce("apply");
  await statsStep(actor);
  expect(actor.update.mock.calls[0][0]["system.abilities.str.value"]).toBe(17);
});
it("uses prepared max only when current HP is unset; never writes HD or max", async () => {
  const { actor, calling, hp } = setup();
  actor.update.mockImplementation(() => {
    hp.value = 12;
  });
  await syncVitals(actor, calling);
  await syncVitals(actor, calling);
  expect(actor.update.mock.calls).toEqual([
    [{ "system.attributes.hp.value": 12 }],
  ]);
  expect(calling.update).not.toHaveBeenCalled();
});
it("repairs an empty imported advancement before reading derived HP", async () => {
  const { actor, calling, advancement } = setup();
  advancement.value = {};
  calling.update.mockImplementation(() => {
    advancement.value[1] = "max";
    actor.system.attributes.hp.effectiveMax = 14;
  });
  await syncVitals(actor, calling);
  expect(calling.update).toHaveBeenCalledWith({
    "system.advancement.hpId.value.1": "max",
  });
  expect(actor.update).toHaveBeenCalledWith({
    "system.attributes.hp.value": 14,
  });
});
it.each(["dead", "hurt", "override", "spent", "multiclass", "higher"])(
  "skips %s characters",
  async (mode) => {
    const { actor, calling, hp, advancement } = setup();
    advancement.value = {};
    if (mode === "dead") hp.value = 0;
    if (mode === "hurt") hp.value = 4;
    if (mode === "override") hp.max = 18;
    if (mode === "spent") calling.system.hd.spent = 1;
    if (mode === "multiclass") actor.items.push({ type: "class" });
    if (mode === "higher") calling.system.levels = 10;
    await syncVitals(actor, calling);
    expect(actor.update).not.toHaveBeenCalled();
    expect(calling.update).not.toHaveBeenCalled();
  },
);
it("rejects detached classes and nonowners", async () => {
  const { actor, calling } = setup();
  await expect(syncVitals(actor, { ...calling })).rejects.toThrow();
  actor.isOwner = false;
  await expect(syncVitals(actor, calling)).rejects.toThrow();
  await expect(statsStep(actor)).rejects.toThrow();
});

it("refuses to write tampered or out-of-method score arrays to the sheet", async () => {
  const { actor } = setup();
  const tampered = [
    // Not a permutation of the standard array.
    { method: "standard", values: [18, 18, 18, 18, 18, 18], pool: null },
    { method: "standard", values: [15, 14, 13, 12, 10, 7], pool: null },
    // Wrong count.
    { method: "standard", values: [15, 14, 13, 12, 10], pool: null },
    // Point buy past the 27-point budget (options were tampered with).
    { method: "point", values: [15, 15, 15, 15, 15, 15], pool: null },
    // Manual outside the printed 3–18 range.
    { method: "manual", values: [20, 10, 10, 10, 10, 10], pool: null },
    // Rolled values must still match the rolled pool.
    {
      method: "roll",
      values: [17, 12, 12, 12, 12, 10],
      pool: [16, 12, 12, 12, 12, 10],
    },
    // Unknown method.
    { method: "bogus", values: [15, 14, 13, 12, 10, 8], pool: null },
  ];
  for (const state of tampered) {
    await expect(applyScores(actor, state)).rejects.toThrow(/score/i);
  }
  expect(actor.update).not.toHaveBeenCalled();
  // A legitimate swapped standard array still applies.
  const swapped = {
    method: "standard",
    values: [8, 14, 15, 13, 12, 10],
    pool: null,
  };
  await expect(applyScores(actor, swapped)).resolves.toBe(true);
  expect(actor.update).toHaveBeenCalledWith(
    Object.fromEntries(
      keys.map((k, i) => [
        `system.abilities.${k}.value`,
        [8, 14, 15, 13, 12, 10][i],
      ]),
    ),
  );
});

it("waits for the roll button before showing rolled scores", async () => {
  const { actor } = setup();
  const evaluate = vi.fn(async () => ({ total: 12 }));
  vi.stubGlobal(
    "Roll",
    class {
      evaluate = evaluate;
    },
  );

  const selected = await changeScores(
    actor,
    initialScores(actor),
    "method",
    "roll",
  );
  const initial = scoreModel(actor, selected);

  expect(evaluate).not.toHaveBeenCalled();
  expect(selected.pool).toEqual([]);
  expect(selected.values).toEqual(Array(6).fill(null));
  expect(
    initial.html.match(/<option value="" selected>—<\/option>/g),
  ).toHaveLength(6);
  expect(initial.html).toContain('data-score="roll">Roll again</button>');
  expect(initial.html).not.toContain('class="score-pool"');

  const rolled = await changeScores(actor, selected, "roll", null);
  expect(evaluate).toHaveBeenCalledTimes(6);
  expect(rolled.pool).toEqual(Array(6).fill(12));
  expect(scoreModel(actor, rolled).html).toContain(
    'data-score="roll">Roll again</button>',
  );
});

it("implements P22 inline score methods (initialScores, scoreModel, changeScores, applyScores)", async () => {
  const { actor } = setup();
  const init = initialScores(actor);
  expect(init).toEqual({
    method: "standard",
    values: Array(6).fill(null),
    pool: null,
  });

  const model = scoreModel(actor, init);
  expect(model.html).toContain("Standard array");
  expect(model.valid).toBe(false);
  expect(model.html.match(/value="" selected/g)).toHaveLength(6);
  expect(model.html).toContain('class="score-pool"');
  const first = await changeScores(actor, init, "assign", {
    index: 0,
    value: "15",
  });
  expect(scoreModel(actor, first).html).toContain("<s>15</s>");
  expect(
    (await changeScores(actor, first, "assign", { index: 1, value: "15" }))
      .values[1],
  ).toBeNull();
  expect(
    await changeScores(actor, first, "assign", { index: 0, value: "" }),
  ).toEqual(init);
  vi.stubGlobal(
    "Roll",
    class {
      async evaluate() {
        return { total: 12 };
      }
    },
  );
  let rolled = await changeScores(actor, init, "method", "roll");
  rolled = await changeScores(actor, rolled, "roll", null);
  expect(rolled.values).toEqual(init.values);
  for (let index = 0; index < 6; index++) {
    rolled = await changeScores(actor, rolled, "assign", {
      index,
      value: "12",
    });
    expect(scoreModel(actor, rolled).html.match(/<s>12<\/s>/g)).toHaveLength(
      index + 1,
    );
  }
  expect(scoreModel(actor, rolled).valid).toBe(true);
  expect((await changeScores(actor, rolled, "roll", null)).values).toEqual(
    init.values,
  );
  expect(model.locked).toBe(false);

  const pointState = await changeScores(actor, init, "method", "point");
  expect(pointState.method).toBe("point");
  expect(pointState.values).toEqual([8, 8, 8, 8, 8, 8]);

  const pointModel = scoreModel(actor, pointState);
  expect(pointModel.html).toContain("Point buy");
  for (const fourth of [8, 9]) {
    const state = { ...pointState, values: [15, 15, 15, fourth, 8, 8] };
    expect(scoreModel(actor, state).valid).toBe(fourth === 8);
  }

  const res = await applyScores(actor, pointState);
  expect(res).toBe(true);
  expect(actor.update).toHaveBeenCalled();
});
