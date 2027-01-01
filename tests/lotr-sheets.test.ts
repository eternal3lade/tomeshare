import { afterEach, describe, expect, it, vi } from "vitest";
import { registerLotrSheets } from "../apps/foundry-module/src/lotr-sheets.js";

afterEach(() => vi.unstubAllGlobals());

/* ---------- minimal DOM fake (no jsdom in this repo) ---------- */

class FakeEl {
  children: FakeEl[] = [];
  parent?: FakeEl;
  attrs = new Map<string, string>();
  listeners: Record<string, ((e: unknown) => void)[]> = {};
  text = "";
  value = "";
  checked = false;
  removed = false;
  style: Record<string, string> = {};
  constructor(readonly tag: string) {}
  append(...kids: FakeEl[]) {
    for (const k of kids) {
      k.parent = this;
      this.children.push(k);
    }
  }
  after(...nodes: FakeEl[]) {
    const siblings = this.parent!.children;
    for (const node of nodes) node.parent = this.parent;
    siblings.splice(siblings.indexOf(this) + 1, 0, ...nodes);
  }
  get textContent() {
    return this.text;
  }
  set textContent(v: string) {
    this.text = v;
  }
  setAttribute(k: string, v: string) {
    this.attrs.set(k, String(v));
    if (k === "value") this.value = String(v);
    if (k === "checked") this.checked = true;
  }
  getAttribute(k: string) {
    return this.attrs.get(k) ?? null;
  }
  addEventListener(ev: string, fn: (e: unknown) => void) {
    (this.listeners[ev] ??= []).push(fn);
  }
  fire(ev: string, event: unknown) {
    // Mimics DOM event bubbling: the dispatched target is fixed in `event`,
    // but ancestor listeners see it too.
    for (const fn of this.listeners[ev] ?? []) fn(event);
    this.parent?.fire(ev, event);
  }
  remove() {
    const i = this.parent?.children.indexOf(this) ?? -1;
    if (this.parent && i >= 0) this.parent.children.splice(i, 1);
    this.removed = true;
  }
  descendants(): FakeEl[] {
    return this.children.flatMap((c) => [c, ...c.descendants()]);
  }
  private matchSimple(sel: string): (e: FakeEl) => boolean {
    const m = sel.match(/^([a-zA-Z]+)?((?:\.[\w-]+|\[[^\]]+\])*)$/);
    if (!m) throw new Error(`fake DOM cannot parse selector: ${sel}`);
    const [, tag, rest = ""] = m;
    const parts = rest.match(/(\.[\w-]+|\[[^\]]+\])/g) ?? [];
    return (e) => {
      if (tag && e.tag.toLowerCase() !== tag.toLowerCase()) return false;
      for (const p of parts) {
        if (p.startsWith(".")) {
          const cls = (e.attrs.get("class") ?? "").split(/\s+/);
          if (!cls.includes(p.slice(1))) return false;
        } else {
          const a = p.match(/^\[([\w-]+)(?:="([^"]*)")?\]$/);
          if (!a) throw new Error(`fake DOM cannot parse attr: ${p}`);
          const have = e.attrs.get(a[1]);
          if (have === undefined) return false;
          if (a[2] !== undefined && have !== a[2]) return false;
        }
      }
      return true;
    };
  }
  querySelectorAll(sel: string): FakeEl[] {
    for (const group of sel.split(",").map((s) => s.trim())) {
      const steps = group.split(/\s+/);
      const leaf = this.matchSimple(steps[steps.length - 1]);
      const found = this.descendants().filter(leaf);
      const ok = found.filter((e) => {
        let node: FakeEl | undefined = e.parent;
        for (let i = steps.length - 2; i >= 0; i--) {
          const up = this.matchSimple(steps[i]);
          while (node && !up(node)) node = node.parent;
          if (!node) return false;
          node = node.parent;
        }
        return true;
      });
      if (ok.length) return ok;
    }
    return [];
  }
  querySelector(sel: string) {
    return this.querySelectorAll(sel)[0] ?? null;
  }
}

/* ---------- environment harness ---------- */

const hooks: Record<string, (...args: unknown[]) => void> = {};
const settings = {
  register: vi.fn(),
  get: vi.fn<(m: string, k: string) => boolean>(() => true),
};

