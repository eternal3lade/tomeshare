import { afterEach, describe, expect, it, vi } from "vitest";
import {
  auditLotrItemProperties,
  collectConfiguredLocalizationKeys,
  installLotrConfig,
  LOTR_LOCALIZATION,
  LOTR_PIPE_TOOL,
  mapNativeLanguages,
  normalizeLotrAbilities,
  readNativeCurrency,
  resolveLotrPipeItem,
} from "../apps/foundry-module/src/lotr-config.js";

const REMOVED_SKILLS = ["arc", "his", "med", "rel", "sur"];
const NATIVE_SKILLS = {
  ins: ["insight", "wis"],
  lor: ["lore", "int"],
  mdc: ["medicine", "int"],
  rid: ["riddle", "int"],
  hun: ["hunting", "wis"],
  exp: ["exploration", "wis"],
  tra: ["tradition", "wis"],
};
const STOCK_CURRENCY = {
  pp: { label: "Platinum", abbreviation: "PP", conversion: 0.1 },
  gp: { label: "Gold", abbreviation: "GP", conversion: 1 },
  ep: { label: "Electrum", abbreviation: "EP", conversion: 2 },
  sp: { label: "Silver", abbreviation: "SP", conversion: 10 },
  cp: { label: "Copper", abbreviation: "CP", conversion: 100 },
};

function dnd5eConfig() {
  return {
    abilities: {
      str: { label: "STR", abbreviation: "str", fullKey: "strength" },
      dex: { label: "DEX", abbreviation: "dex", fullKey: "dexterity" },
      con: { label: "CON", abbreviation: "con", fullKey: "constitution" },
      int: { label: "INT", abbreviation: "int", fullKey: "intelligence" },
      wis: { label: "WIS", abbreviation: "wis", fullKey: "wisdom" },
      cha: { label: "CHA", abbreviation: "cha", fullKey: "charisma" },
    },
    skills: Object.fromEntries(
      [
        ["acr", "acrobatics", "dex"],
        ["arc", "arcana", "int"],
        ["his", "history", "int"],
        ["ins", "insight", "wis"],
        ["med", "medicine", "wis"],
        ["rel", "religion", "int"],
        ["sur", "survival", "wis"],
      ].map(([key, fullKey, ability]) => [
        key,
        { label: fullKey, fullKey, ability },
      ]),
    ),
    languages: {
      standard: {
        label: "Standard",
        children: { common: "Common", dwarvish: "Dwarvish", elvish: "Elvish" },
      },
      exotic: { label: "Exotic", children: { orc: "Orc", abyssal: "Abyssal" } },
    },
    currencies: structuredClone(STOCK_CURRENCY),
    limitedUsePeriods: {
      day: { label: "Day", abbreviation: "day" },
      sr: { label: "Short Rest", abbreviation: "sr" },
    },
    consumableTypes: {
      ammo: { label: "Ammunition" },
      potion: { label: "Potion" },
      scroll: { label: "Scroll" },
      wand: { label: "Wand" },
      rod: { label: "Rod" },
    },
    itemProperties: {
      amm: { label: "Ammunition" },
      fin: { label: "Finesse" },
      fir: { label: "Firearm" },
      foc: { label: "Focus" },
      lod: { label: "Loading" },
      rel: { label: "Reload" },
      ret: { label: "Returning" },
      hvy: { label: "Heavy" },
    },
    validProperties: {
      weapon: new Set(["amm", "fin", "fir", "foc", "lod", "rel", "ret", "hvy"]),
      equipment: new Set(["foc", "hvy"]),
    },
    armorProperties: {},
    tools: {
      dice: { ability: "int", id: "Compendium.dnd5e.equipment24.Item.diceSet" },
      thievesTools: {
        ability: "dex",
        id: "Compendium.dnd5e.equipment24.Item.thievesTools",
      },
    },
    toolTypes: {
      dice: "DND5E.ToolDice",
      thievesTools: "DND5E.ToolThievesTools",
    },
    toolProficiencies: {
      dice: { label: "Dice" },
      thievesTools: { label: "Thieves' Tools" },
    },
  };
}

