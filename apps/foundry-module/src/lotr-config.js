/**
 * Native LOTR5e rules configuration for TomeShare.
 *
 * This module deliberately owns an independent rules vocabulary and asset set. It must never
 * reference an installed lotr5e pack, module path, or external UUID. The caller only invokes
 * it when dnd5e is active and the external module is not active.
 */

import { installCultureWeapons } from "./lotr-weapons.js";

export const LOTR_PIPE_TOOL = Object.freeze({
  key: "pipes",
  toolType: "pipe",
  label: "LOTR.ToolPipe",
  proficiencyLabel: "LOTR.ToolPipeProf",
  pack: "lotr-gear",
  itemId: "lotrp0001",
  uuid: "Compendium.tomeshare-import.lotr-gear.Item.lotrp0001",
  icon: "modules/tomeshare-import/assets/icons/pipe.svg",
});

// Ruins of Eriador prints "Water Vehicles" as a tool proficiency (Jan the
// Frog, p.16). dnd5e 6.x has no such base item — DND5E.vehicleTypes is only
// a vehicle-tool subtype list — so the proficiency needs a real tools-config
// key like Pipes above; rolls then resolve via CONFIG.DND5E.tools.
export const LOTR_WATER_VEHICLES_TOOL = Object.freeze({
  key: "waterVehicles",
  label: "LOTR.ToolWaterVehicles",
  proficiencyLabel: "LOTR.ToolWaterVehiclesProf",
  ability: "wis",
});

export const LOTR_SKILLS = Object.freeze({
  ins: Object.freeze({
    label: "LOTR.SkillIns",
    ability: "wis",
    fullKey: "insight",
  }),
  lor: Object.freeze({
    label: "LOTR.SkillLor",
    ability: "int",
    fullKey: "lore",
  }),
  mdc: Object.freeze({
    label: "LOTR.SkillMed",
    ability: "int",
    fullKey: "medicine",
  }),
  rid: Object.freeze({
    label: "LOTR.SkillRid",
    ability: "int",
    fullKey: "riddle",
  }),
  hun: Object.freeze({
    label: "LOTR.SkillHun",
    ability: "wis",
    fullKey: "hunting",
  }),
  exp: Object.freeze({
    label: "LOTR.SkillExp",
    ability: "wis",
    fullKey: "exploration",
  }),
  tra: Object.freeze({
    label: "LOTR.SkillTra",
    ability: "wis",
    fullKey: "tradition",
  }),
});

const LANGUAGE_ALIASES = Object.freeze({ orc: "orkish", orcish: "orkish" });
const REMOVED_SKILLS = Object.freeze(["arc", "his", "med", "rel", "sur"]);
const REMOVED_CONSUMABLES = Object.freeze(["scroll", "wand", "rod"]);
const REMOVED_WEAPON_PROPERTIES = Object.freeze(["fir", "foc", "rel", "ret"]);
const REMOVED_EQUIPMENT_PROPERTIES = Object.freeze(["foc"]);
const ADDED_WEAPON_PROPERTIES = Object.freeze(["fel", "gri", "kee"]);
const ADDED_EQUIPMENT_PROPERTIES = Object.freeze(["clo", "cun", "rei"]);

