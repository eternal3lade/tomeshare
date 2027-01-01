import { branch, branches, prepareBranch } from "./creator-subculture.js";

const SCOPE = "tomeshare-import";
const STEPS = new Set(["culture", "calling", "background"]);
const ABILITY_KEYS = ["str", "dex", "con", "int", "wis", "cha"];
const ABILITY_LABELS = {
  str: "Strength",
  dex: "Dexterity",
  con: "Constitution",
  int: "Intelligence",
  wis: "Wisdom",
  cha: "Charisma",
};
const SKILL_LABELS = {
  acr: "Acrobatics",
  ani: "Animal Handling",
  arc: "Arcana",
  ath: "Athletics",
  dec: "Deception",
  his: "History",
  ins: "Insight",
  itm: "Intimidation",
  inv: "Investigation",
  mdc: "Medicine",
  med: "Medicine",
  nat: "Nature",
  prc: "Perception",
  prf: "Performance",
  per: "Persuasion",
  rel: "Religion",
  slt: "Sleight of Hand",
  ste: "Stealth",
  sur: "Survival",
  exp: "Exploration",
  hun: "Hunting",
  lor: "Old Lore",
  rid: "Riddle",
  tra: "Travel",
};
const TOOL_LABELS = {
  "art:brewer": "Brewer’s supplies",
  "art:calligrapher": "Calligrapher’s supplies",
  "art:cartographer": "Cartographer’s tools",
  "art:cobbler": "Cobbler’s tools",
  "art:cook": "Cook’s utensils",
  "art:leatherworker": "Leatherworker’s tools",
  "art:mason": "Mason’s tools",
  "art:jeweler": "Jeweller’s tools",
  "art:potter": "Potter’s tools",
  "art:smith": "Smith’s tools",
  "art:weaver": "Weaver’s tools",
  "art:woodcarver": "Woodcarver’s tools",
  herb: "Herbalism kit",
  navg: "Navigator’s tools",
  thief: "Thieves’ tools",
  pipes: "Pipe-weed",
  pipe: "Pipe-weed",
  "vehicle:land": "Land vehicles",
  "vehicle:water": "Water vehicles",
};
const MUSIC_TOOLS = [
  "bagpipes",
  "drum",
  "dulcimer",
  "flute",
  "horn",
  "lute",
  "lyre",
  "panflute",
  "shawm",
  "viol",
];
const GAME_TOOLS = [
  "backgammon",
  "cards",
  "chess",
  "dice",
  "dominoes",
  "draughts",
];
const SIZE_LABELS = {
  tiny: "Tiny",
  sm: "Small",
  med: "Medium",
  lg: "Large",
  hu: "Huge",
  gr: "Gargantuan",
};

const isRecord = (value) =>
  !!value && typeof value === "object" && !Array.isArray(value);
const array = (value) => {
  if (Array.isArray(value)) return value;
  if (value instanceof Set) return [...value];
  if (typeof value === "string") return [value];
  return [];
};
const clone = (value) => {
  if (typeof globalThis.structuredClone === "function")
    return globalThis.structuredClone(value);
  return JSON.parse(JSON.stringify(value));
};
const title = (value) =>
  String(value ?? "")
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
const leaf = (value) =>
  String(value ?? "")
    .split(":")
    .at(-1);
const identity = (value) => {
  const text = String(value ?? "");
  if (!text.includes(":")) return text;
  return `${text.split(":")[0]}:${leaf(text)}`;
};
const localized = (value) => {
  if (typeof value !== "string" || !value) return value;
  try {
    return globalThis.game?.i18n?.localize?.(value) ?? value;
  } catch {
    return value;
  }
};
const labelOf = (data, fallback) => {
  if (!isRecord(data)) return typeof data === "string" ? data : fallback;
  for (const key of ["label", "name", "fullKey", "abbreviation"]) {
    if (typeof data[key] === "string" && data[key]) return localized(data[key]);
  }
  return fallback;
};