function host(options = {}) {
  const config = dnd5eConfig();
  const registered = [];
  const hooks = {};
  const localization = { lang: "en", translations: {} };
  const settings = {
    get: (scope, key) =>
      scope === "core" && key === "language" ? "en" : undefined,
  };
  const i18n = {
    get lang() {
      return localization.lang;
    },
    set lang(v) {
      localization.lang = v;
    },
    localize: (key) =>
      localization.translations[localization.lang]?.[key] ?? key,
  };
  const packs = new Map();
  const game = {
    system: { id: "dnd5e", version: "6.1.2" },
    i18n,
    settings,
    packs,
    modules: {
      get: (id) =>
        id === "lotr5e" ? { active: options.lotrActive ?? false } : undefined,
    },
  };
  const foundry = {
    utils: {
      getProperty: (object, path) =>
        String(path)
          .split(".")
          .reduce(
            (value, key) => (value == null ? undefined : value[key]),
            object,
          ),
      setProperty: (object, path, value) => {
        const parts = String(path).split(".");
        let target = object;
        for (const part of parts.slice(0, -1)) target = target[part] ??= {};
        target[parts.at(-1)] = value;
      },
      mergeObject: (object, patch, { inplace = true } = {}) => {
        const out = inplace ? object : structuredClone(object);
        for (const [key, value] of Object.entries(patch ?? {})) {
          if (value !== undefined) out[key] = value;
        }
        return out;
      },
      deepClone: (value) => structuredClone(value),
    },
  };
  globalThis.game = game;
  globalThis.foundry = foundry;
  globalThis.LOCALES = { en: [], fr: [] };
  globalThis.Hooks = {
    on: (name, fn) => (hooks[name] ??= []).push(fn),
    once: (name, fn) => (hooks[name] ??= []).push(fn),
    call: async (name, ...args) => {
      for (const fn of hooks[name] ?? []) await fn(...args);
      return true;
    },
  };
  globalThis.CONFIG = { DND5E: config };
  globalThis.LOCALES = { en: [], fr: [] };
  if (options.language) localization.lang = options.language;
  if (options.translations) {
    Object.assign(localization.translations, options.translations);
  }
  if (options.pack) packs.set("tomeshare-import.lotr-gear", options.pack);
  return { config, game, localization, hooks, registered };
}

function install(options = {}, apply = true) {
  const fixture = host(options);
  if (apply) installLotrConfig();
  return fixture;
}

afterEach(() => {
  vi.restoreAllMocks();
  for (const key of ["CONFIG", "game", "foundry", "Hooks", "LOCALES"])
    delete globalThis[key];
});

describe("activation policy", () => {
  it("does nothing when dnd5e is absent", () => {
    globalThis.game = {
      system: { id: "other" },
      modules: { get: () => undefined },
    };
    globalThis.CONFIG = {};
    expect(() => installLotrConfig()).not.toThrow();
    expect(globalThis.CONFIG.DND5E).toBeUndefined();
  });

  it("does nothing when the external lotr5e module is active", () => {
    const { config } = install({ lotrActive: true }, false);
    expect(config.skills.med).toBeDefined();
    expect(config.currencies.pp).toBeDefined();
    expect(Object.keys(config.abilities)).toHaveLength(6);
    expect(
      globalThis.game.settings.get("tomeshare-import", "nativeLotr"),
    ).toBeUndefined();
  });

  it("is idempotent so a reload cannot double-install", () => {
    const { config } = install();
    const before = JSON.stringify({
      skills: config.skills,
      currencies: config.currencies,
      tools: config.tools,
      periods: config.limitedUsePeriods,
    });
    installLotrConfig();
    expect(
      JSON.stringify({
        skills: config.skills,
        currencies: config.currencies,
        tools: config.tools,
        periods: config.limitedUsePeriods,
      }),
    ).toEqual(before);
  });

  it("fails open when a config registry is missing", () => {
    globalThis.game = {
      system: { id: "dnd5e", version: "6.1.2" },
      modules: { get: () => undefined },
      i18n: { localize: (k) => k },
      settings: { get: () => undefined },
      packs: new Map(),
    };
    globalThis.foundry = {
      utils: {
        getProperty: () => undefined,
        setProperty: () => {},
        mergeObject: (a) => a,
        deepClone: (v) => structuredClone(v),
      },
    };
    globalThis.Hooks = { on: vi.fn(), once: vi.fn(), call: async () => true };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    globalThis.CONFIG = { DND5E: {} };
    expect(() => installLotrConfig()).not.toThrow();
    expect(warn).toHaveBeenCalled();
  });
});