export const LOTR_LOCALIZATION = Object.freeze({
  en: {
    "LOTR.SkillIns": "Insight",
    "LOTR.SkillLor": "Old Lore",
    "LOTR.SkillMed": "Medicine",
    "LOTR.SkillRid": "Riddle",
    "LOTR.SkillHun": "Hunting",
    "LOTR.SkillExp": "Explore",
    "LOTR.SkillTra": "Travel",
    "LOTR.Language.Category.Good": "Languages of the Free People",
    "LOTR.Language.Category.Evil": "Languages of the Enemy",
    "LOTR.LanguagesCommon": "Westron",
    "LOTR.LanguagesQuenya": "Quenya",
    "LOTR.LanguagesSindarin": "Sindarin",
    "LOTR.LanguagesDalish": "Dalish",
    "LOTR.LanguagesVale": "Vale of Anduin Tongues",
    "LOTR.LanguagesDwarvish": "Khuzdul",
    "LOTR.LanguagesWoodland": "Woodland Tongue",
    "LOTR.LanguagesRohan": "Rohirric",
    "LOTR.LanguagesOrkish": "Orkish",
    "LOTR.LanguagesBlackSpeech": "Black Speech",
    "LOTR.LanguagesWarg": "Warg-Speech",
    "LOTR.LanguagesDunlendish": "Dunlendish",
    "LOTR.CoinsGP": "Gold pieces",
    "LOTR.CoinsSP": "Silver Pennies",
    "LOTR.CoinsCC": "Copper Coins",
    "LOTR.CoinsAbbrGP": "GP",
    "LOTR.CoinsAbbrSP": "SP",
    "LOTR.CoinsAbbrCC": "CC",
    "LOTR.Journey": "Journey",
    "LOTR.JourneyAbbr": "jrny",
    "LOTR.Adventure": "Adventure",
    "LOTR.AdventureAbbr": "adv",
    "LOTR.ToolPipe": "Pipes",
    "LOTR.ToolPipeProf": "Pipes",
    "LOTR.ToolWaterVehicles": "Water Vehicles",
    "LOTR.ToolWaterVehiclesProf": "Water Vehicles",
    "LOTR.armorProperties": "Armor Properties",
    "LOTR.WeaponPropertiesFel": "Fell",
    "LOTR.WeaponPropertiesGri": "Grievous",
    "LOTR.WeaponPropertiesKee": "Keen",
    "LOTR.ArmorPropertiesClo": "Close-Fitting",
    "LOTR.ArmorPropertiesCun": "Cunning-Make",
    "LOTR.ArmorPropertiesRei": "Reinforced",
    "TYPES.Actor.group": "Company",
    "TYPES.Actor.groupPl": "Companies",
    "ACTOR.TypeGroup": "Company",
    "DND5E.GroupSummary": "A company of {members}",
    "DND5E.GroupSummaryEmpty": "Empty company",
    "DND5E.Group.Type": "Company Type",
    "DND5E.Group.TypeParty": "Company",
    "TYPES.Item.class": "Calling",
    "TYPES.Item.classPl": "Callings",
    "TYPES.Item.subclass": "Subcalling",
    "TYPES.Item.subclassPl": "Subcallings",
    "TYPES.Item.race": "Culture",
    "TYPES.Item.racePl": "Cultures",
    "TYPES.Item.raceLegacy": "Culture",
    "TYPES.Item.raceLegacyPl": "Cultures",
    "ITEM.Virtue": "Virtue",
    "ITEM.TypeCraft": "Craft",
    "DND5E.Feats": "Virtues",
    "DND5E.Feature.Feat": "Virtue",
    "DND5E.FlagsInitiativeAdvHint": "Provided by virtues or magical items.",
    "DND5E.AdvancementItemGrantHint":
      "Grant the character items (such as equipment, virtues, or crafts) when they reach a certain level.",
    "DND5E.Species.Label": "Culture",
    "DND5E.Species.Add": "Add Culture",
    "DND5E.Species.AddLegacy": "Add Culture",
    "DND5E.Species.Features": "Culture Features",
    "DND5E.Species.FeaturesLegacy": "Culture Features",
    "DND5E.Species.Name": "Culture Name",
    "DND5E.ClassAdd": "Add Calling",
    "DND5E.ClassIdentifier": "Calling Identifier",
    "DND5E.ClassIdentifierHint":
      "This calling's data will be accessible using <strong>@classes.{identifier}</strong> in roll formulas.",
    "DND5E.ClassLevels": "Calling Levels",
    "DND5E.ClassMakeOriginal": "Original Calling",
    "DND5E.ClassMakeOriginalHint":
      "First calling taken by character used to determine certain calling traits when multiclassing.",
    "DND5E.ClassName": "Calling Name",
    "DND5E.ClassOriginal": "Original Calling",
    "DND5E.SubclassAdd": "Add Subcalling",
    "DND5E.SubclassName": "Subcalling Name",
    "DND5E.SubclassOf": "Subcalling Of",
    "DND5E.ADVANCEMENT.AbilityScoreImprovement.Action.Select": "Select Virtue",
    "DND5E.ADVANCEMENT.AbilityScoreImprovement.Feat.ASIName":
      "Ability Score Improvement Virtue",
    "DND5E.ADVANCEMENT.AbilityScoreImprovement.Feat.Hint":
      "Drop a virtue here to choose one instead of an ability score improvement.",
    "DND5E.ADVANCEMENT.ItemGrant.Hint":
      "Grant the character items, such as virtues or crafts.",
  },
  fr: {
    "LOTR.SkillIns": "Perspicacité",
    "LOTR.SkillLor": "Savoir ancien",
    "LOTR.SkillMed": "Médecine",
    "LOTR.SkillRid": "Énigme",
    "LOTR.SkillHun": "Chasse",
    "LOTR.SkillExp": "Explorer",
    "LOTR.SkillTra": "Voyage",
    "LOTR.Language.Category.Good": "Langues des Peuples Libres",
    "LOTR.Language.Category.Evil": "Langues de l'Ennemi",
    "LOTR.LanguagesCommon": "Westron",
    "LOTR.LanguagesQuenya": "Quenya",
    "LOTR.LanguagesSindarin": "Sindarin",
    "LOTR.LanguagesDalish": "Dalaïque",
    "LOTR.LanguagesVale": "Langues du Val d'Anduin",
    "LOTR.LanguagesDwarvish": "Khuzdul",
    "LOTR.LanguagesWoodland": "Langue du Royaume des bois",
    "LOTR.LanguagesRohan": "Rohirique",
    "LOTR.LanguagesOrkish": "Orquien",
    "LOTR.LanguagesBlackSpeech": "Noir Parler",
    "LOTR.LanguagesWarg": "Langage des wargs",
    "LOTR.LanguagesDunlendish": "Dunlendais",
    "LOTR.CoinsGP": "Pièces d'or",
    "LOTR.CoinsSP": "Pennies d'argent",
    "LOTR.CoinsCC": "Pièces de cuivre",
    "LOTR.CoinsAbbrGP": "PO",
    "LOTR.CoinsAbbrSP": "PA",
    "LOTR.CoinsAbbrCC": "PC",
    "LOTR.Journey": "Voyage",
    "LOTR.JourneyAbbr": "voy",
    "LOTR.Adventure": "Aventure",
    "LOTR.AdventureAbbr": "avent",
    "LOTR.ToolPipe": "Cornemuses",
    "LOTR.ToolPipeProf": "Cornemuses",
    "LOTR.ToolWaterVehicles": "Véhicules nautiques",
    "LOTR.ToolWaterVehiclesProf": "Véhicules nautiques",
    "LOTR.armorProperties": "Propriétés d'armure",
    "LOTR.WeaponPropertiesFel": "Féroce",
    "LOTR.WeaponPropertiesGri": "Grievous",
    "LOTR.WeaponPropertiesKee": "Acéré",
    "LOTR.ArmorPropertiesClo": "Ajustée",
    "LOTR.ArmorPropertiesCun": "Habile",
    "LOTR.ArmorPropertiesRei": "Renforcée",
    "TYPES.Actor.group": "Compagnie",
    "TYPES.Actor.groupPl": "Compagnies",
    "ACTOR.TypeGroup": "Compagnie",
    "DND5E.GroupSummary": "Une compagnie de {members}",
    "DND5E.GroupSummaryEmpty": "Compagnie vide",
    "DND5E.Group.Type": "Type de compagnie",
    "DND5E.Group.TypeParty": "Compagnie",
    "TYPES.Item.class": "Vocation",
    "TYPES.Item.classPl": "Vocations",
    "TYPES.Item.subclass": "Sous-vocation",
    "TYPES.Item.subclassPl": "Sous-vocations",
    "TYPES.Item.race": "Culture",
    "TYPES.Item.racePl": "Cultures",
    "TYPES.Item.raceLegacy": "Culture",
    "TYPES.Item.raceLegacyPl": "Cultures",
    "ITEM.Virtue": "Vertu",
    "ITEM.TypeCraft": "Artisanat",
    "DND5E.Feats": "Vertus",
    "DND5E.Feature.Feat": "Vertu",
    "DND5E.FlagsInitiativeAdvHint":
      "Fourni par des vertus ou des objets magiques.",
    "DND5E.AdvancementItemGrantHint":
      "Accordez à ce personnage des objets (tels que de l'équipement, des vertus ou des artisanats) à un niveau défini.",
    "DND5E.Species.Label": "Culture",
    "DND5E.Species.Add": "Ajouter une culture",
    "DND5E.Species.AddLegacy": "Ajouter une culture",
    "DND5E.Species.Features": "Traits de culture",
    "DND5E.Species.FeaturesLegacy": "Traits de culture",
    "DND5E.Species.Name": "Nom de la culture",
    "DND5E.ClassAdd": "Ajouter une vocation",
    "DND5E.ClassIdentifier": "Identifiant de la vocation",
    "DND5E.ClassIdentifierHint":
      "Les données de cette vocation seront accessibles avec <strong>@classes.{identifier}</strong> dans les formules de jet.",
    "DND5E.ClassLevels": "Niveaux de vocation",
    "DND5E.ClassMakeOriginal": "Vocation d'origine",
    "DND5E.ClassMakeOriginalHint":
      "Première vocation prise par le personnage, utilisée pour déterminer certains traits lors du multiclassage.",
    "DND5E.ClassName": "Nom de la vocation",
    "DND5E.ClassOriginal": "Vocation d'origine",
    "DND5E.SubclassAdd": "Ajouter une sous-vocation",
    "DND5E.SubclassName": "Nom de la sous-vocation",
    "DND5E.SubclassOf": "Sous-vocation de",
    "DND5E.ADVANCEMENT.AbilityScoreImprovement.Action.Select":
      "Sélectionner une vertu",
    "DND5E.ADVANCEMENT.AbilityScoreImprovement.Feat.ASIName":
      "Vertu d'amélioration des caractéristiques",
    "DND5E.ADVANCEMENT.AbilityScoreImprovement.Feat.Hint":
      "Déposez une vertu ici pour en choisir une à la place d'une amélioration de caractéristique.",
    "DND5E.ADVANCEMENT.ItemGrant.Hint":
      "Accordez des objets, tels que des vertus ou des artisanats.",
  },
});

