import { afterEach, expect, it, vi } from "vitest";
import { silentAdvance } from "../apps/foundry-module/src/creator-silent.js";

afterEach(() => vi.unstubAllGlobals());

type Mock = ReturnType<typeof vi.fn>;
type HookHandler = (app: ManagerHarness) => void;
type ActorDouble = {
  synthetic: boolean;
  items: Map<string, unknown>;
  performBulkUpdate: Mock;
};
type CloneDouble = ActorDouble & {
  reset: Mock;
  toObject: () => { synthetic: boolean; items: unknown[] };
  system: { abilities: Record<string, { value: number }> };
};
type AdvancementDouble = {
  id: string;
  type: string;
  actor: CloneDouble;
  configuration: Record<string, unknown>;
  value: Record<string, unknown>;
  apply: Mock;
};
type FlowDouble = {
  advancement: AdvancementDouble;
  level: number;
  initial: boolean;
  submit?: (event: unknown) => Promise<unknown>;
  _updateObject?: (event: unknown, data: unknown) => Promise<unknown>;
  _handleForm?: (
    event: unknown,
    form: unknown,
    data: { object: { added: string } },
  ) => Promise<unknown>;
  getAutomaticApplicationValue?: () => Promise<unknown>;
};
type StepDouble = { type: string; flow: FlowDouble };

function hookBus() {
  const handlers = new Map<string, Map<number, HookHandler>>();
  let nextId = 0;
  const each = (key: string, callback: (handler: HookHandler) => void) => {
    for (const handler of handlers.get(key)?.values() ?? []) callback(handler);
  };
  return {
    on: vi.fn((key: string, handler: HookHandler) => {
      const id = ++nextId;
      if (!handlers.has(key)) handlers.set(key, new Map());
      handlers.get(key)!.set(id, handler);
      return id;
    }),
    off: vi.fn((key: string, id: number) => {
      handlers.get(key)?.delete(id);
    }),
    call: vi.fn((key: string, app: ManagerHarness) => {
      let result = true;
      each(key, (handler) => {
        if (handler(app) === false) result = false;
      });
      return result;
    }),
    callAll: vi.fn((key: string, app: ManagerHarness) => {
      each(key, (handler) => handler(app));
    }),
  };
}

// A small native-lifecycle harness: dnd5e's manager uses a static complete
// action, render() drives automatic steps, and close() emits the close hook.
class ManagerHarness {
  static DEFAULT_OPTIONS = {
    actions: {
      complete: async function (this: ManagerHarness) {
        await this.forward();
      },
    },
  };
  actor: ActorDouble;
  clone: CloneDouble;
  steps: StepDouble[];
  options: { automaticApplication: boolean };
  stepIndex: number | null = null;
  rendered = false;
  inserted = false;
  renderOptions: boolean[] = [];
  element = { querySelector: () => ({ classList: { remove: vi.fn() } }) };

  constructor(type: string, configuration: Record<string, unknown> = {}) {
    const hooks = hookBus();
    vi.stubGlobal("Hooks", hooks);
    this.actor = {
      synthetic: true,
      items: new Map(),
      performBulkUpdate: vi.fn(async () => {}),
    };
    this.clone = {
      synthetic: true,
      items: new Map(),
      reset: vi.fn(),
      toObject: () => ({ synthetic: true, items: [] }),
      system: {
        abilities: {
          str: { value: 10 },
          dex: { value: 10 },
          con: { value: 10 },
          int: { value: 10 },
          wis: { value: 10 },
          cha: { value: 10 },
        },
      },
    };
    const advancement: AdvancementDouble = {
      id: "pick",
      type,
      actor: this.clone,
      configuration,
      value: {},
      apply: vi.fn(async () => {}),
    };
    const flow: FlowDouble = { advancement, level: 1, initial: true };
    this.steps = [{ type: "forward", flow }];
    // This is AdvancementManager.DEFAULT_OPTIONS.automaticApplication in 6.1.2.
    this.options = { automaticApplication: false };
  }

  get step(): StepDouble | null {
    return this.stepIndex === null
      ? null
      : (this.steps[this.stepIndex] ?? null);
  }

  async render(_forced = false, options: Record<string, unknown> = {}) {
    if (this.steps.length && this.stepIndex === null) this.stepIndex = 0;
    this.renderOptions.push(this.options.automaticApplication);
    if (Hooks.call("dnd5e.preAdvancementManagerRender", this) === false) return;
    const automaticData =
      this.options.automaticApplication && options.direction !== "backward"
        ? await this.step?.flow?.getAutomaticApplicationValue?.()
        : false;
    if (this.step?.automatic || automaticData !== false) {
      await this.forward();
      return this;
    }
    // AdvancementManager.render applies initial data for AdvancementFlowV2.
    if (this.step?.flow?.initial)
      await this.step.flow.advancement.apply(
        this.step.flow.level,
        {},
        { initial: true },
      );
    this.rendered = true;
    this._insertElement();
    return this;
  }