describe("skills", () => {
  it("installs the native LOTR skill set and reports removed stock keys", () => {
    const { config } = install();
    expect(Object.keys(config.skills)).not.toEqual(
      expect.arrayContaining(REMOVED_SKILLS),
    );
    for (const [key, [fullKey, ability]] of Object.entries(NATIVE_SKILLS)) {
      expect(config.skills[key]).toMatchObject({
        label: {
          ins: "LOTR.SkillIns",
          lor: "LOTR.SkillLor",
          mdc: "LOTR.SkillMed",
          rid: "LOTR.SkillRid",
          hun: "LOTR.SkillHun",
          exp: "LOTR.SkillExp",
          tra: "LOTR.SkillTra",
        }[key],
        fullKey,
        ability,
      });
    }
    // Unrelated skills remain.
    expect(config.skills.acr).toBeDefined();
  });

  it("preserves actor skill values while dropping removed skill keys", () => {
    const { game } = install();
    const legacyActor = {
      system: {
        skills: {
          med: { value: 2, prof: 1 },
          his: { value: 0 },
          ins: { value: 1 },
          acr: { value: 3 },
        },
      },
    };
    const normalized = normalizeLotrAbilities(legacyActor, game.system.id);
    expect(normalized.removedSkills).toEqual(["med", "his"]);
    expect(normalized.preserved).toMatchObject({
      med: { value: 2, prof: 1 },
      his: { value: 0 },
    });
    expect(normalized.skills.ins).toEqual({ value: 1 });
    expect(normalized.skills.acr).toEqual({ value: 3 });
    expect(legacyActor.system.skills.med).toEqual({ value: 2, prof: 1 });
    expect(normalized.skills.med).toBeUndefined();
  });

  it("reports legacy shadow and scars ability entries for sheet bridging", () => {
    const { game } = install();
    expect(Object.keys(game.system.abilities ?? {})).not.toEqual(
      expect.arrayContaining(["sha", "perm"]),
    );
    const result = normalizeLotrAbilities(
      {
        system: {
          abilities: {
            sha: { value: 4 },
            perm: { value: 2 },
            int: { value: 12 },
          },
          skills: {},
        },
      },
      game.system.id,
    );
    expect(result.legacyAbilities).toMatchObject({
      sha: { value: 4 },
      perm: { value: 2 },
    });
    expect(result.abilities.int).toEqual({ value: 12 });
  });
});

describe("languages and currencies", () => {
  it("replaces language choices with LOTR categories while keeping custom text", () => {
    const { config } = install();
    expect(config.languages.standard).toMatchObject({
      selectable: false,
      children: {
        common: "LOTR.LanguagesCommon",
        rohan: "LOTR.LanguagesRohan",
      },
    });
    expect(config.languages.exotic.children).toMatchObject({
      orkish: "LOTR.LanguagesOrkish",
      blackspeech: "LOTR.LanguagesBlackSpeech",
    });
    const actor = {
      system: {
        traits: {
          languages: {
            value: ["common", "orc", "custom-Adunaic"],
            custom: "Adunaic",
            value2: ["dwarvish"],
          },
        },
      },
    };
    const mapped = mapNativeLanguages(actor);
    expect(mapped).toMatchObject({
      standard: ["common", "dwarvish"],
      exotic: ["orkish"],
      custom: "Adunaic",
      unknown: ["custom-Adunaic"],
    });
    expect(actor.system.traits.languages.custom).toBe("Adunaic");
  });

  it("replaces only currency entries and preserves unsupported balances", () => {
    const { config, game } = install();
    expect(Object.keys(config.currencies)).toEqual(["gp", "sp", "cp"]);
    expect(config.currencies).toMatchObject({
      gp: {
        label: "LOTR.CoinsGP",
        abbreviation: "LOTR.CoinsAbbrGP",
        conversion: 1,
      },
      sp: { conversion: 10 },
      cp: { conversion: 100 },
    });
    const currency = { pp: 3, gp: 5, ep: 2, sp: 8, cp: 4 };
    const retained = readNativeCurrency(currency, game.system.id);
    expect(retained.unsupported).toMatchObject({ pp: 3, ep: 2 });
    expect(retained.wallet).toMatchObject({ gp: 5, sp: 8, cp: 4 });
  });
});