function setup(lang = "en") {
  for (const k of Object.keys(hooks)) delete hooks[k];
  settings.register.mockClear();
  // nativeLotr=true (parent gating), lotrHideSpells=false (default)
  settings.get
    .mockReset()
    .mockImplementation((_m: string, key: string) =>
      key === "lotrHideSpells" ? false : true,
    );
  const CONFIG = { DND5E: { abilities: {} as Record<string, unknown> } };
  vi.stubGlobal("game", { settings, i18n: { lang } });
  vi.stubGlobal("Hooks", {
    on: (key: string, fn: (...args: never[]) => void) => {
      hooks[key] = fn as (...args: unknown[]) => void;
    },
  });

  vi.stubGlobal("document", {
    createElement: (tag: string) => new FakeEl(tag),
  });
  vi.stubGlobal("CONFIG", CONFIG);
  registerLotrSheets();
  return { CONFIG };
}

function makeActor(
  flags: Record<string, Record<string, unknown>> = {},
  system: Record<string, unknown> = {},
  source?: Record<string, unknown>,
) {
  const update = vi.fn((_data: Record<string, unknown>): Promise<unknown> =>
    Promise.resolve(null),
  );
  return {
    flags,
    system,
    update,
    isOwner: true,
    _source: source,
    type: "character",
  };
}

function makeSheet(
  actor: ReturnType<typeof makeActor>,
  opts: { anchors?: string[] } = {},
) {
  const element = new FakeEl("FORM");
  element.setAttribute("class", "dnd5e sheet actor character");
  for (const a of opts.anchors ?? []) {
    const [tag, ...classes] = a.split(".");
    const el = new FakeEl(tag);
    if (classes.length) el.setAttribute("class", classes.join(" "));
    element.append(el);
  }
  const spellTab = new FakeEl("SECTION");
  spellTab.setAttribute("data-tab", "spells");
  element.append(spellTab);
  const sheet = { actor, element, form: element, isEditable: true };
  return { sheet, element, spellTab };
}

function inputsBy(element: FakeEl) {
  return Object.fromEntries(
    element
      .querySelectorAll("[data-ts-lotr]")
      .map((i) => [i.getAttribute("data-ts-lotr") as string, i]),
  ) as Record<string, FakeEl>;
}

/* ---------- registration ---------- */

describe("registerLotrSheets", () => {
  it("registers an opt-in user spell preference and both sheet hooks at parent init", () => {
    setup("fr");
    expect(settings.register).toHaveBeenCalledWith(
      "tomeshare-import",
      "lotrHideSpells",
      expect.objectContaining({
        scope: "user",
        config: true,
        type: Boolean,
        default: false,
        name: expect.stringContaining("sorts"),
      }),
    );
    expect(Object.keys(hooks).sort()).toEqual([
      "renderActorSheetV2",
      "renderCharacterActorSheet",
      "renderGroupActorSheet",
    ]);
  });

  it("never adds sha/perm to native CONFIG", () => {
    const { CONFIG } = setup();
    const { sheet } = makeSheet(makeActor());
    hooks.renderCharacterActorSheet(sheet);
    hooks.renderGroupActorSheet(sheet);
    expect(Object.keys(CONFIG.DND5E.abilities)).toEqual([]);
  });
});

it("adds SHA/SCA cards to an ApplicationV2 ability row without duplicating them", () => {
  setup();
  const actor = makeActor({
    "tomeshare-import": { shadow: 4, scars: 2 },
  });
  const { sheet, element } = makeSheet(actor);
  const scores = new FakeEl("SECTION");
  scores.setAttribute("class", "ability-scores");
  const rows = new FakeEl("DIV");
  rows.setAttribute("class", "rows");
  const bottom = new FakeEl("DIV");
  bottom.setAttribute("class", "bottom");
  const abilities = ["str", "dex", "con", "int", "wis", "cha"];
  for (const ability of abilities) {
    const card = new FakeEl("div");
    card.setAttribute("class", "ability-score");
    card.setAttribute("data-ability", ability);
    bottom.append(card);
  }
  const trailing = new FakeEl("span");
  bottom.append(trailing);
  rows.append(bottom);
  scores.append(rows);
  element.append(scores);

  hooks.renderActorSheetV2(sheet);
  Object.assign(element, { actor });
  hooks.renderActorSheetV2(element);
  const cards = element.querySelectorAll("[data-ts-lotr-ability]");
  expect(cards.map((card) => card.getAttribute("data-ability"))).toEqual([
    "sha",
    "perm",
  ]);
  expect(cards.map((card) => card.querySelector(".label")?.text)).toEqual([
    "SHA",
    "SCA",
  ]);
  expect(bottom.children.map((c) => c.getAttribute("data-ability"))).toEqual([
    ...abilities,
    "sha",
    "perm",
    null,
  ]);
  expect(
    element.querySelector('[data-ts-lotr-section] [data-ts-lotr="shadow"]'),
  ).toBeNull();
  expect(actor.update).not.toHaveBeenCalled();
  expect(cards.map((card) => card.querySelector("input")?.value)).toEqual([
    "4",
    "2",
  ]);
});