export const LOTR_CURRENCIES = Object.freeze({
  gp: Object.freeze({
    label: "LOTR.CoinsGP",
    abbreviation: "LOTR.CoinsAbbrGP",
    conversion: 1,
  }),
  sp: Object.freeze({
    label: "LOTR.CoinsSP",
    abbreviation: "LOTR.CoinsAbbrSP",
    conversion: 10,
  }),
  cp: Object.freeze({
    label: "LOTR.CoinsCC",
    abbreviation: "LOTR.CoinsAbbrCC",
    conversion: 100,
  }),
});
const TERMINOLOGY = Object.freeze(
  Object.fromEntries(
    Object.keys(LOTR_LOCALIZATION.en)
      .filter((x) => /^(TYPES\.|ACTOR\.|ITEM\.|DND5E\.)/.test(x))
      .map((x) => [x, LOTR_LOCALIZATION.en[x]]),
  ),
);
export const LOTR_LANGUAGES = Object.freeze({
  standard: Object.freeze({
    label: "LOTR.Language.Category.Good",
    selectable: false,
    children: Object.freeze({
      common: "LOTR.LanguagesCommon",
      ancient: "LOTR.LanguagesQuenya",
      sindarin: "LOTR.LanguagesSindarin",
      dalish: "LOTR.LanguagesDalish",
      vale: "LOTR.LanguagesVale",
      dwarvish: "LOTR.LanguagesDwarvish",
      woodland: "LOTR.LanguagesWoodland",
      rohan: "LOTR.LanguagesRohan",
    }),
  }),
  exotic: Object.freeze({
    label: "LOTR.Language.Category.Evil",
    selectable: false,
    children: Object.freeze({
      orkish: "LOTR.LanguagesOrkish",
      blackspeech: "LOTR.LanguagesBlackSpeech",
      warg: "LOTR.LanguagesWarg",
      dunlendish: "LOTR.LanguagesDunlendish",
    }),
  }),
});