describe("periods, properties, and consumables", () => {
  it("adds independent periods without replacing stock periods", () => {
    const { config } = install();
    expect(config.limitedUsePeriods).toMatchObject({
      day: { label: "Day" },
      jrny: { label: "LOTR.Journey", abbreviation: "LOTR.JourneyAbbr" },
      adv: { label: "LOTR.Adventure", abbreviation: "LOTR.AdventureAbbr" },
    });
  });

  it("adjusts weapon and equipment properties without changing item data", () => {
    const { config } = install();
    expect(config.itemProperties).toMatchObject({
      fel: { label: "LOTR.WeaponPropertiesFel" },
      rei: { label: "LOTR.ArmorPropertiesRei" },
    });
    expect([...config.validProperties.weapon].sort()).toEqual(
      ["amm", "fel", "fin", "gri", "hvy", "kee", "lod"].sort(),
    );
    expect([...config.validProperties.equipment].sort()).toEqual([
      "clo",
      "cun",
      "hvy",
      "rei",
    ]);
    expect(config.armorProperties).toMatchObject({
      clo: "LOTR.ArmorPropertiesClo",
      cun: "LOTR.ArmorPropertiesCun",
      rei: "LOTR.ArmorPropertiesRei",
    });
    expect(Object.keys(config.consumableTypes).sort()).toEqual([
      "ammo",
      "potion",
    ]);
    const legacyItem = {
      system: { properties: ["fir", "amm"], consumption: { type: "rod" } },
    };
    const report = auditLotrItemProperties(legacyItem, globalThis.CONFIG.DND5E);
    expect(report).toMatchObject({
      unsupported: ["fir"],
      supported: ["amm"],
      legacyConsumableType: "rod",
    });
    expect(legacyItem.system.properties).toEqual(["fir", "amm"]);
    expect(legacyItem.system.consumption.type).toBe("rod");
  });
});

