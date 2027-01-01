// Headless completion of a native dnd5e 6.x advancement manager.
// The caller supplies the manager; this module never creates an actor or item.

function stringArray(value, id) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string"))
    throw new TypeError(`Expected a string array for ${id}.`);
  return [...value];
}

function nativeError(advancement, error) {
  const ErrorType = advancement?.constructor?.ERROR;
  if (!ErrorType || error instanceof ErrorType) return error;
  return new ErrorType(error.message, { selector: null });
}

function choiceCount(advancement, level) {
  const choice = advancement.configuration?.choices?.[level];
  return Number(choice?.count ?? 0);
}

async function submitTrait(flow, supplied) {
  const advancement = flow.advancement;
  const level = flow.level;
  const selected = stringArray(supplied, advancement.id);
  const required = (advancement.configuration?.choices ?? []).reduce(
    (total, choice) => total + Number(choice?.count ?? 0),
    0,
  );
  if (selected.length < required)
    throw new Error(
      `Missing choices for ${advancement.id}: expected ${required}, received ${selected.length}.`,
    );
  const keys = new Set(advancement.configuration?.grants ?? []);
  // Preserve native singleton/fixed choices when the system offers them.
  // Custom token pools ("skills:*", "tool:game:*") are resolved by the
  // Creator's own planner; the system cannot evaluate them and throws, so
  // a failed evaluation simply means the system has no automatic value.
  let automatic = null;
  try {
    automatic = await advancement.automaticApplicationValue?.(level, {
      initial: true,
    });
  } catch {
    automatic = null;
  }
  for (const key of automatic?.chosen ?? []) keys.add(key);
  for (const key of selected) keys.add(key);
  for (const key of keys) {
    if (typeof flow._handleForm === "function")
      await flow._handleForm({}, {}, { object: { added: key } });
    else await advancement.apply(level, { key }, { automatic: true });
  }
}

async function submitItems(flow, supplied) {
  const advancement = flow.advancement;
  const level = flow.level;
  const type = advancement.type;
  const configuration = advancement.configuration ?? {};
  const entries =
    type === "ItemChoice"
      ? (configuration.pool ?? [])
      : (configuration.items ?? []);
  const allowed = new Set(entries.map((entry) => entry.uuid).filter(Boolean));
  const selected = stringArray(supplied, advancement.id);
  const required = type === "ItemChoice" ? choiceCount(advancement, level) : 0;
  if (selected.length < required)
    throw new Error(
      `Missing item choices for ${advancement.id}: expected ${required}, received ${selected.length}.`,
    );
  for (const uuid of selected) {
    if (!allowed.has(uuid))
      throw new Error(`Invalid item choice ${uuid} for ${advancement.id}.`);
  }
  const fixed =
    type === "ItemGrant"
      ? entries
          .filter((entry) => !configuration.optional || !entry.optional)
          .map((entry) => entry.uuid)
      : [];
  const uuids = [...new Set([...fixed, ...selected])];
  for (const uuid of uuids) {
    const item = await fromUuid(uuid);
    if (!item)
      throw new Error(
        `Unable to resolve item choice ${uuid} for ${advancement.id}.`,
      );
    advancement._validateItemType?.(item);
    const event = {
      target: { tagName: "DND5E-CHECKBOX", name: uuid, checked: true },
    };
    if (typeof flow._handleForm === "function")
      await flow._handleForm(event, {}, { object: {} });
    else
      await advancement.apply(level, { selected: [uuid] }, { automatic: true });
  }
}

async function submitAbilities(flow, supplied) {
  const advancement = flow.advancement;
  const selected = stringArray(supplied, advancement.id);
  if (!selected.length) return;
  const configuration = advancement.configuration ?? {};
  const locked = new Set(configuration.locked ?? []);
  const abilities = advancement.actor?.system?.abilities ?? {};
  for (const key of selected) {
    if (
      !abilities[key] ||
      advancement.canImprove?.(key) === false ||
      locked.has(key)
    )
      throw new Error(`Invalid ability choice ${key} for ${advancement.id}.`);
  }
  const available = flow.points?.available;
  if (typeof available === "number" && selected.length > available)
    throw new Error(`Not enough ability points for ${advancement.id}.`);
  if (typeof flow._handleForm === "function") {
    const object = {};
    for (const [key, ability] of Object.entries(abilities))
      object[`abilities.${key}`] = ability.value;
    for (const key of selected)
      object[`abilities.${key}`] = (object[`abilities.${key}`] ?? 0) + 1;
    await flow._handleForm({ target: {} }, {}, { object });
    return;
  }
  const assignments = {};
  for (const key of selected) assignments[key] = (assignments[key] ?? 0) + 1;
  await advancement.apply(
    flow.level,
    { type: "asi", assignments },
    { automatic: true },
  );
}

