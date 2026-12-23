import { afterEach, describe, expect, it, vi } from "vitest";
import {
  openCreatorWorkspace,
  workspaceState,
} from "../apps/foundry-module/src/creator-workspace.js";

// Synthetic fixtures only (docs/AGENTS.md rule 2).
afterEach(() => vi.unstubAllGlobals());

const collection = "world.b";
const uuidOf = (id: string) => `Compendium.${collection}.Item.${id}`;

const ids = {
  race: "raceaaaaaaaaaaaa",
  race2: "racebbbbbbbbbbbb",
  cls: "class00000000000",
  bg: "backg00000000000",
  feat: "feat000000000000",
  sword: "sword00000000000",
  torch: "torch00000000000",
};
for (const v of Object.values(ids))
  if (!/^[a-zA-Z0-9]{16}$/.test(v)) throw new Error("bad fixture id " + v);
const gearPlan = {
  groups: [
    [
      [{ label: "A weapon", ids: ["w1"], quantity: 1 }],
      [{ label: "A torch", ids: ["t1"], quantity: 1 }],
    ],
  ],
};
function packDoc(
  type: string,
  id: string,
  name: string,
  entry: string,
  flags: object = {},
) {
  const data = {
    _id: id,
    type,
    name,
    flags: {
      tomeshare: { entryId: entry, bundleId: "b", schemaVersion: 1, ...flags },
    },
    system: { advancement: {} },
  };
  return {
    ...data,
    id,
    uuid: uuidOf(id),
    pack: collection,
    visible: true,
    toObject: () => structuredClone(data),
  };
}

function fakeDom() {
  const node = () => {
    const el: Record<string, unknown> = {
      innerHTML: "",
      textContent: "",
      className: "",
      id: "",
      dataset: {},
      hidden: false,
      appendChild: () => {},
      addEventListener: () => {},
      matches: () => false,
      querySelector: () => null,
      querySelectorAll: () => [],
      replaceChildren: () => {},
      focus: () => {},
    };
    return el;
  };
  const doc = {
    createElement: () => node(),
    getElementById: () => null,
    head: node(),
  };
  vi.stubGlobal("document", doc);
}

class FakeApplicationV2 {
  rendered = false;
  element: unknown = null;
  closed = false;
  _renderHTML?: () => unknown;
  _onRender?: () => void | Promise<void>;
  _onClose?: () => void | Promise<void>;
  async render() {
    this.element = this._renderHTML?.();
    this.rendered = true;
    await this._onRender?.();
  }
  bringToFront() {}
  async close() {
    await this._onClose?.();
    this.rendered = false;
    this.closed = true;
  }
}

function setPath(root: object, path: string, value: unknown) {
  const parts = path.split(".");
  let t = root as Record<string, unknown>;
  for (let i = 0; i < parts.length - 1; i++) {
    t[parts[i]] ??= {};
    t = t[parts[i]] as Record<string, unknown>;
  }
  t[parts.at(-1)!] = value;
}

interface SheetItem {
  type: string;
  name: string;
  [k: string]: unknown;
}