describe("Pipe tool", () => {
  it("normalizes legacy actor tools locally and keeps the stronger proficiency", async () => {
    const { game } = install();
    const pipe = { value: 2, ability: "wis" };
    const flute = { value: 1 };
    const system = {
      _source: { tools: { pipe, pipes: { value: 1 }, flute } },
      updateSource: vi.fn(),
    };
    const actor = {
      synthetic: true,
      type: "character",
      system,
      reset: vi.fn(),
      update: vi.fn(),
    };
    game.actors = new Map([["legacy", actor]]);
    await globalThis.Hooks.call("ready");
    expect(system.updateSource).toHaveBeenCalledWith(
      { tools: { pipes: pipe, flute } },
      { recursive: false },
    );
    expect(actor.reset).toHaveBeenCalledOnce();
    expect(actor.update).not.toHaveBeenCalled();
  });
  it("does not advertise a nonexistent Pipe document when no pack is installed", () => {
    const { config } = install();
    expect(LOTR_PIPE_TOOL.key).toBe("pipes");
    expect(config.tools.pipes).toBeUndefined();
    expect(config.toolTypes.pipe).toBe("LOTR.ToolPipeProf");
    expect(config.toolProficiencies.pipe).toBeUndefined();
    expect(config.toolProficiencies.pipes).toEqual({
      label: "LOTR.ToolPipeProf",
    });
    const pack = {
      index: [{ _id: "lotrp0001", name: "Pipe", type: "tool" }],
    };
    expect(resolveLotrPipeItem(globalThis.game, pack)).toBe(pack.index[0]);
  });

  it("links Pipe from an installed world pack by its metadata id", () => {
    const packId =
      "world.tomeshare-lord-of-the-rings-roleplaying-core-rulebook";
    const { config } = install({
      pack: {
        metadata: { id: packId },
        visible: true,
        index: [{ _id: "pipe123", name: "Pipe", type: "tool" }],
      },
    });
    expect(config.tools.pipes.id).toBe(`Compendium.${packId}.Item.pipe123`);
  });

  it("removes a duplicate foreign Pipe key after linking the native record", () => {
    const packId =
      "world.tomeshare-lord-of-the-rings-roleplaying-core-rulebook";
    const { config } = host({
      pack: {
        metadata: { id: packId },
        visible: true,
        index: [{ _id: "pipe123", name: "Pipe", type: "tool" }],
      },
    });
    config.tools.pipe = {
      ability: "wis",
      id: `Compendium.${packId}.Item.pipe123`,
    };
    installLotrConfig();
    expect(config.tools.pipes.id).toBe(`Compendium.${packId}.Item.pipe123`);
    expect(config.tools.pipe).toBeUndefined();
    expect(config.toolProficiencies.pipe).toBeUndefined();
    expect(config.toolProficiencies.pipes).toBeUndefined();
  });

  it("uses the pack id for a Pipe item without a world fallback", async () => {
    const worldItem = {
      id: "pipeWorld",
      name: "Pipe",
      type: "tool",
      pack: null,
    };
    const { config, game } = install({
      pack: {
        index: {
          get: () => ({ _id: "lotrp0001", name: "Pipe", type: "tool" }),
        },
      },
    });
    game.items = new Map([["pipeWorld", worldItem]]);
    expect(config.tools.pipes.id).toBe(LOTR_PIPE_TOOL.uuid);
    expect(resolveLotrPipeItem(game)).toMatchObject({ _id: "lotrp0001" });
  });

  it("falls back to a module item when a legacy external UUID is used", async () => {
    const legacy = {
      name: "Pipe",
      type: "tool",
      system: { toolType: "pipes" },
      flags: {
        lotr5e: {
          legacyUuid: "Compendium.lotr5e.lotr5e.Item.vthUKRqJtI0Cx9xe",
        },
      },
    };
    globalThis.game = {
      system: { id: "dnd5e", version: "6.1.2" },
      modules: { get: () => undefined },
      items: new Map(),
      packs: new Map(),
      settings: { get: () => undefined },
      i18n: { localize: (k) => k },
    };
    globalThis.foundry = {
      utils: {
        mergeObject: (a) => a,
        deepClone: (v) => structuredClone(v),
        getProperty: () => undefined,
        setProperty: () => {},
      },
    };
    globalThis.Hooks = { on: vi.fn(), once: vi.fn(), call: async () => true };
    globalThis.CONFIG = { DND5E: dnd5eConfig() };
    installLotrConfig();
    const result = resolveLotrPipeItem(globalThis.game, undefined, legacy);
    expect(result).toMatchObject({
      fallback: "world",
      legacyUuid: legacy.flags.lotr5e.legacyUuid,
    });
  });
});

describe("localization and terminology", () => {
  it("installs all locales before i18nInit and translates later config values", async () => {
    const { config, game } = install({
      language: "fr",
      translations: {
        en: {
          "LOTR.SkillRid": "Riddle",
          "LOTR.ToolPipeProf": "Pipe",
          "DND5E.Feats": "Virtues",
        },
        fr: {
          "LOTR.SkillRid": "Énigme",
          "LOTR.ToolPipeProf": "Pipe",
          "DND5E.Feats": "Vertus",
        },
      },
    });
    expect(config.skills.rid.label).toBe("LOTR.SkillRid");
    await globalThis.Hooks.call("i18nInit");
    expect(config.skills.rid.label).toBe("Énigme");
    expect(config.toolProficiencies.pipes.label).toBe("Pipe");
    expect(config.localization.dictionary["LOTR.SkillRid"]).toBe("Énigme");
    expect(config.terminology["DND5E.Feats"]).toBe("Virtues");
    expect(game.i18n.localize("LOTR.LanguagesWoodland")).toBeTypeOf("string");
    expect(Object.keys(game.i18n.translations.fr ?? {}).length).toBeGreaterThan(
      70,
    );
  });

  it("keeps underlying document types while providing display terminology", () => {
    const { config } = install();
    expect(config.terminology).toMatchObject({
      "TYPES.Actor.group": "Company",
      "TYPES.Item.class": "Calling",
      "TYPES.Item.subclass": "Subcalling",
      "TYPES.Item.race": "Culture",
      "DND5E.Feats": "Virtues",
      "ITEM.TypeCraft": "Craft",
      "DND5E.Species.Label": "Culture",
    });
    expect(config.actorTypes?.group).toBeUndefined();
    expect(
      Object.keys(config.terminology).some((k) =>
        k.startsWith("DND5E.ADVANCEMENT"),
      ),
    ).toBe(true);
    expect(
      Object.keys(config.terminology).every(
        (k) =>
          k.startsWith("DND5E.") ||
          k.startsWith("TYPES.") ||
          k.startsWith("ITEM.") ||
          k.startsWith("ACTOR."),
      ),
    ).toBe(true);
  });
});