async function submitFlow(flow, answers) {
  const advancement = flow.advancement;
  const supplied = answers?.[advancement.id];
  switch (advancement.type) {
    case "HitPoints": {
      const level = flow.level;
      if (level === 1 && advancement.value?.[level] === "max") return;
      return advancement.apply(level, { [level]: "max" }, { automatic: true });
    }
    case "Trait":
      return submitTrait(flow, supplied);
    case "ItemGrant":
    case "ItemChoice":
      return submitItems(flow, supplied);
    case "Size": {
      const sizes = [...(advancement.configuration?.sizes ?? [])];
      const suppliedSize = Array.isArray(supplied) ? supplied[0] : supplied;
      if (Array.isArray(supplied) && supplied.length !== 1)
        throw new TypeError(`Expected one Size answer for ${advancement.id}.`);
      const size = suppliedSize ?? sizes[0] ?? "med";
      if (typeof size !== "string")
        throw new TypeError(
          `Size answer for ${advancement.id} must be a string.`,
        );
      if (sizes.length && !sizes.includes(size))
        throw new Error(`Invalid size ${size} for ${advancement.id}.`);
      return advancement.apply(flow.level, { size }, { automatic: true });
    }
    case "AbilityScoreImprovement":
      return submitAbilities(flow, supplied);
    case "Subclass": {
      const uuid = Array.isArray(supplied) ? supplied[0] : supplied;
      if (typeof uuid !== "string" || !uuid)
        throw new Error(`Missing subclass for ${advancement.id}.`);
      return advancement.apply(flow.level, { uuid }, { automatic: true });
    }
    default:
      throw new Error(
        `Unsupported advancement type ${advancement.type ?? "unknown"} at ${advancement.id}.`,
      );
  }
}

/** Apply a manager made with AdvancementManager.forNewItem(actor, data), without
 * inserting a dialog into the document. answers is keyed by advancement.id;
 * Trait/ItemGrant/ItemChoice values are string arrays, Size/Subclass are strings,
 * and AbilityScoreImprovement values are arrays of ability keys (one point each).
 * Native initial application, flow handlers, validation, completion hooks and
 * performBulkUpdate are retained. Rejects missing answers and native errors.
 */
export async function silentAdvance(manager, answers = {}) {
  if (!manager?.actor || !manager?.clone || !Array.isArray(manager?.steps))
    throw new TypeError(
      "silentAdvance requires an instantiated AdvancementManager.",
    );
  if (!manager.steps.length) return manager;
  const complete = manager.constructor?.DEFAULT_OPTIONS?.actions?.complete;
  if (typeof complete !== "function")
    throw new TypeError("AdvancementManager complete action is unavailable.");

  let resolveDone, rejectDone;
  const done = new Promise((resolve, reject) => {
    resolveDone = resolve;
    rejectDone = reject;
  });
  done.catch(() => {});
  let completed = false,
    failure = null,
    signalCount = 0;
  const waiters = [];
  const signal = () => {
    signalCount++;
    while (waiters.length) waiters.shift()();
  };
  const fail = (error) => {
    if (failure) return;
    failure = error instanceof Error ? error : new Error(String(error));
    rejectDone(failure);
    signal();
  };
  const waitSignal = () => {
    if (failure || completed) return Promise.resolve();
    if (signalCount > 0) {
      signalCount--;
      return Promise.resolve();
    }
    return new Promise((resolve) => waiters.push(resolve));
  };
  const hookIds = [
    [
      "dnd5e.advancementManagerComplete",
      Hooks.on("dnd5e.advancementManagerComplete", (app) => {
        if (app === manager) {
          completed = true;
          signal();
        }
      }),
    ],
    [
      "closeAdvancementManager",
      Hooks.on("closeAdvancementManager", (app) => {
        if (app !== manager) return;
        if (completed) resolveDone(manager);
        else fail(new Error("Advancement manager closed before completion."));
        signal();
      }),
    ],
  ];

  const originals = [];
  const replace = (object, key, value) => {
    originals.push([object, key, Object.getOwnPropertyDescriptor(object, key)]);
    object[key] = value;
  };
  const originalRender = manager.render;
  const originalClose = manager.close;
  if (manager.options)
    replace(manager, "options", {
      ...manager.options,
      automaticApplication: false,
    });
  replace(manager, "_insertElement", async () => {});
  replace(manager, "_renderHTML", async () => "");
  replace(manager, "_replaceHTML", () => {});
  replace(manager, "_onRender", () => {});
  replace(manager, "setPosition", () => {});
  replace(manager, "maximize", async function () {
    return this;
  });
  replace(manager, "bringToFront", function () {
    return this;
  });
  replace(manager, "render", async function (...args) {
    try {
      const result = await originalRender.apply(this, args);
      signal();
      return result;
    } catch (error) {
      fail(error);
      signal();
      return this;
    }
  });
  replace(manager, "close", async function (options = {}) {
    try {
      return await originalClose.call(this, { ...options, animate: false });
    } catch (error) {
      fail(error);
      return this;
    }
  });
  for (const step of manager.steps) {
    const flow = step.flow;
    if (!flow) continue;
    replace(flow, "submit", async function () {
      try {
        return await submitFlow(this, answers);
      } catch (error) {
        throw nativeError(this.advancement, error);
      }
    });
    if (typeof flow._updateObject === "function")
      replace(flow, "_updateObject", async function () {
        return submitFlow(this, answers);
      });
  }

  try {
    const initialAutomatic = manager.steps[0]?.automatic === true;
    await manager.render(true);
    signalCount = 0;
    if (initialAutomatic && !completed && !failure) await waitSignal();
    while (!completed && !failure) {
      if (!manager.step) {
        await done;
        break;
      }
      if (manager.step.error) throw manager.step.error;
      signalCount = 0;
      await complete.call(
        manager,
        {},
        { disabled: false, dataset: { action: "complete" } },
      );
      if (!completed && !failure) await waitSignal();
    }
    await done;
    return manager;
  } catch (error) {
    fail(error);
    await done.catch(() => {});
    throw failure ?? error;
  } finally {
    for (const [key, id] of hookIds) Hooks.off(key, id);
    for (const [object, key, descriptor] of originals.reverse()) {
      if (descriptor) Object.defineProperty(object, key, descriptor);
      else delete object[key];
    }
  }
}