export function setup(opts: { user?: string; world?: string } = {}) {
  fakeDom();
  const confirm = vi.fn(async () => true);
  vi.stubGlobal("foundry", {
    applications: {
      api: { ApplicationV2: FakeApplicationV2, DialogV2: { confirm } },
    },
  });
  const notices = { info: vi.fn(), error: vi.fn() };
  vi.stubGlobal("ui", { notifications: notices });

  const docs = [
    packDoc("race", ids.race, "Bardings", "folk:culture", {
      creatorGear: { currency: { sp: 17 }, groups: [] },
    }),
    packDoc("race", ids.race2, "Dark Folk", "evil:culture"),
    packDoc("class", ids.cls, "Captains", "job", {
      creatorFeatures: { kind: "class", ids: ["lead"] },
      creatorGear: gearPlan,
    }),
    packDoc("background", ids.bg, "A Patient Hunter", "hunt:background", {
      creatorBackground: { cultureId: "folk" },
    }),
    packDoc("feat", ids.feat, "Leadership", "lead"),
    packDoc("weapon", ids.sword, "Sword", "w1"),
    packDoc("equipment", ids.torch, "Torch", "t1"),
  ];
  const pack = {
    collection,
    metadata: { packageType: "world", label: "Book" },
    documentName: "Item",
    visible: true,
    testUserPermission: () => true,
    getIndex: vi.fn(async () => docs),
    getDocument: vi.fn(async (id: string) => docs.find((d) => d.id === id)),
  };
  const world = opts.world ?? "w1";
  const gameStub = {
    system: { id: "dnd5e" },
    user: { id: opts.user ?? "u1" },
    world: { id: world },
    packs: new Map([[collection, pack]]),
    settings: { get: () => false },
  };
  vi.stubGlobal("game", gameStub);

  const flags: Record<string, unknown> = {};
  const items: SheetItem[] = [];
  const actor = {
    events: [] as string[],
    type: "character",
    isOwner: true,
    pack: undefined,
    uuid: "Actor.A1",
    name: "Test Hero",
    img: "icons/svg/hair.svg",
    system: {
      details: { level: 1 },
      abilities: Object.fromEntries(
        ["str", "dex", "con", "int", "wis", "cha"].map((k) => [
          k,
          { value: 10 },
        ]),
      ),
      attributes: { hp: { value: 12, max: 12 }, ac: { value: 10 } },
      currency: { sp: 0, gp: 4 },
      traits: { languages: { custom: "" } },
    },
    flags,
    items,
    updateLog: [] as object[],
    update: vi.fn(async (patch: Record<string, unknown>) => {
      actor.updateLog.push(patch);
      for (const [path, value] of Object.entries(patch)) {
        actor.events.push("update:" + path);
        if (path === "name" && typeof value === "string") actor.name = value;
        else if (path === "img" && typeof value === "string") actor.img = value;
        else setPath(actor, path, value);
      }
    }),
    createEmbeddedDocuments: vi.fn(async (_t: string, list: SheetItem[]) => {
      actor.events.push("create:" + list[0].type);
      const created = list.map((d, i) => {
        const item: SheetItem = {
          ...d,
          id: "emb" + i + Date.now(),
          parent: actor,
        };
        if (item.type === "class")
          item.system = { ...(item.system as object), levels: 1 };
        actor.items.push(item);
        return item;
      });
      return created;
    }),
    toObject: () => ({
      name: actor.name,
      type: actor.type,
      img: actor.img,
      system: actor.system,
      flags: actor.flags,
      items: actor.items.map((i) => {
        const rest = { ...i };
        delete rest.parent;
        return rest;
      }),
    }),
  };
  const actions = () => app.constructor.DEFAULT_OPTIONS.actions;
  let app: Awaited<ReturnType<typeof openCreatorWorkspace>>;
  const open = async () => {
    app = await openCreatorWorkspace(actor);
    return app;
  };
  const pick = async (step: string, id: string) =>
    actions().select.call(
      app,
      {},
      {
        dataset: { step, uuid: uuidOf(id) },
      },
    );
  const step = async (to: string) =>
    actions().step.call(
      app,
      { target: { dataset: { value: to } } },
      {
        dataset: { action: "step", value: to },
      },
    );
  const next = async () =>
    actions().next.call(app, {}, { dataset: { action: "next" } });
  const commit = async () =>
    actions().commit.call(app, {}, { disabled: false });
  const html = () => app.element.innerHTML as string;
  const draft = () =>
    (actor.flags.tomeshare ?? {}) as Record<string, Record<string, string>>;
  return {
    actor,
    pack,
    docs,
    confirm,
    notices,
    game: gameStub,
    world,
    draft,
    open,
    pick,
    step,
    next,
    commit,
    html,
    app: () => app,
  };
}