function flattenConfig(input, prefix, output, labels) {
  const walk = (node, path) => {
    if (!isRecord(node)) {
      if (typeof node === "string" && path) {
        const value = prefix ? `${prefix}:${path}` : path;
        output.set(value, node);
        labels.set(value, localized(node));
      }
      return;
    }
    if (node.selectable === false) return;
    if (isRecord(node.children)) {
      for (const [key, child] of Object.entries(node.children)) {
        walk(child, path ? `${path}:${key}` : key);
      }
      return;
    }
    if (!path) return;
    const value = prefix ? `${prefix}:${path}` : path;
    const label = labelOf(node, title(leaf(path)));
    output.set(value, label);
    labels.set(value, label);
  };
  for (const [key, node] of Object.entries(input ?? {})) walk(node, key);
}

function fallbackCatalog(kind) {
  const result = new Map();
  if (kind === "skills") {
    for (const [key, label] of Object.entries(SKILL_LABELS))
      result.set(`skills:${key}`, label);
  } else if (kind === "tool") {
    for (const [key, label] of Object.entries(TOOL_LABELS))
      result.set(`tool:${key}`, label);
    for (const key of MUSIC_TOOLS) result.set(`tool:music:${key}`, title(key));
    for (const key of GAME_TOOLS) result.set(`tool:game:${key}`, title(key));
  } else if (kind === "armor") {
    for (const key of ["lgt", "med", "hvy", "shl"])
      result.set(`armor:${key}`, title(key));
  } else if (kind === "weapon") {
    for (const key of ["sim", "mar", "mar:battleaxe", "mar:greataxe"])
      result.set(`weapon:${key}`, title(leaf(key)));
  } else if (kind === "saves") {
    for (const key of ABILITY_KEYS)
      result.set(`saves:${key}`, ABILITY_LABELS[key]);
  }
  return result;
}

function makeContext(actorData) {
  const config = globalThis.CONFIG?.DND5E ?? {};
  const catalogs = {};
  const labels = new Map();
  const sources = {
    skills: [config.skills, "skills"],
    tool: [config.tools ?? config.toolProficiencies, "tool"],
    armor: [config.armorProf ?? config.armor, "armor"],
    weapon: [config.weaponProf ?? config.weapons, "weapon"],
    saves: [config.saves, "saves"],
  };
  for (const [kind, [input, prefix]] of Object.entries(sources)) {
    const configured = new Map();
    flattenConfig(input, prefix, configured, labels);
    catalogs[kind] = configured.size ? configured : fallbackCatalog(kind);
    if (!configured.size)
      for (const [value, label] of catalogs[kind]) labels.set(value, label);
  }
  for (const [key, label] of Object.entries(ABILITY_LABELS))
    labels.set(key, label);
  for (const [key, label] of Object.entries(SIZE_LABELS))
    labels.set(key, label);
  if (isRecord(config.abilities)) {
    for (const [key, data] of Object.entries(config.abilities)) {
      const label = labelOf(data, ABILITY_LABELS[key] ?? title(key));
      labels.set(key, label);
    }
  }
  const sizeConfig = config.actorSizes ?? config.sizes;
  if (isRecord(sizeConfig)) {
    for (const [key, data] of Object.entries(sizeConfig)) {
      const label = labelOf(data, SIZE_LABELS[key] ?? title(key));
      labels.set(key, label);
    }
  }
  return {
    config,
    catalogs,
    labels,
    levels: new Map(),
    fixed: new Map(),
    ownedItems: new Set(),
    fixedItems: new Set(),
    itemLabels: new Map(),
    actorData,
  };
}

function addLevel(map, value, level = 1) {
  if (typeof value !== "string" || !value) return;
  const key = identity(value);
  map.set(key, Math.max(map.get(key) ?? 0, level));
}

function addItem(set, value) {
  if (typeof value === "string" && value) set.add(value);
}

function itemDocuments(items) {
  if (Array.isArray(items)) return items;
  if (items && typeof items.values === "function") return [...items.values()];
  if (items && typeof items[Symbol.iterator] === "function") return [...items];
  return [];
}