it("edits SHA/SCA alongside native scores, including an explicit zero over legacy values", () => {
  setup();
  const actor = makeActor({ "tomeshare-import": {} });
  const { sheet, element } = makeSheet(actor, {
    anchors: ["section.ability-scores"],
  });
  const cha = new FakeEl("div");
  cha.setAttribute("data-ability", "cha");
  const score = new FakeEl("div");
  score.setAttribute("class", "score");
  score.append(new FakeEl("input"));
  cha.append(score);
  element.querySelector(".ability-scores")!.append(cha);
  const draw = () => {
    hooks.renderActorSheetV2(sheet);
    return element.querySelectorAll(
      "[data-ts-lotr-ability] .ts-flat-value input",
    );
  };
  expect(draw().map((i) => i.value)).toEqual(["0", "0"]);
  expect(actor.update).not.toHaveBeenCalled();
  actor.system.abilities = { sha: { value: 8 }, perm: { value: 2 } };
  const [shadow] = draw();
  shadow.value = "oops";
  shadow.fire("change", { target: shadow });
  expect(shadow.value).toBe("8");
  expect(actor.update).not.toHaveBeenCalled();
  for (const n of [5, 0]) {
    draw().forEach((input, index) => {
      expect(input.getAttribute("name")).toBeNull();
      const key = ["shadow", "scars"][index];
      input.value = String(n);
      input.fire("change", { target: input });
      expect(actor.update).toHaveBeenLastCalledWith({
        [`flags.tomeshare-import.${key}`]: n,
      });
      actor.flags["tomeshare-import"][key] = n;
    });
    expect(draw().map((i) => i.value)).toEqual([String(n), String(n)]);
  }
  expect(actor.update).toHaveBeenCalledTimes(4);
  sheet.isEditable = false;
  expect(draw()).toHaveLength(0);
  sheet.isEditable = true;
  actor.isOwner = false;
  expect(draw()).toHaveLength(0);
});

it("inserts one read-only subculture between native identity pills, refreshing on redraw", () => {
  setup();
  const actor = makeActor({
    "tomeshare-import": { subculture: { name: "River Folk" } },
  });
  const { sheet, element } = makeSheet(actor, { anchors: ["div.pills-lg"] });
  const pills = element.querySelector(".pills-lg")!;
  const race = new FakeEl("div"),
    background = new FakeEl("div");
  race.setAttribute("class", "pill-lg race");
  background.setAttribute("class", "pill-lg background");
  pills.append(race, background);
  hooks.renderCharacterActorSheet(sheet);
  hooks.renderActorSheetV2(sheet);
  expect(pills.children).toHaveLength(3);
  const icon = pills.children[1].querySelector("img.gold-icon");
  expect(icon?.getAttribute("src")).toBe(
    "modules/tomeshare-import/assets/icons/subculture.svg",
  );
  expect(icon?.getAttribute("alt")).toBe("");
  expect(pills.children[1].querySelector(".subtitle")?.text).toBe("Subculture");
  expect(pills.children[1].querySelector(".title")?.text).toBe("River Folk");
  actor.flags["tomeshare-import"].subculture = "<Hill>";
  hooks.renderActorSheetV2(sheet);
  expect(pills.children[1].querySelector(".title")?.text).toBe("<Hill>");
  delete actor.flags["tomeshare-import"].subculture;
  hooks.renderActorSheetV2(sheet);
  expect(pills.children).toEqual([race, background]);
  expect(actor.update).not.toHaveBeenCalled();
});

/* ---------- character sheet ---------- */