  async forward() {
    do {
      const step = this.step;
      if (!step) break;
      const flow = step.flow;
      if (flow?.submit) await flow.submit({});
      else if (flow?._updateObject) await flow._updateObject({}, {});
      this.stepIndex = (this.stepIndex ?? 0) + 1;
    } while (this.step?.automatic);
    if (this.step) await this.render(true, { direction: "forward" });
    else await this.complete();
  }

  async complete() {
    await this.actor.performBulkUpdate(
      { actor: {}, create: [], delete: [], item: [] },
      { isAdvancement: true, updateOptions: { diff: false, recursive: false } },
    );
    Hooks.callAll("dnd5e.advancementManagerComplete", this);
    await this.close({ skipConfirmation: true });
  }

  async close(_options: Record<string, unknown> = {}) {
    this.rendered = false;
    Hooks.callAll("closeAdvancementManager", this);
    return this;
  }

  _insertElement() {
    this.inserted = true;
  }
}

function fixture(type: string, configuration: Record<string, unknown> = {}) {
  const manager = new ManagerHarness(type, configuration);
  const advancement = manager.steps[0].flow.advancement;
  return { manager, advancement, actor: manager.actor };
}

it("uses initial application and submits maximum HP without inserting a dialog", async () => {
  const { manager, advancement, actor } = fixture("HitPoints");
  await silentAdvance(manager, {});
  expect(advancement.apply).toHaveBeenCalledWith(1, {}, { initial: true });
  expect(advancement.apply).toHaveBeenCalledWith(
    1,
    { 1: "max" },
    { automatic: true },
  );
  expect(manager.renderOptions).toEqual([false]);
  expect(manager.inserted).toBe(false);
  expect(manager.rendered).toBe(false);
  expect(actor.performBulkUpdate).toHaveBeenCalledTimes(1);
});

it("passes selected trait paths through form handling and rejects missing choices", async () => {
  const configuration = {
    grants: [],
    choices: [{ count: 1, pool: ["skills:ath", "saves:cha"] }],
  };
  const { manager, advancement, actor } = fixture("Trait", configuration);
  const flow = manager.steps[0].flow;
  flow._handleForm = vi.fn(
    async (
      _event: unknown,
      _form: unknown,
      data: { object: { added: string } },
    ) => advancement.apply(flow.level, { key: data.object.added }),
  );
  await silentAdvance(manager, { pick: ["skills:ath", "saves:cha"] });
  expect(flow._handleForm).toHaveBeenCalledTimes(2);
  expect(advancement.apply).toHaveBeenCalledWith(1, { key: "skills:ath" });
  expect(advancement.apply).toHaveBeenCalledWith(1, { key: "saves:cha" });
  expect(actor.performBulkUpdate).toHaveBeenCalledTimes(1);

  const missing = fixture("Trait", configuration);
  await expect(silentAdvance(missing.manager, {})).rejects.toThrow(
    "Missing choices for pick",
  );
  expect(missing.actor.performBulkUpdate).not.toHaveBeenCalled();
});

it("passes item UUIDs, size keys and ability assignments to native apply", async () => {
  const uuid = "Compendium.world.test.Item.abcdefghijklmnop";
  const cases = [
    {
      type: "ItemChoice",
      configuration: { pool: [{ uuid }], choices: { 1: { count: 1 } } },
      answer: [uuid],
      expected: { selected: [uuid] },
    },
    {
      type: "Size",
      configuration: { sizes: ["sm", "med"] },
      answer: "sm",
      expected: { size: "sm" },
    },
    {
      type: "Size",
      configuration: { sizes: ["sm", "med"] },
      answer: ["med"],
      expected: { size: "med" },
    },
    {
      type: "AbilityScoreImprovement",
      configuration: { fixed: {}, locked: [] },
      answer: ["str", "str"],
      expected: { type: "asi", assignments: { str: 2 } },
    },
  ] as const;
  for (const { type, configuration, answer, expected } of cases) {
    const { manager, advancement } = fixture(type, configuration);
    if (type === "ItemChoice")
      vi.stubGlobal(
        "fromUuid",
        vi.fn(async () => ({ type: "feat" })),
      );
    await silentAdvance(manager, { pick: answer });
    expect(advancement.apply).toHaveBeenCalledWith(1, expected, {
      automatic: true,
    });
  }
});

it("propagates native render errors without completing the actor update", async () => {
  const { manager, advancement, actor } = fixture("Trait", {
    grants: [],
    choices: [{ count: 1, pool: ["skills:ath"] }],
  });
  manager.render = vi.fn(async () => {
    throw new Error("native rejection");
  });
  await expect(
    silentAdvance(manager, { pick: ["skills:ath"] }),
  ).rejects.toThrow("native rejection");
  expect(advancement.apply).toHaveBeenCalledTimes(0);
  expect(actor.performBulkUpdate).not.toHaveBeenCalled();
});