function collectActor(context, actorData) {
  const system = actorData?.system ?? {};
  for (const [kind, field] of [
    ["skills", "skills"],
    ["tool", "tools"],
  ]) {
    for (const [key, data] of Object.entries(system[field] ?? {})) {
      const level = typeof data === "number" ? data : Number(data?.value ?? 0);
      if (level > 0) {
        const value = key.includes(":")
          ? key
          : `${kind === "tool" ? "tool" : "skills"}:${key}`;
        addLevel(context.levels, value, level);
      }
    }
  }
  const traits = system.traits ?? {};
  for (const [field, kind] of [
    ["weaponProf", "weapon"],
    ["armorProf", "armor"],
  ]) {
    for (const value of array(traits[field]?.value))
      addLevel(context.levels, `${kind}:${value}`);
  }
  for (const value of array(traits.saves?.value))
    addLevel(context.levels, `saves:${value}`);
  for (const ability of Object.values(system.abilities ?? {})) {
    if (Number(ability?.save?.proficient ?? ability?.save?.value ?? 0) > 0) {
      const key = Object.keys(system.abilities).find(
        (k) => system.abilities[k] === ability,
      );
      if (key) addLevel(context.levels, `saves:${key}`);
    }
  }
  for (const item of itemDocuments(actorData?.items)) {
    const uuid =
      item?._stats?.compendiumSource ??
      item?.flags?.dnd5e?.sourceId ??
      item?.uuid;
    addItem(context.ownedItems, uuid);
    collectFixed(item, context, true);
  }
}

function atLevelOne(node) {
  const level = Number(node?.level ?? 0);
  return Number.isFinite(level) && level <= 1;
}

function collectFixed(data, context, fromActor = false) {
  for (const node of Object.values(data?.system?.advancement ?? {})) {
    if (!atLevelOne(node)) continue;
    const config = node?.configuration ?? {};
    if (node?.type === "Trait") {
      for (const value of array(config.grants)) {
        addLevel(context.fixed, value);
        if (fromActor) addLevel(context.levels, value);
      }
      for (const value of array(node?.value?.chosen)) {
        addLevel(context.fixed, value);
        if (fromActor) addLevel(context.levels, value);
      }
    }
    if (node?.type === "ItemChoice") {
      const choices = config.choices ?? {};
      const current = Array.isArray(choices)
        ? choices.find((choice) => Number(choice?.level ?? choice?.[1]) === 1)
        : (choices?.[1] ?? choices?.["1"]);
      if (current)
        for (const value of array(config.grants))
          addItem(context.fixedItems, value);
    }
  }
}