function localizeConfig(config, language, game = globalThis.game) {
  // dnd5e pre-localizes after this module's init hook. Keep keys installed so its later i18nInit
  // hook remains idempotent; expose the chosen locale's translations as a display bridge instead.
  const dictionary = {
    ...(LOTR_LOCALIZATION[language] ?? LOTR_LOCALIZATION.en),
    ...(game.i18n?.translations?.[language] ?? {}),
  };
  // Foundry resolves dotted keys from the active nested translation tree.
  const translations = game.i18n?.translations;
  if (translations)
    for (const [key, value] of Object.entries(dictionary)) {
      if (!Object.hasOwn(LOTR_LOCALIZATION.en, key) || !key.startsWith("LOTR."))
        continue;
      const parts = key.split(".");
      const leaf = parts.pop();
      let parent = translations;
      for (const part of parts) {
        parent = parent[part] ??= {};
        if (typeof parent !== "object") break;
      }
      if (typeof parent === "object") parent[leaf] ??= value;
    }
  config.localization = { language, dictionary: Object.freeze(dictionary) };
}

function sortConfig(config) {
  config.skills = Object.fromEntries(
    Object.entries(config.skills).sort(([a], [b]) => a.localeCompare(b)),
  );
  config.currencies = Object.fromEntries(
    Object.entries(config.currencies).sort(
      ([a], [b]) =>
        ["gp", "sp", "cp"].indexOf(a) - ["gp", "sp", "cp"].indexOf(b),
    ),
  );
}