describe("character sheet", () => {
  it("renders owner controls with data-ts-lotr inputs, native flags preferred", () => {
    setup();
    const actor = makeActor(
      {
        "tomeshare-import": {
          shadow: 4,
          miserable: true,
          anguished: false,
          livingStandard: "Comfortable",
        },
        lotr5e: { attributes: { miserable: false, anguished: true } },
      },
      { abilities: { sha: { value: 9 }, perm: { value: 6 } } },
    );
    const { sheet, element } = makeSheet(actor, {
      anchors: ["ul.characteristics"],
    });
    hooks.renderCharacterActorSheet(sheet);

    const byKey = inputsBy(element);
    expect(Object.keys(byKey).sort()).toEqual([
      "anguished",
      "disfeat",
      "livingStandard",
      "miserable",
      "scars",
      "shadow",
      "shadowpath",
    ]);
    expect(byKey.shadow.getAttribute("value")).toBe("4"); // native beats legacy ability
    expect(byKey.scars.getAttribute("value")).toBe("6"); // legacy system.abilities bridge
    expect(byKey.miserable.checked).toBe(true);
    expect(byKey.anguished.checked).toBe(false); // native false beats legacy true
    expect(byKey.livingStandard.getAttribute("value")).toBe("Comfortable");
    expect(byKey.shadow.getAttribute("type")).toBe("number");
    expect(byKey.miserable.getAttribute("type")).toBe("checkbox");
    expect(byKey.disfeat.getAttribute("type")).toBe("text");
    expect(actor.update).not.toHaveBeenCalled(); // no writes on render
  });

  it("falls back to legacy lotr5e flags and ability values with safe defaults", () => {
    setup();
    const actor = makeActor(
      {
        lotr5e: {
          attributes: { miserable: true, anguished: true },
          details: {
            livingStandard: "Poor",
            shadowpath: "Pride",
            disfeat: "Silver hair",
          },
        },
      },
      { abilities: { sha: { value: 3 } } },
    );
    const { sheet, element } = makeSheet(actor);
    hooks.renderCharacterActorSheet(sheet);
    const byKey = inputsBy(element);
    expect(byKey.shadow.getAttribute("value")).toBe("3");
    expect(byKey.scars.getAttribute("value")).toBe("0");
    expect(byKey.miserable.checked).toBe(true);
    expect(byKey.livingStandard.getAttribute("value")).toBe("Poor");
    expect(byKey.shadowpath.value).toBe("Pride");
    expect(byKey.shadowpath.getAttribute("rows")).toBe("5");
    expect(byKey.disfeat.getAttribute("value")).toBe("Silver hair");
  });

  it("bridges legacy ability values surviving only in _source (external module disabled strips system.abilities)", () => {
    setup();
    const actor = makeActor(
      {},
      { abilities: {} },
      {
        system: { abilities: { sha: { value: 4 }, perm: { value: 2 } } },
      },
    );
    const { sheet, element } = makeSheet(actor);
    hooks.renderCharacterActorSheet(sheet);
    const byKey = inputsBy(element);
    expect(byKey.shadow.getAttribute("value")).toBe("4");
    expect(byKey.scars.getAttribute("value")).toBe("2");
  });

  it("persists on user edit only, in our own flag scope", async () => {
    setup();
    const actor = makeActor({ "tomeshare-import": { shadow: 1 } });
    const { sheet, element } = makeSheet(actor);
    hooks.renderCharacterActorSheet(sheet);
    const shadow = inputsBy(element).shadow;
    const mis = inputsBy(element).miserable;
    shadow.value = "7";
    shadow.parent!.fire("change", { target: shadow });
    mis.checked = true;
    mis.parent!.fire("change", { target: mis });
    expect(actor.update).toHaveBeenCalledWith({
      "flags.tomeshare-import.shadow": 7,
    });
    expect(actor.update).toHaveBeenCalledWith({
      "flags.tomeshare-import.miserable": true,
    });
    for (const call of actor.update.mock.calls) {
      expect(JSON.stringify(call[0])).not.toContain("lotr5e");
    }
  });

  it("re-renders update values without duplicating or double-binding", () => {
    setup();
    const actor = makeActor({ "tomeshare-import": { shadow: 1 } });
    const { sheet, element } = makeSheet(actor);
    hooks.renderCharacterActorSheet(sheet);
    actor.flags["tomeshare-import"].shadow = 5;
    hooks.renderCharacterActorSheet(sheet);
    const shadows = element.querySelectorAll('[data-ts-lotr="shadow"]');
    expect(shadows.length).toBe(1);
    expect(shadows[0].getAttribute("value")).toBe("5");
    shadows[0].value = "6";
    shadows[0].parent!.fire("change", { target: shadows[0] });
    expect(actor.update).toHaveBeenCalledTimes(1);
  });

  it("renders read-only controls for non-owners", () => {
    setup();
    const actor = makeActor({
      "tomeshare-import": { livingStandard: "Comfortable" },
    });
    actor.isOwner = false;
    const { sheet, element } = makeSheet(actor);
    hooks.renderCharacterActorSheet(sheet);
    const ls = inputsBy(element).livingStandard;
    expect(ls.getAttribute("disabled")).not.toBeNull();
    expect(ls.getAttribute("value")).toBe("Comfortable");
    ls.parent!.fire("change", { target: ls });
    expect(actor.update).not.toHaveBeenCalled();
  });

  it("hides the spells tab only when the user preference is on", () => {
    setup();
    const { sheet: sheet1, spellTab } = makeSheet(makeActor());
    hooks.renderCharacterActorSheet(sheet1);
    expect(spellTab.removed).toBe(false);

    settings.get.mockImplementation(() => true);
    const { sheet: sheet2, spellTab: tab2 } = makeSheet(makeActor());
    hooks.renderCharacterActorSheet(sheet2);
    expect(tab2.removed).toBe(true);
  });

  it("labels follow the active locale (EN default, FR overrides)", () => {
    setup("en");
    let { sheet, element } = makeSheet(makeActor());
    hooks.renderCharacterActorSheet(sheet);
    let labels = element
      .descendants()
      .map((e) => e.text)
      .filter(Boolean);
    expect(labels).toEqual(
      expect.arrayContaining(["Shadow", "Scars", "Miserable", "Anguished"]),
    );
    expect(labels.some((l) => /Séquelle|Mélancolique/.test(l))).toBe(false);

    setup("fr");
    ({ sheet, element } = makeSheet(makeActor()));
    hooks.renderCharacterActorSheet(sheet);
    labels = element
      .descendants()
      .map((e) => e.text)
      .filter(Boolean);
    expect(labels).toEqual(
      expect.arrayContaining(["Ombre", "Séquelle", "Mélancolique", "Accablé"]),
    );
  });
});