function skillPath(value, context) {
  const text = String(value ?? "");
  if (text.startsWith("skills:")) return text;
  let key = text.trim().toLowerCase().replace(/[’']/g, "").replace(/\s+/g, " ");
  const skills = context.config.skills;
  if (isRecord(skills) && !skills[key]) {
    const replacement = { lor: "his", tra: "sur", med: "mdc" }[key];
    if (replacement && skills[replacement]) key = replacement;
  }
  return `skills:${key}`;
}

function toolPath(value, context) {
  const text = String(value ?? "");
  if (text.startsWith("tool:")) return text;
  const key = text
    .trim()
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/\s+/g, " ");
  for (const path of context.catalogs.tool.keys()) {
    if (leaf(path) === key || path === `tool:${key}`) return path;
  }
  const direct = {
    water: "tool:vehicle:water",
    land: "tool:vehicle:land",
    pipes: "tool:pipes",
    pipe: "tool:pipe",
  }[key];
  if (direct) return direct;
  if (MUSIC_TOOLS.includes(key)) return `tool:music:${key}`;
  return `tool:${key}`;
}

function addPickFixed(context, rule, pick) {
  if (!pick) return;
  if (rule?.fixed) addLevel(context.fixed, skillPath(rule.fixed, context));
  if (rule?.skill && pick.skill)
    addLevel(context.fixed, skillPath(pick.skill, context));
  if (rule?.tool && pick.tool)
    addLevel(context.fixed, toolPath(pick.tool, context));
  if (rule?.armor) {
    for (const key of ["lgt", "med", "hvy", "shl"])
      addLevel(context.fixed, `armor:${key}`);
  }
  if (!rule) {
    if (pick.skill) addLevel(context.fixed, skillPath(pick.skill, context));
    if (pick.tool) addLevel(context.fixed, toolPath(pick.tool, context));
  }
}

function sourceEntry(source, data) {
  return (
    source?.row?.entry ??
    data?.flags?.tomeshare?.entryId ??
    source?.row?.id ??
    ""
  );
}

function matchingPick(source, data, actorPick) {
  const embedded = data?.flags?.[SCOPE]?.subculture;
  if (isRecord(embedded)) return embedded;
  if (!isRecord(actorPick)) return null;
  const entry = sourceEntry(source, data);
  if (actorPick.source && entry && actorPick.source !== entry) return null;
  return actorPick;
}

function prepareSource(source, actorPick) {
  const original = source?.data;
  if (!isRecord(original)) return { data: original, pick: null, rule: null };
  const pick = matchingPick(source, original, actorPick);
  if (source?.step !== "culture" || !pick)
    return { data: original, pick: null, rule: null };
  const entry = sourceEntry(source, original);
  const row = {
    ...(source.row ?? {}),
    entry,
    name: original.name ?? source.row?.name ?? "",
  };
  if (!branches(row).length) return { data: original, pick, rule: null };
  const rule = branch(row, pick);
  // prepareBranch embeds the selection on the copy it prepares. Do not apply
  // its ASI bonuses a second time when that copy is passed to this planner.
  if (isRecord(original.flags?.[SCOPE]?.subculture))
    return { data: original, pick, rule };
  const data = clone(original);
  data.type ??= "race";
  data.flags ??= {};
  data.flags.tomeshare ??= { entryId: entry };
  try {
    prepareBranch(data, row, pick);
  } catch {
    // A malformed source remains plannable; validation reports incomplete
    // answers rather than making the pure planner throw a Foundry error.
  }
  return { data, pick, rule };
}

function expandPool(pool, context) {
  const result = [];
  const seen = new Set();
  const add = (value, label) => {
    if (typeof value !== "string" || !value || seen.has(value)) return;
    seen.add(value);
    result.push({
      value,
      label: label || context.labels.get(value) || title(leaf(value)),
    });
  };
  for (const raw of array(pool)) {
    const provided = isRecord(raw) ? raw : null;
    const value = provided ? (provided.uuid ?? provided.value) : raw;
    if (typeof value !== "string") continue;
    if (value.endsWith(":*")) {
      const prefix = value.slice(0, -1);
      const kind = value.split(":")[0];
      const matches = [...(context.catalogs[kind] ?? new Map()).entries()]
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, label]) => [key, label]);
      if (matches.length) for (const [key, label] of matches) add(key, label);
      else add(value, provided?.label ?? title(leaf(value)));
    } else {
      add(
        value,
        provided?.label ?? provided?.name ?? context.labels.get(value),
      );
    }
  }
  return result;
}

// The dnd5e system titles a mixed-pool Trait node "Traits" — a word that
// never tells the player what they are picking. Specific pools keep their
// printed name; generic ones get a label derived from the pool's kinds.
const GENERIC_TRAIT_NAME = /^(bonus )?(traits?|proficienc)/i;
function traitLabel(node, options, mode) {
  const suffix = mode === "expertise" ? " (Expertise)" : "";
  const kinds = new Set(
    options.map((option) => String(option.value).split(":")[0]),
  );
  const specific = () => {
    if (kinds.size === 1) {
      if (kinds.has("skills")) return "Skill Proficiencies" + suffix;
      if (kinds.has("tool")) return "Tool Proficiencies" + suffix;
      if (kinds.has("weapon") || kinds.has("weaponProf"))
        return "Weapon Proficiencies" + suffix;
      if (kinds.has("armor")) return "Armor Proficiencies" + suffix;
      if (kinds.has("save") || kinds.has("saves"))
        return "Saving Throw Proficiencies" + suffix;
    }
    if (kinds.size === 2 && kinds.has("skills") && kinds.has("tool"))
      return "Skill & Tool Proficiencies" + suffix;
    return "Proficiencies" + suffix;
  };
  const named = typeof node?.name === "string" ? node.name.trim() : "";
  if (!named || GENERIC_TRAIT_NAME.test(named)) return specific();
  return named;
}

function annotate(group, kind, mode, data) {
  Object.defineProperties(group, {
    __kind: { value: kind, enumerable: false },
    __mode: { value: mode ?? "", enumerable: false },
    __data: { value: data, enumerable: false },
  });
  return group;
}