/** Reads currency without writing to an Actor. Unsupported denominations remain visible for migration. */
export function readNativeCurrency(
  currency = {},
  systemId = globalThis.game?.system?.id,
) {
  const wallet = {},
    unsupported = {};
  if (systemId !== "dnd5e")
    return { wallet: structuredClone(currency), unsupported };
  for (const [key, value] of Object.entries(currency ?? {}))
    (Object.prototype.hasOwnProperty.call(LOTR_CURRENCIES, key)
      ? wallet
      : unsupported)[key] = value;
  return { wallet, unsupported };
}

/** Returns a normalized copy; the supplied Actor is never mutated. */
export function normalizeLotrAbilities(actor = {}) {
  const skills = actor?.system?.skills ?? {},
    sourceAbilities = actor?.system?.abilities ?? {};
  const legacyAbilities = {},
    preservedSkills = {},
    abilities = {},
    normalizedSkills = {},
    removedSkills = [];
  for (const [key, value] of Object.entries(sourceAbilities)) {
    if (["sha", "perm"].includes(key))
      legacyAbilities[key] = structuredClone(value);
    else abilities[key] = structuredClone(value);
  }
  for (const [key, value] of Object.entries(skills)) {
    if (REMOVED_SKILLS.includes(key)) {
      preservedSkills[key] = structuredClone(value);
      removedSkills.push(key);
    } else normalizedSkills[key] = structuredClone(value);
  }
  return {
    abilities,
    skills: normalizedSkills,
    legacyAbilities,
    preserved: preservedSkills,
    removedSkills,
  };
}

/** Reads only the language selection paths owned by dnd5e 6.x. */
export function mapNativeLanguages(
  actor = {},
  systemId = globalThis.game?.system?.id,
) {
  const trait = actor?.system?.traits?.languages ?? {},
    values = [...(trait.value ?? []), ...(trait.value2 ?? [])],
    result = {
      standard: [],
      exotic: [],
      custom: trait.custom ?? "",
      unknown: [],
    };
  if (systemId !== "dnd5e")
    return { ...result, custom: trait.custom ?? "", unknown: values };
  for (const value of values) {
    const key = LANGUAGE_ALIASES[value] ?? value;
    const parent = Object.keys(LOTR_LANGUAGES).find((x) =>
      Object.prototype.hasOwnProperty.call(LOTR_LANGUAGES[x].children, key),
    );
    if (parent) result[parent].push(key);
    else result.unknown.push(value);
  }
  return result;
}