async function pickCore(t: ReturnType<typeof setup>) {
  await t.open();
  await t.pick("culture", ids.race);
  await t.pick("calling", ids.cls);
  await t.step("background");
  const s = workspaceState(t.actor)!;
  for (let i = 0; i < 50 && s.bgRows === undefined; i++)
    await new Promise((r) => setTimeout(r, 0));
  await t.pick("background", ids.bg);
  return s;
}

// The next background creation throws, as if the player cancelled the
// advancement prompt; every other create still works.
function cancelNextBackground(t: ReturnType<typeof setup>) {
  const original = t.actor.createEmbeddedDocuments.getMockImplementation()!;
  let armed = true;
  t.actor.createEmbeddedDocuments.mockImplementation(
    async (type: string, list: SheetItem[]) => {
      if (armed && list[0].type === "background") {
        armed = false;
        throw new Error("User cancelled");
      }
      return original(type, list);
    },
  );
}

describe("creator workspace", () => {
  it("renders the approved order with live summary, source labels, search, and nested details", async () => {
    const t = setup();
    await t.open();
    const nav = t.html();
    for (const [a, b] of [
      ["Ability Scores", "Heroic Culture"],
      ["Heroic Culture", "Calling"],
      ["Calling", "Background"],
      ["Background", "Features"],
      ["Features", "Starting Equipment"],
      ["Starting Equipment", "Identity"],
      ["Identity", "Review"],
    ])
      expect(nav.indexOf(a)).toBeLessThan(nav.indexOf(b));
    // Step 1 is ability picking with all four approved methods.
    expect(nav).toContain("Point buy");
    expect(nav).toContain("Manual");
    // Live summary mirrors the sheet.
    expect(nav).toContain("12 / 12");
    await t.step("culture");
    expect(t.html()).toContain('<input type="search"');
    expect(t.html()).toContain("<details");
    expect(t.html()).toContain(">b<"); // source label from the imported book
    expect(t.html()).toContain("Bardings");
  });

  it("blocks Continue until required picks exist", async () => {
    const t = setup();
    await t.open();
    await t.next(); // abilities → culture (default scores satisfy step 1)
    const s = workspaceState(t.actor)!;
    expect(s.step).toBe("culture");
    await t.next();
    expect(s.step).toBe("culture");
    expect(s.error).toMatch(/culture/i);
    expect(t.html()).toContain("heroic culture");
  });

  it("confirms backtracking that would discard dependent choices", async () => {
    const t = setup();
    const s = await pickCore(t);
    expect(s.selected.background).toBeTruthy();
    t.confirm.mockResolvedValueOnce(false);
    await t.pick("culture", ids.race2);
    expect(t.confirm).toHaveBeenCalled();
    expect(s.selected.background).toBeTruthy(); // declined: nothing lost
    t.confirm.mockResolvedValueOnce(true);
    await t.pick("culture", ids.race2);
    expect(s.selected.culture).toMatchObject({ entry: "evil:culture" });
    expect(s.selected.background).toBeUndefined();
  });

  it("applies scores before class, survives partial cancellation, guards duplicate clicks, preserves numeric HP", async () => {
    const t = setup();
    const s = await pickCore(t);
    // A cancelled background grant leaves earlier applies intact.
    cancelNextBackground(t);
    await t.commit();
    expect(s.committed).toBe(false);
    expect([...s.applied].sort()).toEqual(["abilities", "calling", "culture"]);
    // Two rapid clicks must not double-apply anything.
    const first = t.commit();
    const second = t.commit();
    await Promise.all([first, second]);
    expect(s.error).toBe("");
    expect(s.committed).toBe(true);
    const created = t.actor.events.filter((e: string) =>
      e.startsWith("create:"),
    );
    expect(created.filter((x: string) => x === "create:class")).toHaveLength(1);
    expect(created.filter((x: string) => x === "create:race")).toHaveLength(1);
    expect(
      created.filter((x: string) => x === "create:background"),
    ).toHaveLength(1);
    // Scores were written before the class was created.
    const scoreAt = t.actor.events.findIndex((e: string) =>
      e.startsWith("update:system.abilities"),
    );
    const classAt = t.actor.events.indexOf("create:class");
    expect(scoreAt).toBeGreaterThanOrEqual(0);
    expect(classAt).toBeGreaterThanOrEqual(0);
    expect(scoreAt).toBeLessThan(classAt);
    // Numeric HP was preserved (no formula re-derivation clobbered it).
    expect(t.actor.system.attributes.hp).toEqual({ value: 12, max: 12 });
    // Applied choices are locked: scores and picks cannot be re-specced here.
    await t.step("abilities");
    expect(t.html()).toContain("cannot change");
    await t.step("culture");
    expect(t.html()).toMatch(/already/i);
  });

  it("blocks a commit when the sheet changed outside the Creator, then resumes safely", async () => {
    const t = setup();
    const s = await pickCore(t);
    cancelNextBackground(t);
    await t.commit(); // applied: culture + calling; background cancelled
    t.actor.items.push({ type: "loot", name: "Stray loot", flags: {} }); // external edit
    await t.commit();
    expect(s.error).toMatch(/outside the Creator/i);
    expect(t.actor.events).not.toContain("create:background");
    // Reopening re-snapshots; the retry only applies what is still missing.
    await openCreatorWorkspace(t.actor);
    await t.commit();
    expect(s.committed).toBe(true);
    const created = t.actor.events.filter((e: string) =>
      e.startsWith("create:"),
    );
    expect(created.filter((x: string) => x === "create:race")).toHaveLength(1);
    expect(
      created.filter((x: string) => x === "create:background"),
    ).toHaveLength(1);
  });

  it("finishes features, gear, and identity, then clears the saved draft", async () => {
    const t = setup();
    const s = await pickCore(t);
    await t.commit();
    expect((s.feats as { entry: string }[]).map((f) => f.entry)).toEqual([
      "lead",
    ]);
    await t.step("features");
    expect(t.html()).toContain("Leadership");
    const actions = t.app().constructor.DEFAULT_OPTIONS.actions;
    await actions.addFeat.call(
      t.app(),
      {},
      { dataset: { uuid: uuidOf(ids.feat) } },
    );
    expect(t.actor.items.some((i) => i.name === "Leadership")).toBe(true);
    await t.next(); // features → equipment (committed, allowed)
    for (let i = 0; i < 50 && !s.gearHtml; i++)
      await new Promise((r) => setTimeout(r, 0));
    expect(s.gearHtml).toContain('data-gear="group0"');
    s.gearSel = { group0: "0" };
    s.identity = { name: "Fresh Name" };
    await t.step("review");
    await actions.finish.call(t.app(), {}, { disabled: false });
    expect(t.actor.items.some((i) => i.name === "Sword")).toBe(true);
    expect(t.actor.system.currency.sp).toBe(17);
    expect(t.actor.name).toBe("Fresh Name");
    expect(t.draft().creatorDraft).toBeNull();
    expect(t.app().closed).toBe(true);
    expect(workspaceState(t.actor)).toBeUndefined();
  });

  it("prepares equipment when reached by nav or Back, not only by Continue", async () => {
    const t = setup();
    const s = await pickCore(t);
    await t.commit();
    // The nav/footer buttons use the step action (this also covers Back from
    // identity and a resumed session navigating back to equipment).
    await t.step("equipment");
    for (let i = 0; i < 50 && !s.gearHtml; i++)
      await new Promise((r) => setTimeout(r, 0));
    expect(s.gearHtml).toContain('data-gear="group0"');
    expect(t.html()).toContain('data-gear="group0"');
    expect(t.html()).not.toContain("Loading…");
  });

  it("treats items applied outside the Creator as applied, never re-grants them", async () => {
    const t = setup();
    const s = await pickCore(t);
    // The player drags the chosen culture onto the sheet from the compendium
    // while the workspace is open. The commit must reconcile, not deadlock.
    t.actor.items.push({
      type: "race",
      name: "Bardings",
      flags: { tomeshare: { entryId: "folk:culture", bundleId: "b" } },
      system: { advancement: {} },
    });
    await t.commit();
    expect(s.error).toBe("");
    expect([...s.applied].sort()).toEqual([
      "abilities",
      "background",
      "calling",
      "culture",
    ]);
    expect(s.committed).toBe(true);
    expect(t.actor.items.filter((i) => i.type === "race")).toHaveLength(1);
    expect(
      t.actor.events.filter((e: string) => e === "create:race"),
    ).toHaveLength(0);
  });

  it("flushes the draft on Save & Exit", async () => {
    const t = setup();
    await t.open();
    await t.pick("culture", ids.race);
    const actions = t.app().constructor.DEFAULT_OPTIONS.actions;
    await actions.saveExit.call(t.app(), {}, { disabled: false });
    const saved = t.draft().creatorDraft as unknown as Record<
      string,
      Record<string, string>
    >;
    expect(saved.selected.culture).toBe(uuidOf(ids.race));
    expect(saved.scope).toEqual({
      world: t.world,
      user: "u1",
      actor: "Actor.A1",
    });
    expect(t.app().closed).toBe(true);
  });

  it("resumes a true fresh reload scoped to this world/user/actor", async () => {
    const t = setup();
    await t.open();
    await t.pick("culture", ids.race);
    await t.step("background");
    const actions = t.app().constructor.DEFAULT_OPTIONS.actions;
    await actions.saveExit.call(t.app(), {}, { disabled: false });
    // A class grant that completed but lost its acknowledgement is on the sheet.
    t.actor.items.push({
      type: "class",
      name: "Captains",
      flags: { dnd5e: { sourceId: uuidOf(ids.cls) } },
      system: { advancement: {} },
    });
    vi.resetModules();
    const fresh =
      await import("../apps/foundry-module/src/creator-workspace.js");
    const app2 = await fresh.openCreatorWorkspace(t.actor);
    const s = fresh.workspaceState(t.actor);
    expect(s.selected.culture).toMatchObject({ entry: "folk:culture" });
    expect(s.step).toBe("background");
    // The lost acknowledgement reconciles as applied; the pick is locked.
    expect([...s.applied]).toContain("calling");
    expect(s.scoresApplied).toBe(true);
    const acts = app2.constructor.DEFAULT_OPTIONS.actions;
    await acts.step.call(
      app2,
      { target: { dataset: { value: "calling" } } },
      {
        dataset: { action: "step", value: "calling" },
      },
    );
    expect(app2.element.innerHTML).toMatch(/already/i);
    await acts.step.call(
      app2,
      { target: { dataset: { value: "abilities" } } },
      {
        dataset: { action: "step", value: "abilities" },
      },
    );
    expect(app2.element.innerHTML).toContain("cannot change");
  });

  it("starts clean when the saved draft belongs to another user", async () => {
    const t = setup();
    await t.open();
    await t.pick("culture", ids.race);
    const actions = t.app().constructor.DEFAULT_OPTIONS.actions;
    await actions.saveExit.call(t.app(), {}, { disabled: false });
    vi.stubGlobal("game", { ...t.game, user: { id: "someone-else" } });
    vi.resetModules();
    const fresh =
      await import("../apps/foundry-module/src/creator-workspace.js");
    await fresh.openCreatorWorkspace(t.actor);
    const s = fresh.workspaceState(t.actor);
    expect(Object.keys(s.selected)).toEqual([]);
    expect([...s.applied]).toEqual([]);
  });
});