function availableTraitOptions(options, context, mode) {
  return options.filter((option) => {
    const current = Math.max(
      context.levels.get(identity(option.value)) ?? 0,
      context.fixed.get(identity(option.value)) ?? 0,
    );
    if (mode === "expertise") return current === 1;
    if (mode === "upgrade" || mode === "mastery") return current < 2;
    return current < 1;
  });
}

// A covered choice is not dropped from the plan — the native advancement node
// still requires its answer at apply time. Return the pool value matching the
// subculture pick so the caller can auto-answer it instead of asking twice.
function subcultureChoice(step, rule, pick, choices, context) {
  if (step !== "culture" || !rule || !pick || choices.length !== 1) return null;
  const choice = choices[0];
  if (Number(choice?.count) !== 1) return null;
  const options = expandPool(choice.pool, context);
  const values = options.map((option) => identity(option.value));
  if (!values.length) return null;
  const tools = new Set(
    array(rule.tool).map((value) => identity(toolPath(value, context))),
  );
  const skills = new Set(
    array(rule.skill).map((value) => identity(skillPath(value, context))),
  );
  const allowed = new Set([...tools, ...skills]);
  const hasTool = !!(rule.tool && pick.tool && tools.size);
  const hasSkill = !!(rule.skill && pick.skill && skills.size);
  const byTool = hasTool && values.every((value) => tools.has(value));
  const bySkill = hasSkill && values.every((value) => skills.has(value));
  const covered =
    byTool ||
    bySkill ||
    ((hasTool || hasSkill) && values.every((value) => allowed.has(value)));
  if (!covered) return null;
  const wanted = byTool
    ? identity(toolPath(pick.tool, context))
    : bySkill
      ? identity(skillPath(pick.skill, context))
      : (hasTool ? identity(toolPath(pick.tool, context)) : "") ||
        identity(skillPath(pick.skill, context));
  const match = options.find((option) => identity(option.value) === wanted);
  return match ? match.value : null;
}

function traitGroup(step, node, data, context) {
  const config = node?.configuration ?? {};
  const rawChoices = array(config.choices).filter(
    (choice) =>
      Number.isInteger(Number(choice?.count)) && Number(choice.count) > 0,
  );
  if (!rawChoices.length) return null;
  const auto = subcultureChoice(
    step,
    context.rule,
    context.pick,
    rawChoices,
    context,
  );
  const mode = typeof config.mode === "string" ? config.mode : "default";
  const rawOptions = [];
  const seen = new Set();
  for (const choice of rawChoices) {
    for (const option of expandPool(choice.pool, context)) {
      if (!seen.has(option.value)) {
        seen.add(option.value);
        rawOptions.push(option);
      }
    }
  }
  // The auto-answer is determined by the subculture pick; keep the full pool
  // so validation accepts it even if the actor already holds the proficiency.
  const options = auto
    ? rawOptions
    : availableTraitOptions(rawOptions, context, mode);
  if (!options.length) return null;
  const count = rawChoices.reduce(
    (sum, choice) => sum + Number(choice.count),
    0,
  );
  const group = annotate(
    {
      step,
      id: node._id,
      label: traitLabel(node, rawOptions, mode),
      count,
      options,
    },
    "trait",
    mode,
    data,
  );
  if (auto)
    Object.defineProperty(group, "__auto", {
      value: [auto],
      enumerable: false,
    });
  return group;
}

function asiGroup(step, node, data, context) {
  const config = node?.configuration ?? {};
  const count = Number(config.points);
  if (!Number.isInteger(count) || count < 1) return null;
  const locked = new Set(array(config.locked));
  const configured = isRecord(context.config.abilities)
    ? Object.keys(context.config.abilities)
    : [];
  const keys = configured.length ? configured : ABILITY_KEYS;
  const options = keys
    .filter((key) => !locked.has(key))
    .map((key) => ({
      value: key,
      label: context.labels.get(key) ?? ABILITY_LABELS[key] ?? title(key),
    }));
  if (!options.length) return null;
  return annotate(
    {
      step,
      id: node._id,
      label:
        typeof node.name === "string" && node.name
          ? node.name
          : "Ability Score Increase",
      count,
      options,
    },
    "asi",
    "",
    data,
  );
}