/** Reports an item's legacy properties without mutating or migrating it. */
export function auditLotrItemProperties(
  item = {},
  config = globalThis.CONFIG?.DND5E,
) {
  const supported = config?.validProperties?.weapon ?? new Set(),
    equipment = config?.validProperties?.equipment ?? new Set();
  const valid = new Set([...supported, ...equipment]);
  const properties = item?.system?.properties ?? [];
  return {
    supported: properties.filter((x) => valid.has(x)),
    unsupported: properties.filter((x) => !valid.has(x)),
    legacyConsumableType: REMOVED_CONSUMABLES.includes(
      item?.system?.consumption?.type,
    )
      ? item.system.consumption.type
      : undefined,
  };
}

/** Locates the independent Pipe in the module pack, then a World fallback, then a legacy import. */
export function resolveLotrPipeItem(
  game = globalThis.game,
  suppliedPack,
  suppliedItem,
) {
  const pack =
    suppliedPack ??
    game?.packs?.get?.(`tomeshare-import.${LOTR_PIPE_TOOL.pack}`) ??
    [...(game?.packs ?? [])].find(
      (candidate) =>
        candidate?.metadata?.id === LOTR_PIPE_TOOL.pack &&
        candidate?.metadata?.package === "tomeshare-import",
    );
  const indexed =
    pack?.index?.get?.(LOTR_PIPE_TOOL.itemId) ??
    (Array.isArray(pack?.index)
      ? pack.index.find(
          (entry) =>
            entry.name === "Pipe" || entry._id === LOTR_PIPE_TOOL.itemId,
        )
      : pack?.index?.find?.(
          (entry) =>
            entry.name === "Pipe" || entry._id === LOTR_PIPE_TOOL.itemId,
        ));
  if (indexed) return indexed;
  const world =
    suppliedItem ??
    [...(game?.items?.values?.() ?? [])].find(
      (x) =>
        x?.type === "tool" &&
        (x.name === "Pipe" || x.system?.toolType === LOTR_PIPE_TOOL.toolType),
    );
  const legacy =
    world?.flags?.lotr5e?.legacyUuid ?? suppliedItem?.flags?.lotr5e?.legacyUuid;
  if (world) return { fallback: "world", item: world, legacyUuid: legacy };
  if (suppliedItem)
    return { fallback: "imported", item: suppliedItem, legacyUuid: legacy };
  return undefined;
}

/** Recursively harvests installed localization keys for completeness assertions. */
export function collectConfiguredLocalizationKeys(
  config = globalThis.CONFIG?.DND5E,
) {
  const out = new Set();
  const owned = (x) =>
    typeof x === "string" &&
    (/^LOTR\./.test(x) || /^(DND5E|TYPES|ACTOR|ITEM)\./.test(x));
  const walk = (value, terminal) => {
    if (typeof value === "string") {
      if (terminal && owned(value)) out.add(value);
      return;
    }
    if (!value || typeof value !== "object") return;
    for (const [key, child] of Object.entries(value))
      walk(child, ["label", "abbreviation", "title"].includes(key));
  };
  for (const k of [
    "skills",
    "languages",
    "currencies",
    "limitedUsePeriods",
    "itemProperties",
    "armorProperties",
    "tools",
    "toolTypes",
    "terminology",
  ])
    walk(config?.[k], false);
  return [...out];
}

/**
 * Mutates only an installed dnd5e CONFIG.DND5E. This intentionally does not alter the Actor or
 * Item data model: dnd5e's MappingFields snapshot keys, so removing abilities/skills here would
 * make legacy data lossy. Those two concerns are owned by lotr-sheets.js and sheet flags.
 */