describe("localization completeness", () => {
  it("every referenced key resolves from shipped locales", () => {
    install();
    const { game } = globalThis;
    const en = game.i18n.translations.en;
    const fr = game.i18n.translations.fr;
    const refs = new Set([
      ...collectConfiguredLocalizationKeys(globalThis.CONFIG.DND5E),
      ...Object.keys(LOTR_LOCALIZATION.en),
    ]);
    expect(refs.size).toBeGreaterThan(70);
    for (const key of refs) {
      expect(en[key], `en missing ${key}`).toBeTypeOf("string");
      expect(en[key]).not.toBe(key);
      expect(fr[key], `fr missing ${key}`).toBeTypeOf("string");
    }
  });

  it("does not depend on installed external lotr5e files or its pack", async () => {
    const source = await import("node:fs/promises").then((fs) =>
      fs.readFile("apps/foundry-module/src/lotr-config.js", "utf8"),
    );
    expect(source).not.toMatch(
      /modules\/lotr5e|Compendium\.lotr5e|vthUKRqJtI0Cx9xe/,
    );
    const { config } = install();
    expect(
      Object.values(config.tools).every(
        (tool) => !String(tool.id).includes("lotr5e"),
      ),
    ).toBe(true);
    expect(config.terminology["LOTR.Patron"]).toBeUndefined();
  });
});
it("publishes active locale at the nested paths Foundry reads", () => {
  const { game } = install({ language: "fr" });
  expect(game.i18n.translations.LOTR?.SkillRid).toBe("Énigme");
});
it("never feeds dnd5e a world Pipe after items load at ready", async () => {
  const { game, config } = install();
  game.items = new Map([
    ["pipe", { name: "Pipe", type: "tool", uuid: "Item.pipe" }],
  ]);
  await globalThis.Hooks.call("ready");
  expect(config.tools.pipes).toBeUndefined();
});
it("uses a visible imported Core Pipe for the trait picker", async () => {
  const { config, game } = install();
  game.packs.set("world.tomeshare-lotr-core", {
    visible: true,
    index: [{ name: "Pipe", type: "equipment", _id: "abcdefghijklmnop" }],
  });
  await globalThis.Hooks.call("ready");
  expect(config.tools.pipes?.id).toBe(
    "Compendium.world.tomeshare-lotr-core.Item.abcdefghijklmnop",
  );
});
it.each([
  ["great-bow", "Great Bow", "martialR"],
  ["mattock", "Mattock", "martialM"],
])(
  "prepares imported %s attacks with only the matching proficiency",
  (slug, label, value) => {
    host();
    class Weapon {
      proficient: number | null = null;
      type = { value, baseItem: "" };
      traits = { value: new Set<string>(), custom: "" };
      parent = {
        synthetic: true,
        flags: {
          tomeshare: {
            sourceKey: { version: 1, key: `equipment:weapon:${slug}` },
          },
        },
        actor: {
          type: "character",
          system: { traits: { weaponProf: this.traits } },
        },
      };
      get proficiencyMultiplier() {
        return this.proficient ?? Number(this.traits.value.has("mar"));
      }
    }
    const dataModels = { weapon: Weapon };
    globalThis.CONFIG.Item = { dataModels };
    installLotrConfig();
    const item = new dataModels.weapon();
    item.traits.custom = `Other, ${label} Master`;
    expect(item.proficiencyMultiplier).toBe(0);
    item.traits.custom = `Other; ${label.toLowerCase()}`;
    expect(item.proficiencyMultiplier).toBe(1);
    item.traits.value.add("mar");
    expect(item.proficiencyMultiplier).toBe(1);
    item.proficient = 0;
    expect(item.proficiencyMultiplier).toBe(0);
    item.proficient = null;
    item.traits.value.clear();
    item.traits.custom = "";
    item.traits.value.add(slug.replace("-", ""));
    expect(item.proficiencyMultiplier).toBe(1);
    item.parent.flags.tomeshare.sourceKey.key = "equipment:weapon:other";
    expect(item.proficiencyMultiplier).toBe(0);
  },
);