function sizeGroup(step, node, data, context) {
  const sizes = array(node?.configuration?.sizes);
  if (sizes.length < 2) return null;
  return annotate(
    {
      step,
      id: node._id,
      label: typeof node.name === "string" && node.name ? node.name : "Size",
      count: 1,
      options: sizes.map((value) => ({
        value,
        label: context.labels.get(value) ?? SIZE_LABELS[value] ?? title(value),
      })),
    },
    "size",
    "",
    data,
  );
}

function itemChoiceGroup(step, node, data, context) {
  const config = node?.configuration ?? {};
  const choices = config.choices ?? {};
  const current = Array.isArray(choices)
    ? choices.find((choice) => Number(choice?.level ?? choice?.[1]) === 1)
    : (choices?.[1] ?? choices?.["1"]);
  if (!current) return null;
  const count = Number(current.count ?? 1);
  if (!Number.isInteger(count) || count < 1) return null;
  const options = expandPool(config.pool, context).filter(
    (option) =>
      !context.ownedItems.has(option.value) &&
      !context.fixedItems.has(option.value),
  );
  if (!options.length) return null;
  const type = typeof config.type === "string" ? config.type : "feature";
  return annotate(
    {
      step,
      id: node._id,
      label:
        typeof node.name === "string" && node.name
          ? node.name
          : `Choose ${type}`,
      count,
      options,
    },
    "item",
    "",
    data,
  );
}

async function resolveItemLabel(uuid, data, context) {
  if (context.itemLabels.has(uuid)) return context.itemLabels.get(uuid);
  let name = "";
  try {
    const document = await globalThis.fromUuid?.(uuid);
    if (typeof document?.name === "string") name = document.name;
  } catch {
    // A missing compendium must not prevent the remaining choices planning.
  }
  if (!name) {
    const parts = uuid.split(".");
    const itemIndex = parts.indexOf("Item");
    const collection = itemIndex > 1 ? parts.slice(1, itemIndex).join(".") : "";
    const id = parts.at(-1);
    try {
      const pack = globalThis.game?.packs?.get?.(collection);
      if (pack) {
        const document = await pack.getDocument?.(id);
        if (typeof document?.name === "string") name = document.name;
        if (!name && typeof pack.getIndex === "function") {
          const index = await pack.getIndex();
          const row =
            index?.get?.(id) ??
            [...(index?.values?.() ?? [])].find((entry) => entry?._id === id);
          if (typeof row?.name === "string") name = row.name;
        }
      }
    } catch {
      // Some offline callers provide no pack implementation.
    }
  }
  if (!name) {
    const references = array(data?.flags?.tomeshare?.references);
    name = references.find((reference) => reference?.uuid === uuid)?.name ?? "";
  }
  const label = name || "Feature";
  context.itemLabels.set(uuid, label);
  return label;
}