function applyConfiguredRules(config) {
  for (const key of REMOVED_SKILLS) delete config.skills[key];
  for (const [key, value] of Object.entries(LOTR_SKILLS))
    config.skills[key] = structuredClone(value);
  config.languages = structuredClone(LOTR_LANGUAGES);
  config.currencies = structuredClone(LOTR_CURRENCIES);
  Object.assign((config.limitedUsePeriods ??= {}), {
    jrny: { label: "LOTR.Journey", abbreviation: "LOTR.JourneyAbbr" },
    adv: { label: "LOTR.Adventure", abbreviation: "LOTR.AdventureAbbr" },
  });
  for (const key of REMOVED_CONSUMABLES) delete config.consumableTypes?.[key];
  Object.assign((config.itemProperties ??= {}), {
    fel: { label: "LOTR.WeaponPropertiesFel" },
    gri: { label: "LOTR.WeaponPropertiesGri" },
    kee: { label: "LOTR.WeaponPropertiesKee" },
    clo: { label: "LOTR.ArmorPropertiesClo" },
    cun: { label: "LOTR.ArmorPropertiesCun" },
    rei: { label: "LOTR.ArmorPropertiesRei" },
  });
  const weapon = config.validProperties?.weapon,
    equipment = config.validProperties?.equipment;
  if (weapon instanceof Set) {
    ADDED_WEAPON_PROPERTIES.forEach((x) => weapon.add(x));
    REMOVED_WEAPON_PROPERTIES.forEach((x) => weapon.delete(x));
  }
  if (equipment instanceof Set) {
    ADDED_EQUIPMENT_PROPERTIES.forEach((x) => equipment.add(x));
    REMOVED_EQUIPMENT_PROPERTIES.forEach((x) => equipment.delete(x));
  }
  config.armorProperties = {
    clo: "LOTR.ArmorPropertiesClo",
    cun: "LOTR.ArmorPropertiesCun",
    rei: "LOTR.ArmorPropertiesRei",
  };
  config.tools ??= {};
  // Custom base item for the printed "Water Vehicles" proficiency. No id:
  // nothing creates the item for us, and imported actors embed their own.
  config.tools[LOTR_WATER_VEHICLES_TOOL.key] = {
    ability: LOTR_WATER_VEHICLES_TOOL.ability,
    label: LOTR_WATER_VEHICLES_TOOL.label,
  };
  Object.assign((config.toolTypes ??= {}), {
    pipe: LOTR_PIPE_TOOL.proficiencyLabel,
  });
  // dnd5e lists a category and an uncategorized base item separately.
  // Offer the same proficiency key even before the pack is indexed.
  config.toolProficiencies ??= {};
  delete config.toolProficiencies.pipe;
  config.toolProficiencies.pipes = { label: LOTR_PIPE_TOOL.proficiencyLabel };
  config.toolProficiencies[LOTR_WATER_VEHICLES_TOOL.key] = {
    label: LOTR_WATER_VEHICLES_TOOL.proficiencyLabel,
  };
}

function installLocale(game, language) {
  if (!game?.i18n) return;
  const translations = (game.i18n.translations ??= {});
  const localeTranslations = (translations[language] ??= {});
  // Only fill missing keys: caller-supplied language files (or a legacy pack's files) win,
  // while a subsequent init/reload can never duplicate or clobber a translated value.
  for (const key of Object.keys(LOTR_LOCALIZATION[language])) {
    if (!Object.prototype.hasOwnProperty.call(localeTranslations, key))
      localeTranslations[key] = LOTR_LOCALIZATION[language][key];
  }
  game.i18n.translateLotrTerm = (key) =>
    LOTR_LOCALIZATION[game.i18n.lang]?.[key] ?? LOTR_LOCALIZATION.en[key];
}

