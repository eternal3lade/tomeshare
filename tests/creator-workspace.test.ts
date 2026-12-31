import { afterEach, describe, expect, it, vi } from "vitest";
import {
  openCreatorWorkspace,
  workspaceState,
} from "../apps/foundry-module/src/creator-workspace.js";

// Synthetic fixtures only (docs/AGENTS.md rule 2).
afterEach(() => vi.unstubAllGlobals());

const collection = "world.b";
// Imported books land in their own world.<slug> collections (stream.js
// destination()); the Creator must treat those rows like the core ones.
const bookCollection = "world.fallenkingdom";
const uuidOf = (id: string) => `Compendium.${collection}.Item.${id}`;

const ids = {
  race: "raceaaaaaaaaaaaa",
  race2: "racebbbbbbbbbbbb",
  cls: "class00000000000",
  bg: "backg00000000000",
  feat: "feat000000000000",
  patron: "patron0000000000",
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
      tomeshare: {
        entryId: entry,
        bundleId: "abababababababab",
        schemaVersion: 1,
        ...flags,
      },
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
    // Support exactly the lookup the workspace's doc loader performs,
    // against the flat innerHTML string: '[data-doc="k"] .doc-body'.
    el.querySelector = (sel: string) => {
      const m = /^\[data-doc="(.*)"\] \.doc-body$/.exec(String(sel));
      if (!m) return null;
      const locate = () => {
        const html = String(el.innerHTML);
        const attr = html.indexOf(`data-doc="${m[1]}"`);
        if (attr < 0) return null;
        const open = '<div class="doc-body">';
        const s = html.indexOf(open, attr);
        if (s < 0) return null;
        return { html, start: s + open.length };
      };
      const self = el;
      return {
        get innerHTML() {
          const r = locate();
          if (!r) return "";
          const end = r.html.indexOf("</details>", r.start);
          return r.html.slice(r.start, end < 0 ? undefined : end);
        },
        set innerHTML(v: string) {
          const r = locate();
          if (!r) return;
          const end = r.html.indexOf("</details>", r.start);
          self.innerHTML =
            r.html.slice(0, r.start) + v + (end < 0 ? "" : r.html.slice(end));
        },
      };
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

export function setup(
  opts: {
    user?: string;
    world?: string;
    book?: boolean;
  } = {},
) {
  fakeDom();
  const confirm = vi.fn(async () => true);
  vi.stubGlobal("foundry", {
    applications: {
      api: { ApplicationV2: FakeApplicationV2, DialogV2: { confirm } },
    },
  });
  const notices = { info: vi.fn(), error: vi.fn() };
  vi.stubGlobal("ui", { notifications: notices });
  // creatorItemManager instruments managers through the Foundry hook bus;
  // tests never render a manager, so an inert bus is enough.
  vi.stubGlobal("Hooks", { on: () => 0, off: () => {} });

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
    packDoc("feat", ids.patron, "Celeborn and Galadriel", "p:59"),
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
  const packs: Map<string, unknown> = new Map([[collection, pack]]);
  if (opts.book) {
    // A book the GM imported: its rows live in their own collection and carry
    // the book's bundleId. The Creator must treat them like any other row.
    const bookDocs = [
      packDoc("class", "ward000000000000", "Wardens", "ward:calling", {}),
    ].map((d) => ({
      ...d,
      uuid: `Compendium.${bookCollection}.Item.${d.id}`,
      pack: bookCollection,
    }));
    packs.set(bookCollection, {
      collection: bookCollection,
      metadata: { packageType: "world", label: "Fallen Kingdom" },
      documentName: "Item",
      visible: true,
      testUserPermission: () => true,
      getIndex: vi.fn(async () => bookDocs),
      getDocument: vi.fn(async (id: string) =>
        bookDocs.find((d) => d.id === id),
      ),
    });
  }
  const gameStub = {
    system: { id: "dnd5e" },
    user: { id: opts.user ?? "u1" },
    world: { id: world },
    packs,
    settings: { get: (..._args: unknown[]): unknown => false },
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
  const pick = async (step: string, id: string, uuid = uuidOf(id)) =>
    actions().select.call(
      app,
      {},
      {
        dataset: { step, uuid },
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
  // rc.67: the Apply button and commit action are gone — the core apply runs
  // inline on Continue at the Features step. Tests drive the same path.
  const commit = async () => {
    const s = workspaceState(actor);
    if (!s || s.committed) return;
    if (s.step !== "features") await step("features");
    await next();
  };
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
  workspaceState(t.actor)!.scores = {
    method: "standard",
    values: [15, 14, 13, 12, 10, 8],
  };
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
  it("renders the approved order with source labels, search, and nested details", async () => {
    const t = setup();
    await t.open();
    // The step rail and both side panels are gone. The main header names
    // only the current step, and movement is Continue/Back only — so the
    // order is asserted by walking it.
    expect(t.html()).toContain("Step 1 of 10");
    expect(t.html()).not.toContain("<nav>");
    expect(t.html()).not.toContain("<aside");
    expect(workspaceState(t.actor)!.step).toBe("culture");
    await t.step("abilities");
    expect(t.html()).toContain("Step 4 of 10");
    expect(t.html()).toContain("Point buy");
    expect(t.html()).toContain("Manual");
    await t.next();
    expect(workspaceState(t.actor)!.step).toBe("abilities");
    // The old right-hand summary is gone; the main step content remains.
    expect(t.html()).not.toContain("12 / 12");
    await t.step("culture");
    expect(t.html()).toContain('<input type="search"');
    expect(t.html()).toContain("<details");
    // An unrecorded opaque bundle id must NOT surface as a source label.
    expect(t.html()).not.toContain("abababababababab");
    expect(t.html()).toContain("Bardings");
  });

  it("uses indexed book provenance when a player cannot read the title registry", async () => {
    const t = setup();
    t.game.settings.get = () => {
      throw Error("unavailable");
    };
    Object.assign(t.docs[1].flags.tomeshare, {
      provenance: { book: { title: "Core Rules" } },
    });
    t.docs.push(
      packDoc("race", "other00000000000", "Other", "other:culture", {
        bundleId: "cdcdcdcdcdcdcdcd",
        provenance: { book: { title: "Elven Rings" } },
      }),
    );
    await t.open();
    expect(t.pack.getIndex).toHaveBeenCalledWith(
      expect.objectContaining({
        fields: expect.arrayContaining([
          "flags.tomeshare.provenance.book.title",
        ]),
      }),
    );
    expect(t.html()).toContain(">Core Rules</option>");
    expect(t.html()).toContain(">Elven Rings</option>");
    expect(t.html()).not.toMatch(/>Book \d/);
  });
  it.each([
    ["culture", ids.race],
    ["calling", ids.cls],
    ["background", ids.bg],
  ])(
    "toggles compact %s picks independently of book disclosures",
    async (step, id) => {
      const t = setup();
      const s = await pickCore(t);
      await t.step(step);
      expect(t.html()).toContain("fa-book-open");
      expect(t.html()).not.toContain(">Full entry<");
      expect(t.html()).toContain('aria-pressed="true"');
      const key = `${step}:${uuidOf(id)}`;
      await t
        .app()
        .constructor.DEFAULT_OPTIONS.actions.reviewDoc.call(
          t.app(),
          {},
          { parentElement: { dataset: { doc: key }, open: false } },
        );
      await t.pick(step, id);
      expect(t.html()).not.toContain(`data-doc="${key}" open`);
      expect(s.selected[step]).toBeUndefined();
      if (step === "culture") expect(s.selected.background).toBeUndefined();
      expect(t.html()).toContain('aria-pressed="false"');
      expect(t.html()).toContain('class="pick-outline"');
      expect(t.html()).not.toContain("▪");
      expect(t.html()).not.toContain(">×</button>");
    },
  );
  it("checks Features when there are no selectable options", async () => {
    const t = setup();
    t.docs.splice(
      t.docs.findIndex((d) => d.id === ids.feat),
      1,
    );
    await pickCore(t);
    await t.commit();
    expect(workspaceState(t.actor)!.committed).toBe(true);
    await t.step("features");
    // The rail's checkmark is gone; the step itself states it has nothing left.
    expect(t.html()).toContain(
      "No additional level-one feature choices remain",
    );
  });
  it("blocks Continue until required picks exist", async () => {
    const t = setup();
    await t.open();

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
    expect(t.html()).not.toContain('data-score="assign"');
    await t.step("culture");
    expect(t.html()).toMatch(/already/i);
  });

  it("continues after draft autosave updates Foundry metadata", async () => {
    const t = setup();
    await pickCore(t);
    const original = t.actor.toObject;
    t.actor.toObject = () => ({
      ...original(),
      _stats: { modifiedTime: 123, lastModifiedBy: "player" },
    });
    await t.commit();
    expect(workspaceState(t.actor)!.error).toBe("");
    expect(workspaceState(t.actor)!.committed).toBe(true);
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
    expect(s.error).not.toMatch(/reopen/i);
    // The retry names the changed sections in a confirm; accepting it (the
    // stubbed dialog always accepts) re-snapshots and applies.
    t.confirm.mockClear();
    await t.commit();
    expect(t.confirm).toHaveBeenCalled();
    expect(s.committed).toBe(true);
    const created = t.actor.events.filter((e: string) =>
      e.startsWith("create:"),
    );
    expect(created.filter((x: string) => x === "create:race")).toHaveLength(1);
    expect(
      created.filter((x: string) => x === "create:background"),
    ).toHaveLength(1);
  });

  it("asks for flexible feature bonuses inline before leaving Features", async () => {
    const t = setup();
    Object.assign(t.docs.find((d) => d.id === ids.feat)!.system.advancement, {
      boost: {
        _id: "boost",
        type: "AbilityScoreImprovement",
        level: 0,
        configuration: { points: 1, locked: ["con", "int", "wis", "cha"] },
      },
    });
    const s = await pickCore(t);
    await t.commit();
    await t.step("features");
    await t
      .app()
      .constructor.DEFAULT_OPTIONS.actions.addFeat.call(
        t.app(),
        {},
        { dataset: { uuid: uuidOf(ids.feat) } },
      );
    expect(t.html()).toContain('data-choice-id="boost"');
    const options = t
      .html()
      .split('data-choice-id="boost"')[1]
      .split("</select>")[0];
    expect(options).toContain('value="str"');
    expect(options).toContain('value="dex"');
    expect(options).not.toContain('value="wis"');
    await t.next();
    expect(s.step).toBe("features");
    expect(s.error).toMatch(/Ability Score Increase/i);
    expect(t.actor.items.some((i) => i.name === "Leadership")).toBe(false);
  });

  it("finishes features, gear, and identity, then clears the saved draft", async () => {
    const t = setup();
    for (const [type, value] of Object.entries({
      race: "<p><strong>Standard of Living.</strong> Common. More details.</p>",
      class:
        "<h3>Shadow Path</h3><p><strong>Lost Hope.</strong> One sentence. And another.</p><h3>Other</h3>",
      background:
        "<p><strong>Distinctive Features.</strong> Kind, Soft-spoken Other text.</p>",
    }))
      Object.assign(t.docs.find((doc) => doc.type === type)!.system, {
        description: { value },
      });
    const s = await pickCore(t);
    await t.commit();
    expect((s.feats as { entry: string }[]).map((f) => f.entry)).toEqual([
      "lead",
    ]);
    await t.step("features");
    expect(t.html()).toContain("Leadership");
    expect(t.html()).toMatch(/<small>Calling( · |<)/);
    expect(t.html()).toContain('data-doc="features:');
    expect(t.html()).toContain("fa-book-open");
    expect(t.html()).not.toContain("Add to sheet");
    const complete = () => t.actor.items.some((i) => i.name === "Leadership");
    expect(complete()).toBe(false);
    const actions = t.app().constructor.DEFAULT_OPTIONS.actions;
    await actions.addFeat.call(
      t.app(),
      {},
      { dataset: { uuid: uuidOf(ids.feat) } },
    );
    expect(t.html()).toContain('aria-pressed="true"');
    expect(complete()).toBe(false);
    const toggle = () =>
      actions.addFeat.call(
        t.app(),
        {},
        { dataset: { uuid: uuidOf(ids.feat) } },
      );
    await toggle();
    expect(t.html()).toContain('aria-pressed="false"');
    await toggle();
    // rc.67: Continue at Features applies the picked feat and walks on.
    await t.next();
    expect(complete()).toBe(true);
    expect(s.step).toBe("equipment");
    for (let i = 0; i < 50 && !s.gearHtml; i++)
      await new Promise((r) => setTimeout(r, 0));
    expect(s.gearHtml).toContain('data-gear="group0"');
    s.gearSel = { group0: "0" };
    await t.step("equipment"); // recomputes completeness from the pick
    expect(s.gearComplete).toBe(true);
    s.identity = {
      name: "Fresh Name",
      physical: "Grey eyes",
      biography: "Scout",
    };
    await t.step("review");
    await actions.finish.call(t.app(), {}, { disabled: false });
    expect(t.actor.items.some((i) => i.name === "Sword")).toBe(true);
    expect(t.actor.system.currency.sp).toBe(17);
    expect(t.actor.name).toBe("Fresh Name");
    expect(t.actor.flags).toMatchObject({
      "tomeshare-import": {
        shadowpath: "LOST HOPE: One sentence. And another.",
        livingStandard: "Common",
        disfeat: "Kind, Soft-spoken",
      },
    });
    expect(t.actor.system).toMatchObject({
      details: { appearance: "Grey eyes", biography: { value: "Scout" } },
    });
    expect(t.draft().creatorDraft).toBeNull();
    expect(t.app().closed).toBe(true);
    expect(workspaceState(t.actor)).toBeUndefined();
  });

  it("requires equipment choices before advancing and keeps the selected option", async () => {
    const t = setup();
    const s = await pickCore(t);
    await t.commit();
    await t.step("equipment");
    await t.next();
    expect(s.step).toBe("equipment");
    expect(s.error).toMatch(/equipment/i);
    s.gearSel = { group0: "1" };
    await t.step("equipment");
    expect(t.html()).toMatch(/<option value="1"\s+selected[^>]*>[^<]*torch/i);
    await t.next();
    expect(s.step).toBe("identity");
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
      flags: {
        tomeshare: { entryId: "folk:culture", bundleId: "abababababababab" },
      },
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

  it("resumes unfinished equipment instead of skipping to Review", async () => {
    const t = setup();
    await pickCore(t);
    await t.commit();
    await t.step("equipment");
    await t.app().close();
    vi.resetModules();
    const fresh =
      await import("../apps/foundry-module/src/creator-workspace.js");
    const app = await fresh.openCreatorWorkspace(t.actor);
    expect(app.state.step).toBe("equipment");
    expect(app.element.innerHTML).toContain('data-gear="group0"');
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

  it("shows a dismissable recovery notice when resuming an interrupted creation", async () => {
    const t = setup();
    await t.open();
    await t.pick("culture", ids.race);
    await t.pick("calling", ids.cls);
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
    const page = app2.element.innerHTML as string;
    expect(page).toContain("data-recovery");
    expect(page).toMatch(/Continuing this creation/i);
    // Already-written grants are named and promised never to re-apply.
    expect(page).toContain("Captains");
    expect(page).toContain("Ability Scores");
    expect(page).toMatch(/will not apply them again/i);
    // Unapplied picks are not claimed.
    expect(page).not.toMatch(/Heroic Culture<\/b>: Bardings/);
    // Dismissing removes the notice but keeps the resumed draft and step.
    const acts = app2.constructor.DEFAULT_OPTIONS.actions;
    await acts.dismissRecovery.call(
      app2,
      {},
      { dataset: { action: "dismissRecovery" } },
    );
    expect(app2.element.innerHTML).not.toContain("data-recovery");
    expect(fresh.workspaceState(t.actor).selected.culture).toBeTruthy();
  });

  it("lists dropped saved choices in the recovery notice, not the footer", async () => {
    const t = setup();
    await t.open();
    await t.pick("culture", ids.race);
    const actions = t.app().constructor.DEFAULT_OPTIONS.actions;
    await actions.saveExit.call(t.app(), {}, { disabled: false });
    // The source disappears before the next session (e.g. the book was
    // uninstalled), so the saved culture row can no longer be resolved.
    t.pack.getIndex.mockImplementation(async () =>
      t.docs.filter((d) => d.type !== "race"),
    );
    vi.resetModules();
    const fresh =
      await import("../apps/foundry-module/src/creator-workspace.js");
    const app2 = await fresh.openCreatorWorkspace(t.actor);
    const page = app2.element.innerHTML as string;
    expect(page).toContain("data-recovery");
    expect(page).toMatch(/no longer available/i);
    const s = fresh.workspaceState(t.actor);
    expect(s.error).toBe("");
    expect(s.step).toBe("culture"); // lands on the first step needing a re-pick
  });

  it("shows no recovery notice on a fresh actor", async () => {
    const t = setup();
    await t.open();
    expect(t.html()).not.toContain("data-recovery");
  });

  it("applies, resumes, and never re-grants a choice from an imported book", async () => {
    // The class row lives in the GM-imported book's own collection, not the
    // core one: selection, apply, persistence, and reconciliation must all
    // treat it exactly like a Core Rules row.
    const t = setup({ book: true });
    const s = await pickCore(t); // core culture + background
    await t.pick(
      "calling",
      "ward000000000000",
      `Compendium.${bookCollection}.Item.ward000000000000`,
    );
    expect(s.selected.calling).toMatchObject({ entry: "ward:calling" });
    await t.commit();
    expect(s.committed).toBe(true);
    const applied = t.actor.items.find((i) => i.type === "class");
    expect(applied?.name).toBe("Wardens");
    expect(applied?.flags as object).toMatchObject({
      tomeshare: { entryId: "ward:calling", bundleId: "abababababababab" },
    });
    // A true reload: the draft is cleared after a successful commit (the
    // sheet is the authority), so resume must recover the imported grant from
    // the sheet flags alone and never re-create it.
    vi.resetModules();
    const fresh =
      await import("../apps/foundry-module/src/creator-workspace.js");
    const app2 = await fresh.openCreatorWorkspace(t.actor);
    const s2 = fresh.workspaceState(t.actor);
    expect([...s2.applied]).toContain("calling");
    const acts = app2.constructor.DEFAULT_OPTIONS.actions;
    await acts.step.call(
      app2,
      { target: { dataset: { value: "calling" } } },
      { dataset: { action: "step", value: "calling" } },
    );
    expect(app2.element.innerHTML).toMatch(/already/i);
    const created = t.actor.events.filter((e: string) => e === "create:class");
    expect(created).toHaveLength(1);
  });

  it("loads the full entry of ANY card, not only the selected one", async () => {
    const t = setup();
    await t.open();
    await t.step("culture");
    const acts = t.app().constructor.DEFAULT_OPTIONS.actions;
    const root = t.app().element as HTMLElement;
    // Only the outer summary dispatches; nested toggles remain native.
    const key = `culture:${uuidOf(ids.race2)}`;
    expect(root.innerHTML).toContain(
      `<details data-doc="${key}"><summary data-action="reviewDoc">`,
    );
    expect(
      root.querySelector(`[data-doc="${key}"] .doc-body`)!.innerHTML,
    ).toContain("Loading");
    // The user opens the FULL ENTRY of a card they have NOT chosen.
    await acts.reviewDoc.call(
      t.app(),
      {},
      { parentElement: { dataset: { doc: key }, open: false } },
    );
    const body = (t.app().element as HTMLElement).querySelector(
      `[data-doc="${key}"] .doc-body`,
    )!;
    expect(body.innerHTML).not.toContain("Loading");
    expect(body.innerHTML.length).toBeGreaterThan(0);
    // The sibling card's untouched slot is unaffected.
    const other = `culture:${uuidOf(ids.race)}`;
    expect(
      (t.app().element as HTMLElement).querySelector(
        `[data-doc="${other}"] .doc-body`,
      )!.innerHTML,
    ).toContain("Loading");
    // Closing the details must not re-open or refetch.
    await acts.reviewDoc.call(
      t.app(),
      {},
      { parentElement: { dataset: { doc: key }, open: true } },
    );
    expect(t.app().state.docs[key]).toBeTypeOf("string");
    await t.app().render();
    expect(t.app().element.innerHTML).toContain(`<details data-doc="${key}">`);
  });

  it("P25.4 filters by book and name together without losing cross-book badges", async () => {
    const t = setup();
    Object.assign(t.docs[0].flags.tomeshare, { contentHash: "a".repeat(64) });
    t.docs.push(
      packDoc("race", "other00000000000", "Bardings", "other:culture", {
        bundleId: "cdcdcdcdcdcdcdcd",
        contentHash: "a".repeat(64),
      }),
    );
    t.game.settings.get = (...args: unknown[]): unknown =>
      args[1] === "bundles"
        ? { abababababababab: "Core", cdcdcdcdcdcdcdcd: "Keepers" }
        : false;
    const app = await t.open();
    await t.step("culture");
    const html = t.html();
    expect(html).toContain('aria-label="Filter by book"');
    expect(html).not.toContain("cdcdcdcdcdcdcdcd");
    expect(html.match(/Duplicate/g)).toHaveLength(2);
    const cards = Array.from(
      html.matchAll(
        /data-card="culture" data-name="([^"]+)" data-book="([^"]+)"/g,
      ),
      ([, name, book]) => ({ dataset: { name, book }, hidden: false }),
    );
    expect(cards).toHaveLength(3);
    const change = vi.fn();
    const select = {
      value: html.match(/value="([^"]+)">Keepers<\/option>/)?.[1],
      addEventListener: change,
    };
    const search = { value: "bard", addEventListener: vi.fn() };
    app.element.querySelector = (q: string) =>
      q === "[data-book-filter]" ? select : null;
    app.element.querySelectorAll = (q: string) =>
      q === "input[type=search]"
        ? [search]
        : q === '[data-card="culture"]'
          ? cards
          : [];
    await app._onRender();
    expect(change).toHaveBeenCalledWith("change", expect.any(Function));
    const apply = change.mock.calls[0][1];
    apply();
    expect(cards.filter((c) => !c.hidden).map((c) => c.dataset.book)).toEqual([
      select.value,
    ]);
    select.value = "";
    apply();
    expect(cards.filter((c) => !c.hidden)).toHaveLength(2);
    search.value = "";
    apply();
    expect(cards.every((c) => !c.hidden)).toBe(true);
  });

  it("labels cards with the imported book title, never the raw bundle id", async () => {
    const t = setup();
    t.game.settings.get = (...args: unknown[]): unknown =>
      args[1] === "bundles"
        ? { abababababababab: "Tales of the Fallen Kingdom" }
        : false;
    await t.open();
    await t.step("culture");
    const h = t.html();
    expect(h).toContain("Tales of the Fallen Kingdom");
    expect(h).not.toContain("abababababababab");
  });

  it("renders no source label when the bundle title was never recorded", async () => {
    const t = setup();
    await t.open();
    await t.step("culture");
    expect(t.html()).not.toContain("abababababababab");
  });

  it("keeps an existing calling locked but offers eligible additional callings", async () => {
    const t = setup();
    const s = await pickCore(t);
    await t.commit();
    const row = {
      ...s.selected.calling,
      name: "Elf-Lord",
      uuid: uuidOf("elflord000000000"),
      blocked: "Level 11",
    };
    s.rows.push(row);
    await t.step("calling");
    expect(t.html()).not.toContain('data-action="addCalling"');
    row.blocked = "";
    await t.step("calling");
    expect(t.html()).toContain('data-action="addCalling"');
    expect(t.html()).toContain("already on the sheet");
  });

  it("applies core picks automatically at Features and offers book patrons in their own step", async () => {
    const t = setup();
    const s = await pickCore(t);
    // The Features apply-confirmation box is gone: Continue applies the core.
    await t.commit();
    expect(s.committed).toBe(true);
    s.gearSel = { group0: "0" };
    // A book patron (Keepers p. 59 imports tag the Patron section).
    s.rows.push({
      type: "feat",
      name: "Celeborn and Galadriel",
      book: "ab".repeat(8),
      entry: "p:59",
      collection,
      uuid: uuidOf("patron0000000000"),
      id: "patron0000000000",
      hash: "f".repeat(64),
      patron: true,
      requires: [],
    });
    await t.step("patron");
    expect(t.html()).toContain('data-doc="patron:');
    expect(t.html()).toContain("fa-book-open");
    expect(t.html()).not.toContain("The entry, as printed");
    await new Promise((r) => setTimeout(r, 0));
    expect(t.html()).toContain("Celeborn and Galadriel");
    expect(t.html()).toContain('data-action="select" data-step="patron"');
    // Identity must not duplicate the picker any more.
    await t.step("identity");
    expect(t.html()).not.toContain('data-identity="patron"');
    await t.step("patron");
    await t.pick("patron", "patron0000000000");
    expect(t.html()).toContain('aria-pressed="true"');
    await t.pick("patron", ids.patron);
    expect(s.selected.patron).toBeUndefined();
    await t.pick("patron", ids.patron);
    expect(t.html()).not.toContain(">Skip for now</button>");
    // A selected Patron card carries no advancement-choices placeholder: a
    // patron is a flat feat with nothing left to pick here.
    expect(t.html()).not.toContain("Checking advancement choices");
    expect(t.html()).not.toContain("Advancement choices");
    // The rail is gone (rc.67): selection state lives on the card itself.
    expect(t.html()).toContain('aria-pressed="true"');
    await t.step("review");
    expect(t.html()).toContain("Celeborn and Galadriel");
    const actions = t.app().constructor.DEFAULT_OPTIONS.actions;
    await actions.finish.call(t.app(), {}, { disabled: false });
    expect(
      (t.actor as unknown as { flags: { tomeshare: { patron: string } } }).flags
        .tomeshare.patron,
    ).toBe(uuidOf(ids.patron));
    // Finish grants the patron's printed entry exactly once (user decision).
    const granted = (
      t.actor as unknown as { items: { name: string }[] }
    ).items.filter((i) => i.name === "Celeborn and Galadriel");
    expect(granted.length).toBe(1);
    expect(t.app().closed).toBe(true);
  });
});
it("shows the selected culture’s subculture controls and clears them on replacement", async () => {
  const t = setup();
  t.docs.find((d) => d.id === ids.race)!.name = "Hobbits of the Shire";
  await t.open();
  await t.pick("culture", ids.race);
  expect(t.html()).not.toContain('data-subculture="id"');
  await t.next();
  const s = workspaceState(t.actor)!;
  expect(s.step).toBe("subculture");
  expect(t.html().match(/data-card="subculture"/g)).toHaveLength(3);
  expect(t.html().match(/fa-book-open/g)).toHaveLength(3);
  expect(t.html()).toContain("Select Harfoot");
  await t.next();
  expect(t.html()).toContain("Choose a subculture");
  await t.pick("subculture", "harfoot", "harfoot");
  expect(t.html()).toContain("Herbalism kit");
  expect(t.html()).toContain("Unselect Harfoot");
  await t.next();
  expect(s.step).toBe("subculture");
  s.subculture.tool = "herb";
  await t.next();
  expect(s.step).toBe("calling");
  await t.step("culture");
  await t.pick("culture", ids.race2);
  expect(s.subculture).toEqual({});
});
it("applies the selected branch before class and does not regrant it on retry", async () => {
  const t = setup();
  const race = packDoc(
    "race",
    ids.race,
    "Hobbits of the Shire",
    "folk:culture",
  );
  Object.assign(race.system.advancement, {
    asi: {
      type: "AbilityScoreImprovement",
      configuration: { fixed: { dex: 2 } },
    },
  });
  Object.assign(race.flags.tomeshare, {
    creatorReview: {
      features: ["Pipe-weed Lore"],
      details: [{ name: "Pipe-weed Lore", body: "<p>Synthetic rule.</p>" }],
    },
  });
  t.docs[0] = race;
  // Snapshot at call time: the apply path stamps the data object in place,
  // so assertions must not read a later, mutated reference.
  const seen: { system?: { advancement?: Record<string, unknown> } }[] = [];
  const manager = vi.fn((_a: unknown, data: Record<string, unknown>) => {
    seen.push(structuredClone(data) as (typeof seen)[0]);
    return { steps: [] };
  });
  vi.stubGlobal("dnd5e", {
    applications: {
      advancement: { AdvancementManager: { forNewItem: manager } },
    },
  });
  const s = await pickCore(t);
  s.subculture = { id: "harfoot", tool: "herb" };
  await t.commit();
  expect(s.error).toBe("");
  expect(t.actor.flags["tomeshare-import"]).toMatchObject({
    subculture: { name: "Harfoot" },
  });
  expect(t.actor.events.indexOf("update:system.tools.herb.value")).toBeLessThan(
    t.actor.events.indexOf("create:class"),
  );
  const cultureCall = seen.find(
    (d) =>
      (d.system?.advancement as Record<string, { configuration?: object }>)?.asi
        ?.configuration,
  );
  expect(cultureCall).toBeTruthy();
  expect(
    (
      cultureCall!.system!.advancement as Record<
        string,
        { type: string; configuration: { fixed: Record<string, number> } }
      >
    ).asi,
  ).toMatchObject({
    type: "AbilityScoreImprovement",
    // The culture's printed +2 DEX plus the Harfoot +1 WIS.
    configuration: { fixed: { dex: 2, wis: 1 } },
  });
  await t.commit();
  expect(t.actor.items.filter((i) => i.name === "Pipe-weed Lore")).toHaveLength(
    1,
  );
  expect(t.actor.events).toContain("update:system.tools.pipes.value");
  expect(
    t.actor.items.filter((i) => i.name === "Skilful with Tools"),
  ).toHaveLength(1);
});
it("recovers an interrupted branch grant in place without creating another race", async () => {
  const t = setup();
  const race = packDoc(
    "race",
    ids.race,
    "Hobbits of the Shire",
    "folk:culture",
  );
  Object.assign(race.system.advancement, {
    asi: {
      type: "AbilityScoreImprovement",
      configuration: { fixed: { dex: 2 } },
    },
  });
  t.docs[0] = race;
  vi.stubGlobal("dnd5e", {
    applications: {
      advancement: {
        AdvancementManager: { forNewItem: () => ({ steps: [] }) },
      },
    },
  });
  const s = await pickCore(t);
  s.subculture = { id: "stoor", tool: "water" };
  const update = t.actor.update.getMockImplementation()!;
  let interrupt = true;
  t.actor.update.mockImplementation(async (data) => {
    if (interrupt && data["flags.tomeshare-import.subculture"]) {
      interrupt = false;
      throw Error("interrupted");
    }
    return update(data);
  });
  await t.commit();
  expect(s.error).toBe("interrupted");
  // Retry in the same session, without manually resetting the guard.
  await t.commit();
  expect(t.actor.flags["tomeshare-import"]).toMatchObject({
    subculture: { name: "Stoor" },
  });
  expect(t.actor.items.filter((i) => i.type === "race")).toHaveLength(1);
  expect(
    t.actor.items.filter((i) => i.name === "Riverside Dweller"),
  ).toHaveLength(1);
});
it("skips Subculture for a culture without branches in both directions", async () => {
  const t = setup();
  await t.open();
  await t.pick("culture", ids.race);
  await t.next();
  expect(workspaceState(t.actor)!.step).toBe("calling");
  expect(t.html()).toContain('data-value="culture">Back');
});
it("previews lore from an unselected book without making a choice", async () => {
  const t = setup();
  t.docs[0].toObject = () => ({
    name: "Hobbits of the Shire",
    system: { description: { value: "<p>HARFOOT Story harfoot.</p>" } },
  });
  await t.open();
  await t.pick("culture", ids.race);
  await t.next();
  const app = t.app();
  const key = `subculture:harfoot:${uuidOf(ids.race)}`;
  await app.constructor.DEFAULT_OPTIONS.actions.reviewDoc.call(
    app,
    {},
    { parentElement: { dataset: { doc: key }, open: false } },
  );
  expect(app.state.docs[key]).toContain("Story harfoot.");
  expect(app.state.subculture).toEqual({});
  await t.pick("subculture", "stoor", "stoor");
  expect(t.html()).not.toContain(`<details data-doc="${key}" open>`);
  expect(t.html()).toContain("Unselect Stoor");
});
it("shows only the formatted subculture book rule when lore exists", async () => {
  const t = setup();
  t.docs[0].toObject = () => ({
    name: "Hobbits of the Shire",
    system: {
      description: {
        value:
          "<p>FALLOHIDE Synthetic lore.</p><p>Ability Score Increase. Raise your score. Skill in Language and Song. Select one instrument. HARFOOT Other.</p>",
      },
    },
  });
  await t.open();
  await t.pick("culture", ids.race);
  await t.next();
  const app = t.app();
  const key = `subculture:fallohide:${uuidOf(ids.race)}`;
  await app.constructor.DEFAULT_OPTIONS.actions.reviewDoc.call(
    app,
    {},
    { parentElement: { dataset: { doc: key }, open: false } },
  );
  const html = app.state.docs[key];
  expect(html).not.toContain("+1 CHA");
  expect(html).toContain("<strong>Ability Score Increase.</strong>");
  expect(html).toContain("<p><strong>Skill in Language and Song.</strong>");
  expect(html.match(/Skill in Language and Song/g)).toHaveLength(1);
});
it("requests fighting-style choices while selecting Calling", async () => {
  const t = setup();
  Object.assign(t.docs[2].flags.tomeshare, {
    creatorStyles: {
      level: 1,
      options: [
        { key: "archery", text: "Aim." },
        { key: "defence", text: "Guard." },
      ],
    },
  });
  await t.open();
  await t.pick("culture", ids.race);
  await t.step("calling");
  await t.pick("calling", ids.cls);
  expect(t.html()).toContain("Fighting Style");
  expect(t.html()).toContain("Archery");
  expect(t.html()).toContain("Guard");
  const key = `calling:${uuidOf(ids.cls)}`;
  const panel = t.html().indexOf("Advancement choices");
  expect(panel).toBeGreaterThan(0);
  expect(panel).toBeLessThan(t.html().indexOf(`data-doc="${key}"`));
});
it("asks for class starting skills when the pack class carries no advancement nodes", async () => {
  // Older imported packs encode the class skill choice only in the profile
  // review payload; applyChoice synthesizes the native node at apply time.
  // The Creator must ask for that same answer, or the silent apply fails
  // with "Missing choices for tsCreatorSkills1: expected 2, received 0."
  const t = setup();
  Object.assign(t.docs[2].flags.tomeshare, {
    creatorReview: {
      choices: [
        {
          source: "Skills",
          level: 1,
          min: 2,
          max: 2,
          options: ["Athletics", "Persuasion", "Stealth"],
        },
      ],
    },
  });
  vi.stubGlobal("CONFIG", {
    DND5E: {
      skills: {
        ath: { label: "Athletics" },
        per: { label: "Persuasion" },
        ste: { label: "Stealth" },
      },
    },
  });
  await t.open();
  await t.pick("culture", ids.race);
  await t.pick("calling", ids.cls);
  const s = workspaceState(t.actor)!;
  const group = s.choiceGroups.calling.find(
    (g: { id: string }) => g.id === "tsCreatorSkills1",
  ) as { count: number; options: { value: string }[] } | undefined;
  expect(group).toBeTruthy();
  expect(group.count).toBe(2);
  expect(group.options.map((o: { value: string }) => o.value)).toEqual([
    "skills:ath",
    "skills:per",
    "skills:ste",
  ]);
  // Reaching the Calling step is allowed, but leaving it is blocked until
  // both picks exist.
  await t.next();
  expect(s.step).toBe("calling");
  await t.next();
  expect(s.step).toBe("calling");
  expect(s.error).toMatch(/Skill Proficiencies/);
  const app = t.app();
  const change = vi.fn();
  const skill = {
    dataset: {
      choiceStep: "calling",
      choiceId: "tsCreatorSkills1",
      choiceIndex: "0",
    },
    value: "skills:ath",
    addEventListener: change,
  };
  app.element.querySelectorAll = (q: string) =>
    q === "select[data-choice-step]" ? [skill] : [];
  await app._onRender();
  const second = () =>
    t.html().split('data-choice-index="1">')[1]?.split("</select>")[0];
  await change.mock.calls[0][1]();
  expect(second()).not.toContain("skills:ath");
  expect(second()).toContain("skills:per");
  skill.value = "skills:per";
  await change.mock.calls[0][1]();
  expect(second()).toContain("skills:ath");
  expect(second()).not.toContain("skills:per");
  // Answering both lets the flow continue.
  s.answers = {
    ...s.answers,
    calling: { tsCreatorSkills1: ["skills:ath", "skills:per"] },
  };
  await t.next();
  expect(s.error).toBe("");
  expect(s.step).toBe("abilities");
});

it("does not invent a class skill choice when the class has no skill pool", async () => {
  const t = setup();
  Object.assign(t.docs[2].flags.tomeshare, {
    creatorReview: {
      choices: [
        {
          source: "Skills",
          level: 1,
          min: 1,
          max: 1,
          options: ["Mythril Mining"],
        },
      ],
    },
  });
  await t.open();
  await t.pick("culture", ids.race);
  await t.pick("calling", ids.cls);
  const s = workspaceState(t.actor)!;
  expect(
    (s.choiceGroups.calling ?? []).map((g: { id: string }) => g.id),
  ).not.toContain("tsCreatorSkills1");
});

it("requests level one choices at Background before writing any core data", async () => {
  const t = setup();
  Object.assign(t.docs[3].flags.tomeshare, {
    creatorStyles: {
      level: 1,
      options: [
        { key: "archery", text: "Aim." },
        { key: "defence", text: "Guard." },
      ],
    },
  });
  const s = await pickCore(t);
  expect(t.html()).toContain("Fighting Style");
  expect(t.html()).toContain("Archery");
  await t.next();
  expect(s.step).toBe("background");
  expect(t.actor.items).toHaveLength(0);
  expect(s.scoresApplied).toBe(false);
  expect(t.actor.events).not.toContain("update:system.abilities.str.value");
});

it("red-boxes unfilled subculture proficiency pickers and keeps Continue disabled", async () => {
  const t = setup();
  t.docs.find((d) => d.id === ids.race)!.name = "Hobbits of the Shire";
  await t.open();
  await t.pick("culture", ids.race);
  await t.next();
  expect(workspaceState(t.actor)!.step).toBe("subculture");
  await t.pick("subculture", "harfoot", "harfoot");
  // The selected card renders its required pickers as one gated fieldset.
  expect(t.html()).toContain("data-subculture-fields");
  const app = t.app();
  const toggles: [string, boolean][] = [];
  const fields = {
    classList: {
      toggle: (c: string, on: boolean) => {
        toggles.push([c, on]);
      },
    },
    querySelectorAll: () => [{ value: "" }],
  };
  const nextButton = {
    disabled: false,
    title: "",
    removeAttribute: () => {},
  };
  app.element.querySelectorAll = (q: string) =>
    q === "[data-subculture-fields]" ? [fields] : [];
  app.element.querySelector = (sel: string) =>
    sel === 'footer button[data-action="next"]' ? nextButton : null;
  await app._onRender();
  expect(toggles).toContainEqual(["missing-required", true]);
  expect(nextButton.disabled).toBe(true);
  // Filling every picker clears the box and re-enables Continue.
  fields.querySelectorAll = () => [{ value: "herb" }];
  await app._onRender();
  expect(toggles).toContainEqual(["missing-required", false]);
  expect(nextButton.disabled).toBe(false);
});

it("red-boxes unfilled starting-equipment dropdowns and keeps Continue disabled", async () => {
  const t = setup();
  const s = await pickCore(t);
  await t.commit();
  await t.step("equipment");
  for (let i = 0; i < 50 && !s.gearHtml; i++)
    await new Promise((r) => setTimeout(r, 0));
  expect(s.gearHtml).toContain('data-gear="group0"');
  const app = t.app();
  const toggles: [string, boolean][] = [];
  const label = {
    classList: {
      toggle: (c: string, on: boolean) => {
        toggles.push([c, on]);
      },
    },
  };
  const unfilled = {
    value: "",
    dataset: { gear: "group0" },
    addEventListener: () => {},
    closest: () => label,
  };
  const nextButton = {
    disabled: false,
    title: "",
    removeAttribute: () => {},
  };
  app.element.querySelectorAll = (q: string) =>
    q === "select[data-gear]" ? [unfilled] : [];
  app.element.querySelector = (sel: string) =>
    sel === 'footer button[data-action="next"]' ? nextButton : null;
  await app._onRender();
  expect(toggles).toContainEqual(["missing-required", true]);
  expect(nextButton.disabled).toBe(true);
  unfilled.value = "Compendium.world.b.Item.sword00000000000";
  await app._onRender();
  expect(toggles).toContainEqual(["missing-required", false]);
  expect(nextButton.disabled).toBe(false);
});

it("asks for a culture tool proficiency on the initial Heroic Culture step", async () => {
  const t = setup();
  const race = packDoc(
    "race",
    ids.race,
    "Dwarves of Durin’s Folk",
    "dwarves:culture",
  );
  Object.assign(race.system.advancement, {
    asi: {
      type: "AbilityScoreImprovement",
      configuration: { fixed: { con: 2 }, locked: [] },
    },
    tools: {
      _id: "tsCulture0000002",
      type: "Trait",
      level: 0,
      name: "Tool Proficiencies",
      configuration: {
        mode: "default",
        allowReplacements: false,
        grants: [],
        choices: [
          {
            count: 1,
            pool: ["tool:art:jeweler", "tool:art:mason", "tool:art:smith"],
          },
        ],
      },
    },
  });
  t.docs[0] = race;
  await t.open();
  await t.pick("culture", ids.race);
  const s = workspaceState(t.actor)!;
  expect(s.choiceGroups.culture?.map((g: { id: string }) => g.id)).toContain(
    "tsCulture0000002",
  );
  expect(t.html()).toContain('data-choice-step="culture"');
  expect(t.html()).toContain("Tool Proficiencies");
  // The missing required choice blocks the first Continue instead of being
  // discovered later by the Features commit.
  await t.next();
  expect(s.step).toBe("culture");
  expect(s.error).toMatch(/Tool Proficiencies/);

  const toolGroup = s.choiceGroups.culture.find(
    (group: { id: string }) => group.id === "tsCulture0000002",
  )!;
  s.answers = {
    ...s.answers,
    culture: { [toolGroup.id]: ["tool:art:smith"] },
  };
  await t.next();
  expect(s.step).toBe("subculture");
  await t.pick("subculture", "blue", "blue");
  // Selecting the branch re-plans the culture's native nodes; it must not
  // erase the proficiency already chosen on the first step.
  expect(s.answers.culture[toolGroup.id]).toEqual(["tool:art:smith"]);

  // The branch's own tool picker re-plans culture choices as well.
  const app = t.app();
  let change: (() => Promise<void>) | undefined;
  const input = {
    dataset: { subculture: "tool" },
    value: "lute",
    addEventListener: (_event: string, fn: () => Promise<void>) => {
      change = fn;
    },
  };
  app.element.querySelectorAll = (selector: string) =>
    selector === "[data-subculture]" ? [input] : [];
  await app._onRender();
  expect(change).toBeTypeOf("function");
  await change?.();
  expect(s.answers.culture[toolGroup.id]).toEqual(["tool:art:smith"]);
});