/** Plan the native choices which must be answered when a level-one item is applied. */
export async function planChoices(actor, sources) {
  const actorData =
    typeof actor?.toObject === "function" ? actor.toObject() : (actor ?? {});
  const context = makeContext(actorData);
  collectActor(context, actorData);
  const actorPick = actorData?.flags?.[SCOPE]?.subculture;
  const prepared = array(sources).map((source) => ({
    source,
    ...prepareSource(source, actorPick),
  }));
  for (const { data } of prepared) collectFixed(data, context);
  for (const { pick, rule } of prepared) addPickFixed(context, rule, pick);
  const groups = [];
  const seen = new Set();
  for (const { source, data, pick, rule } of prepared) {
    if (!STEPS.has(source?.step) || !isRecord(data)) continue;
    context.pick = pick;
    context.rule = rule;
    for (const node of Object.values(data?.system?.advancement ?? {})) {
      if (!node?._id || !atLevelOne(node)) continue;
      let group = null;
      if (node.type === "Trait")
        group = traitGroup(source.step, node, data, context);
      else if (node.type === "AbilityScoreImprovement")
        group = asiGroup(source.step, node, data, context);
      else if (node.type === "Size")
        group = sizeGroup(source.step, node, data, context);
      else if (node.type === "ItemChoice")
        group = itemChoiceGroup(source.step, node, data, context);
      if (!group) continue;
      const key = `${source.step}:${group.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      groups.push(group);
    }
  }
  for (const group of groups) {
    if (group.__kind !== "item") continue;
    for (const option of group.options) {
      if (!option.label || option.label === "Feature")
        option.label = await resolveItemLabel(
          option.value,
          group.__data,
          context,
        );
    }
  }
  return groups;
}

function inferredKind(group) {
  if (group.__kind) return group.__kind;
  if (
    group.options.every((option) => ABILITY_KEYS.includes(option.value)) &&
    /ability|asi/i.test(group.label)
  )
    return "asi";
  if (group.options.every((option) => option.value.startsWith("Compendium.")))
    return "item";
  if (/size/i.test(group.label)) return "size";
  return "trait";
}

/** The answer a plan must auto-supply for a subculture-covered choice, or null.
 * Native advancement still requires these answers at apply time even though the
 * Creator never asks the user twice. */
export function autoAnswer(group) {
  return Array.isArray(group?.__auto) && group.__auto.length
    ? [...group.__auto]
    : null;
}

/** Return the first validation error, or an empty string for a complete valid set. */
export function validateChoices(groups, answers) {
  if (!Array.isArray(groups)) return "Invalid choice groups.";
  if (!isRecord(answers)) return "Invalid answers.";
  const expected = new Set();
  const expectedSteps = new Set(groups.map((group) => group?.step));
  const selectedAcrossGroups = new Map();
  for (const group of groups) {
    if (
      !isRecord(group) ||
      typeof group.id !== "string" ||
      !Array.isArray(group.options)
    )
      return "Invalid choice group.";
    const key = `${group.step}:${group.id}`;
    expected.add(key);
    const what = group.label || group.id;
    const stepAnswers = answers[group.step];
    const chosen = isRecord(stepAnswers) ? stepAnswers[group.id] : undefined;
    if (!Array.isArray(chosen))
      return `${what}: make your selection — nothing was chosen yet.`;
    if (chosen.length !== group.count)
      return `${what}: choose exactly ${group.count} option(s).`;
    const allowed = new Set(group.options.map((option) => option.value));
    const local = new Set();
    const kind = inferredKind(group);
    for (const value of chosen) {
      if (typeof value !== "string" || !allowed.has(value))
        return `${what}: your selection is no longer available — choose again.`;
      if (kind !== "asi" && local.has(value))
        return `${what}: "${optionLabel(group, value)}" is already chosen — pick a different option.`;
      local.add(value);
      const acrossKey = value.includes(":") ? identity(value) : value;
      const prior = selectedAcrossGroups.get(acrossKey);
      if (prior && (kind !== "asi" || prior !== key))
        return `${what}: "${optionLabel(group, value)}" was already chosen elsewhere in this step.`;
      selectedAcrossGroups.set(acrossKey, key);
    }
  }
  for (const [step, stepAnswers] of Object.entries(answers)) {
    if (!expectedSteps.has(step)) continue;
    if (!isRecord(stepAnswers)) return `Invalid answers for ${step}.`;
    for (const id of Object.keys(stepAnswers)) {
      if (!expected.has(`${step}:${id}`))
        return `Unknown choice for ${step}/${id}.`;
    }
  }
  return "";
}

function optionLabel(group, value) {
  return (
    group.options?.find((option) => option.value === value)?.label ?? value
  );
}

/** Group keys (`step:id`) the user has not completed yet — drives the
 * red-box highlighting. Cross-group duplicates stay with validateChoices. */
export function missingGroups(groups, answers) {
  const out = [];
  for (const group of groups ?? []) {
    if (!isRecord(group) || typeof group.id !== "string") continue;
    const stepAnswers = isRecord(answers) ? answers[group.step] : undefined;
    const chosen = isRecord(stepAnswers) ? stepAnswers[group.id] : undefined;
    const filled = Array.isArray(chosen)
      ? chosen.filter((value) => typeof value === "string" && value !== "")
      : [];
    if (filled.length !== group.count) out.push(`${group.step}:${group.id}`);
  }
  return out;
}