/* ---------- group sheet ---------- */

describe("group sheet", () => {
  it("renders fellowship and patron controls on the group actor, no writes on render", () => {
    setup();
    const actor = makeActor({
      lotr5e: {
        attributes: { fellowship: 3 },
        details: { patron: { value: "Elrond" } },
      },
    });
    const { sheet, element } = makeSheet(actor, {
      anchors: ["header.sheet-header"],
    });
    hooks.renderGroupActorSheet(sheet);
    const byKey = inputsBy(element);
    expect(Object.keys(byKey).sort()).toEqual(["fellowship", "patron"]);
    expect(byKey.fellowship.getAttribute("value")).toBe("3");
    expect(byKey.fellowship.getAttribute("type")).toBe("number");
    expect(byKey.patron.getAttribute("value")).toBe("Elrond");
    expect(actor.update).not.toHaveBeenCalled();

    byKey.fellowship.value = "5";
    byKey.fellowship.parent!.fire("change", { target: byKey.fellowship });
    expect(actor.update).toHaveBeenCalledWith({
      "flags.tomeshare-import.fellowship": 5,
    });
  });
});
it("keeps bridge controls out of unrelated actor form submissions", () => {
  setup();
  const { sheet, element } = makeSheet(makeActor());
  hooks.renderCharacterActorSheet(sheet);
  expect(inputsBy(element).shadow.getAttribute("name")).toBeFalsy();
});
it("keeps independent star states across draws and respects observer access", () => {
  setup();
  const actor = makeActor({
    lotr5e: { attributes: { anguished: true, miserable: true } },
    "tomeshare-import": { miserable: false },
  });
  const { sheet, element } = makeSheet(actor, { anchors: ["div.level-badge"] });
  const draw = () => {
    hooks.renderActorSheetV2(sheet);
    return element.querySelectorAll("[data-ts-condition]");
  };
  draw();
  const stars = draw();
  expect(
    element.querySelector('[data-ts-lotr-section] [data-ts-lotr="anguished"]'),
  ).toBeNull();
  expect(stars.map((b) => b.getAttribute("aria-pressed"))).toEqual([
    "false",
    "true",
  ]);
  expect(actor.update).not.toHaveBeenCalled();
  for (const b of stars) {
    b.fire("click", { target: b });
    expect(actor.update).toHaveBeenLastCalledWith({
      [`flags.tomeshare-import.${b.getAttribute("data-ts-condition")}`]:
        b.getAttribute("data-ts-condition") === "miserable",
    });
  }
  actor.isOwner = false;
  for (const b of draw()) {
    expect(b.getAttribute("disabled")).not.toBeNull();
    b.fire("click", { target: b });
  }
  expect(actor.update).toHaveBeenCalledTimes(2);
});