export function installLotrConfig() {
  const game = globalThis.game,
    config = globalThis.CONFIG?.DND5E;
  if (
    !config ||
    game?.system?.id !== "dnd5e" ||
    game.modules?.get?.("lotr5e")?.active
  )
    return false;
  const language =
    game.i18n?.lang ?? game.settings?.get?.("core", "language") ?? "en";
  for (const locale of ["en", "fr"]) installLocale(game, locale);
  try {
    applyConfiguredRules(config);
    installCultureWeapons();
    config.terminology = structuredClone(TERMINOLOGY);
    config.tomeshareNativeLotr = Object.freeze({
      version: 1,
      pipeTool: LOTR_PIPE_TOOL,
    });
    localizeConfig(config, language);
    sortConfig(config);
    if (globalThis.Hooks?.once)
      globalThis.Hooks.once("i18nInit", () => {
        for (const locale of ["en", "fr"]) installLocale(game, locale);
        localizeConfig(config, game.i18n?.lang ?? language);
        // The system pre-localizes before our callback; its sheets consume literal labels.
        const label = (key) => {
          const text = game.i18n?.localize?.(key);
          return text && text !== key
            ? text
            : (config.localization.dictionary[key] ?? key);
        };
        for (const [key, skill] of Object.entries(LOTR_SKILLS))
          config.skills[key].label = label(skill.label);
        for (const group of Object.values(config.languages)) {
          group.label = label(group.label);
          for (const key of Object.keys(group.children ?? {}))
            group.children[key] = label(group.children[key]);
        }
        for (const record of [
          ...Object.values(config.currencies),
          config.limitedUsePeriods.jrny,
          config.limitedUsePeriods.adv,
          ...Object.values(config.itemProperties),
        ]) {
          for (const field of ["label", "abbreviation"])
            if (record?.[field]?.startsWith?.("LOTR."))
              record[field] = label(record[field]);
        }
        config.toolTypes.pipe = label(LOTR_PIPE_TOOL.proficiencyLabel);
        if (config.toolProficiencies?.pipes)
          config.toolProficiencies.pipes.label = label(
            LOTR_PIPE_TOOL.proficiencyLabel,
          );
        if (config.tools?.[LOTR_WATER_VEHICLES_TOOL.key])
          config.tools[LOTR_WATER_VEHICLES_TOOL.key].label = label(
            LOTR_WATER_VEHICLES_TOOL.label,
          );
        if (config.toolProficiencies?.[LOTR_WATER_VEHICLES_TOOL.key])
          config.toolProficiencies[LOTR_WATER_VEHICLES_TOOL.key].label = label(
            LOTR_WATER_VEHICLES_TOOL.proficiencyLabel,
          );
      });
    // dnd5e enumerates every tool during any Trait advancement. Its base
    // item reader requires a compendium identifier, never a world Item UUID.
    const linkPipe = () => {
      const ownKey = `tomeshare-import.${LOTR_PIPE_TOOL.pack}`;
      const entries = game.packs?.entries
        ? [...game.packs.entries()]
        : [...(game.packs?.values?.() ?? [])].map((pack) => [
            pack?.collection,
            pack,
          ]);
      const candidates = [];
      for (const [key, pack] of entries) {
        if (!pack || pack.visible === false) continue;
        const index = pack.index;
        const indexed = index?.values
          ? [...index.values()]
          : Array.isArray(index)
            ? index
            : [];
        const item =
          index?.get?.(LOTR_PIPE_TOOL.itemId) ??
          indexed.find(
            (candidate) =>
              candidate?.name === "Pipe" &&
              ["tool", "equipment"].includes(candidate?.type),
          );
        if (item) candidates.push({ key, pack, item });
      }
      const selected =
        candidates.find(({ key }) => key === ownKey) ??
        candidates.find(({ item }) => item.type === "tool") ??
        candidates[0];
      const packId =
        selected?.pack?.metadata?.id ??
        selected?.pack?.collection ??
        selected?.key;
      const id =
        selected?.item?._id && packId
          ? `Compendium.${packId}.Item.${selected.item._id}`
          : null;
      if (id) {
        delete config.toolProficiencies.pipes;
        config.tools.pipes = {
          ability: "wis",
          icon: LOTR_PIPE_TOOL.icon,
          label:
            game.i18n?.localize?.(LOTR_PIPE_TOOL.label) ?? LOTR_PIPE_TOOL.label,
          id,
        };
      }
      for (const [key, tool] of Object.entries(config.tools)) {
        if (key !== LOTR_PIPE_TOOL.key && tool?.id === id)
          delete config.tools[key];
      }
      return !!id;
    };
    if (!linkPipe()) globalThis.Hooks?.once?.("ready", linkPipe);
    // Native Trait.actorValues and ToolsConfig both read source, not derived
    // values. Normalize only the client model; never submit a world migration.
    globalThis.Hooks?.once?.("ready", () => {
      for (const actor of game.actors?.values?.() ?? []) {
        const source = actor.system?._source?.tools;
        if (actor.type !== "character" || !source?.pipe) continue;
        const { pipe, ...tools } = structuredClone(source);
        if (!tools.pipes || pipe.value > tools.pipes.value) tools.pipes = pipe;
        actor.system.updateSource({ tools }, { recursive: false });
        actor.reset();
      }
    });
    return true;
  } catch (error) {
    console.warn("TomeShare native LOTR configuration was not applied.", error);
    return false;
  }
}
