// Plan the choices needed to apply a level-one item without rendering its
// native advancement manager. The manager is only a source of native flows;
// this module never renders it or applies it to the actor.
const ABILITY_KEYS = ["str", "dex", "con", "int", "wis", "cha"];
const ABILITY_LABELS = {
  str: "Strength",
  dex: "Dexterity",
  con: "Constitution",
  int: "Intelligence",
  wis: "Wisdom",
  cha: "Charisma",
};
const SIZE_LABELS = {
  tiny: "Tiny",
  sm: "Small",
  med: "Medium",
  lg: "Large",
  hu: "Huge",
  gr: "Gargantuan",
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
  "art:carpenter": "Carpenter’s tools",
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

const isRecord = (value) =>
  !!value && typeof value === "object" && !Array.isArray(value);
const array = (value) => {
  if (value == null) return [];
  if (Array.isArray(value)) return value;
  if (value instanceof Set) return [...value];
  if (typeof value === "string") return [value];
  if (value instanceof Map) return [...value.values()];
  if (typeof value.values === "function") return [...value.values()];
  if (isRecord(value)) return Object.values(value);
  return [];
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
  const [kind, ...rest] = text.split(":");
  return `${kind}:${rest.at(-1)}`;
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
  if (!isRecord(data))
    return typeof data === "string" ? localized(data) : fallback;
  for (const key of ["label", "name", "fullKey", "abbreviation"]) {
    if (typeof data[key] === "string" && data[key]) return localized(data[key]);
  }
  return fallback;
};
const nodeId = (node) => node?.id ?? node?._id ?? "";
const nodeType = (node) =>
  node?.type ?? node?.constructor?.typeName ?? "unknown";
const nodeConfig = (node) => node?.configuration ?? {};
const nodeValue = (node) => node?.value ?? {};
const nodeName = (node) => (typeof node?.name === "string" && node.name) || "";

// dnd5e titles a mixed-pool Trait node "Traits" — a word that never tells a
// player what they are picking. Specific printed names survive; generic ones
// get a label derived from the pool's kinds (same rule as creator-choices.js).
const GENERIC_TRAIT_NAME = /^(bonus )?(traits?|proficienc)/i;
function traitDisplayLabel(candidates, options, mode) {
  for (const candidate of candidates) {
    if (
      typeof candidate === "string" &&
      candidate.trim() &&
      !GENERIC_TRAIT_NAME.test(candidate.trim())
    )
      return candidate.trim();
  }
  const suffix = mode === "expertise" ? " (Expertise)" : "";
  const kinds = new Set(
    options.map((option) => String(option.value).split(":")[0]),
  );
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
}

function flattenConfig(input, prefix, output, labels) {
  const walk = (node, path) => {
    if (!isRecord(node)) {
      if (typeof node === "string" && path) {
        const value = prefix ? `${prefix}:${path}` : path;
        output.set(value, localized(node));
        labels.set(value, localized(node));
      }
      return;
    }
    if (node.selectable === false) return;
    if (isRecord(node.children)) {
      for (const [key, child] of Object.entries(node.children))
        walk(child, path ? `${path}:${key}` : key);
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

function makeCatalog() {
  const config = globalThis.CONFIG?.DND5E ?? {};
  const catalogs = { skills: new Map(), tool: new Map() };
  const labels = new Map();
  const sources = [
    ["skills", config.skills, "skills"],
    ["tool", config.tools ?? config.toolProficiencies, "tool"],
  ];
  for (const [kind, input, prefix] of sources) {
    flattenConfig(input, prefix, catalogs[kind], labels);
    if (!catalogs[kind].size) {
      const fallback = kind === "skills" ? SKILL_LABELS : TOOL_LABELS;
      for (const [key, label] of Object.entries(fallback)) {
        const value = `${prefix}:${key}`;
        catalogs[kind].set(value, label);
        labels.set(value, label);
      }
      if (kind === "tool") {
        for (const key of MUSIC_TOOLS) {
          const value = `tool:music:${key}`;
          catalogs.tool.set(value, title(key));
          labels.set(value, title(key));
        }
        for (const key of GAME_TOOLS) {
          const value = `tool:game:${key}`;
          catalogs.tool.set(value, title(key));
          labels.set(value, title(key));
        }
      }
    }
  }
  // Native dnd5e exposes tool categories separately from the flat tool
  // configuration. Add the category leaves as well as the direct keys so a
  // pool such as `tool:game:*` remains a real choice in both environments.
  const addValue = (kind, value, label) => {
    if (!catalogs[kind].has(value)) catalogs[kind].set(value, label);
    if (!labels.has(value)) labels.set(value, label);
  };
  for (const [key, label] of Object.entries(SKILL_LABELS))
    addValue("skills", `skills:${key}`, label);
  for (const [key, label] of Object.entries(TOOL_LABELS))
    addValue("tool", `tool:${key}`, label);
  for (const key of MUSIC_TOOLS)
    addValue("tool", `tool:music:${key}`, title(key));
  for (const key of GAME_TOOLS)
    addValue("tool", `tool:game:${key}`, title(key));
  const toolConfig = isRecord(config.tools) ? config.tools : {};
  const toolCategories = new Set(
    Object.keys(
      isRecord(config.toolProficiencies) ? config.toolProficiencies : {},
    ),
  );
  for (const [key, value] of Object.entries(toolConfig)) {
    if (
      toolCategories.has(key) ||
      MUSIC_TOOLS.includes(key) ||
      GAME_TOOLS.includes(key)
    )
      continue;
    if (isRecord(value?.children)) continue;
    addValue("tool", `tool:art:${key}`, title(key));
  }
  for (const key of ["land", "water"])
    addValue(
      "tool",
      `tool:vehicle:${key}`,
      TOOL_LABELS[`vehicle:${key}`] ?? title(key),
    );
  for (const [key, label] of Object.entries(ABILITY_LABELS))
    if (!labels.has(key)) labels.set(key, label);
  for (const [key, label] of Object.entries(SIZE_LABELS))
    if (!labels.has(key)) labels.set(key, label);
  if (isRecord(config.abilities))
    for (const [key, data] of Object.entries(config.abilities))
      labels.set(key, labelOf(data, ABILITY_LABELS[key] ?? title(key)));
  const sizeConfig = config.actorSizes ?? config.sizes;
  if (isRecord(sizeConfig))
    for (const [key, data] of Object.entries(sizeConfig))
      labels.set(key, labelOf(data, SIZE_LABELS[key] ?? title(key)));
  return { config, catalogs, labels };
}

function expandPool(pool, catalog) {
  const result = [];
  const seen = new Set();
  const add = (value, label) => {
    if (typeof value !== "string" || !value || seen.has(value)) return;
    seen.add(value);
    result.push({
      value,
      label: label || catalog.labels.get(value) || title(leaf(value)),
    });
  };
  for (const raw of array(pool)) {
    const provided = isRecord(raw) ? raw : null;
    const value = provided ? (provided.uuid ?? provided.value) : raw;
    if (typeof value !== "string") continue;
    if (value.endsWith(":*")) {
      const prefix = value.slice(0, -1);
      const kind = value.split(":")[0];
      const matches = [...(catalog.catalogs[kind] ?? new Map()).entries()]
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, label]) => [key, label]);
      if (matches.length) for (const [key, label] of matches) add(key, label);
      else add(value, provided?.label ?? title(leaf(value)));
    } else {
      add(
        value,
        provided?.label ?? provided?.name ?? catalog.labels.get(value),
      );
    }
  }
  return result;
}

function selectOptions(choices, catalog) {
  if (!choices) return [];
  if (typeof choices.asOptions === "function")
    return choices.asOptions().map((option) => ({
      value: option.value,
      label:
        option.label ||
        catalog.labels.get(option.value) ||
        title(leaf(option.value)),
    }));
  if (typeof choices.asSet === "function")
    return [...choices.asSet()].map((value) => ({
      value,
      label: catalog.labels.get(value) || title(leaf(value)),
    }));
  if (Array.isArray(choices))
    return choices.map((option) =>
      isRecord(option)
        ? {
            value: option.value ?? option.uuid,
            label:
              option.label ??
              option.name ??
              title(leaf(option.value ?? option.uuid)),
          }
        : {
            value: option,
            label: catalog.labels.get(option) || title(leaf(option)),
          },
    );
  if (choices instanceof Map)
    return [...choices.entries()].map(([value, data]) => ({
      value,
      label: labelOf(data, catalog.labels.get(value) || title(leaf(value))),
    }));
  if (isRecord(choices))
    return Object.entries(choices).map(([value, data]) => ({
      value,
      label: labelOf(data, catalog.labels.get(value) || title(leaf(value))),
    }));
  return [];
}

function selectSize(choices) {
  if (!choices) return 0;
  if (typeof choices.asSet === "function") return choices.asSet().size;
  if (choices instanceof Map) return choices.size;
  if (Array.isArray(choices)) return choices.length;
  if (isRecord(choices)) return Object.keys(choices).length;
  return 0;
}

function actorData(actor) {
  try {
    return typeof actor?.toObject === "function"
      ? actor.toObject()
      : (actor ?? {});
  } catch {
    return actor ?? {};
  }
}

function addTraitKey(set, kind, value) {
  if (typeof value !== "string" || !value) return;
  const key =
    value.includes(":") && value.startsWith(`${kind}:`)
      ? value
      : `${kind}:${value}`;
  set.add(key);
  set.add(identity(key));
}

function collectActorTraits(actor, data, set) {
  const current = actorData(actor);
  const system = current?.system ?? {};
  for (const [kind, field] of [
    ["skills", "skills"],
    ["tool", "tools"],
  ]) {
    for (const [key, value] of Object.entries(system[field] ?? {})) {
      const level =
        typeof value === "number" ? value : Number(value?.value ?? 0);
      if (level > 0) addTraitKey(set, kind, key);
    }
  }
  for (const [field, kind] of [
    ["weaponProf", "weapon"],
    ["armorProf", "armor"],
  ]) {
    for (const value of array(system.traits?.[field]?.value))
      addTraitKey(set, kind, value);
  }
  for (const value of array(system.traits?.saves?.value))
    addTraitKey(set, "saves", value);
  for (const item of array(current?.items)) {
    for (const node of array(item?.system?.advancement)) {
      for (const value of array(nodeConfig(node).grants)) {
        const kind = String(value).split(":")[0];
        addTraitKey(set, kind, value);
      }
      for (const value of array(nodeValue(node).chosen)) {
        const kind = String(value).split(":")[0];
        addTraitKey(set, kind, value);
      }
    }
  }
  // The source item is present on the native clone, but not necessarily on
  // the caller's actor. Include its fixed grants as well.
  for (const step of rawSteps(data)) {
    const node = step.flow.advancement;
    if (levelOf(step, node) > 1) continue;
    for (const value of array(nodeConfig(node).grants)) {
      const kind = String(value).split(":")[0];
      addTraitKey(set, kind, value);
    }
    for (const value of array(nodeValue(node).chosen)) {
      const kind = String(value).split(":")[0];
      addTraitKey(set, kind, value);
    }
  }
}

function rawSteps(data) {
  const steps = [];
  for (const node of array(data?.system?.advancement)) {
    const config = nodeConfig(node);
    let levels = array(node.levels).map(Number).filter(Number.isFinite);
    if (nodeType(node) === "ItemChoice" && config.choices) {
      if (Array.isArray(config.choices))
        levels = config.choices
          .map((choice) => Number(choice?.level ?? choice?.[1] ?? choice?.[0]))
          .filter(Number.isFinite);
      else if (config.choices instanceof Map)
        levels = [...config.choices.keys()].map(Number).filter(Number.isFinite);
      else if (isRecord(config.choices))
        levels = Object.keys(config.choices)
          .map(Number)
          .filter(Number.isFinite);
    }
    if (!levels.length) levels = [Number(node.level ?? 0)];
    for (const level of [...new Set(levels)])
      steps.push({ type: "forward", flow: { advancement: node, level } });
  }
  return steps;
}

function stepsFor(actor, data) {
  const Manager =
    globalThis.dnd5e?.applications?.advancement?.AdvancementManager;
  if (typeof Manager?.forNewItem !== "function") return rawSteps(data);
  const manager = Manager.forNewItem(actor, data, {
    automaticApplication: true,
  });
  if (Array.isArray(manager?.steps)) return manager.steps;
  return rawSteps(data);
}

function levelOf(step, node) {
  const value = Number(
    step?.flow?.level ?? node?.level ?? node?.levels?.[0] ?? 0,
  );
  return Number.isFinite(value) ? value : 0;
}

function rawTrait(step, node, catalog, owned) {
  const config = nodeConfig(node);
  const choices = array(config.choices).filter(
    (choice) => Number(choice?.count) > 0,
  );
  if (!choices.length) return null;
  const chosen = new Set(array(nodeValue(node).chosen).map(identity));
  const available = [];
  let count = 0;
  for (const choice of choices) {
    const pool = expandPool(choice.pool, catalog).filter((option) => {
      const key = identity(option.value);
      return !owned.has(option.value) && !owned.has(key) && !chosen.has(key);
    });
    if (pool.length < 2) continue;
    count += Number(choice.count);
    for (const option of pool)
      if (!available.some((existing) => existing.value === option.value))
        available.push(option);
  }
  if (!count || !available.length) return null;
  return {
    id: nodeId(node),
    type: "Trait",
    label: traitDisplayLabel(
      [nodeName(node)],
      available,
      nodeConfig(node).mode,
    ),
    count,
    options: available,
  };
}

async function nativeTrait(step, node, catalog, owned) {
  const advancement = step?.flow?.advancement ?? node;
  const available = await advancement.availableChoices();
  if (!available) return null;
  let options = selectOptions(available.choices, catalog);
  if (!options.length) return null;
  let count = 0;
  if (typeof advancement.unfulfilledChoices === "function") {
    const unfulfilled = await advancement.unfulfilledChoices();
    count = array(unfulfilled?.available).filter(
      (slot) => slot?.type === "choice" && selectSize(slot?.choices) > 1,
    ).length;
  } else {
    count = array(nodeConfig(advancement).choices).reduce((sum, choice) => {
      const pool = expandPool(choice?.pool, catalog).filter(
        (option) =>
          !owned.has(option.value) && !owned.has(identity(option.value)),
      );
      return sum + (pool.length > 1 ? Number(choice?.count ?? 0) : 0);
    }, 0);
  }
  if (!count) return null;
  options = options.filter(
    (option) => !owned.has(option.value) && !owned.has(identity(option.value)),
  );
  if (!options.length) return null;
  return {
    id: nodeId(advancement),
    type: "Trait",
    label: traitDisplayLabel(
      [nodeName(advancement), available.label],
      options,
      nodeConfig(advancement).mode,
    ),
    count,
    options,
  };
}

function planAbility(step, node, catalog) {
  const advancement = step?.flow?.advancement ?? node;
  const config = nodeConfig(advancement);
  const points = Number(config.points ?? 0);
  if (!Number.isInteger(points) || points < 1) return null;
  const assigned = nodeValue(advancement).assignments ?? {};
  const used = array(assigned).reduce(
    (sum, value) => sum + Number(value ?? 0),
    0,
  );
  const count = Math.max(0, points - used);
  if (!count) return null;
  const locked = new Set(array(config.locked));
  const configured = isRecord(catalog.config.abilities)
    ? Object.keys(catalog.config.abilities)
    : ABILITY_KEYS;
  const options = configured
    .filter((key) => {
      if (locked.has(key)) return false;
      try {
        return advancement.canImprove?.(key) !== false;
      } catch {
        return true;
      }
    })
    .map((key) => ({
      value: key,
      label: catalog.labels.get(key) ?? ABILITY_LABELS[key] ?? title(key),
    }));
  if (!options.length) return null;
  return {
    id: nodeId(advancement),
    type: "AbilityScoreImprovement",
    label: nodeName(advancement) || "Ability Score Increase",
    count,
    options,
  };
}

function planSize(step, node, catalog) {
  const advancement = step?.flow?.advancement ?? node;
  if (nodeValue(advancement).size) return null;
  const sizes = [
    ...new Set(
      array(nodeConfig(advancement).sizes)
        .map((value) => (typeof value === "string" ? value : value?.value))
        .filter((value) => typeof value === "string" && value),
    ),
  ];
  if (sizes.length < 2) return null;
  return {
    id: nodeId(advancement),
    type: "Size",
    label: nodeName(advancement) || "Size",
    count: 1,
    options: sizes.map((value) => ({
      value,
      label: catalog.labels.get(value) ?? SIZE_LABELS[value] ?? title(value),
    })),
  };
}

function choiceAtLevel(choices, level) {
  if (Array.isArray(choices)) {
    const direct = choices.find(
      (choice) => Number(choice?.level ?? choice?.[1] ?? choice?.[0]) === level,
    );
    if (direct) return direct;
    // Some raw callers use a one-element array for the level-one choice.
    if (level === 0 && choices.length === 1) return choices[0];
    return null;
  }
  if (choices instanceof Map)
    return choices.get(level) ?? choices.get(String(level)) ?? null;
  if (!isRecord(choices)) return null;
  return choices[level] ?? choices[String(level)] ?? null;
}

async function itemLabel(uuid, data, fallback = "") {
  let name = "";
  try {
    const document = await globalThis.fromUuid?.(uuid);
    if (typeof document?.name === "string") name = document.name;
  } catch {
    // Offline planners can still use the source's reference labels.
  }
  if (!name) {
    const parts = String(uuid).split(".");
    const itemIndex = parts.indexOf("Item");
    const collection = itemIndex > 1 ? parts.slice(1, itemIndex).join(".") : "";
    const id = parts.at(-1);
    try {
      const pack = globalThis.game?.packs?.get?.(collection);
      const document = await pack?.getDocument?.(id);
      if (typeof document?.name === "string") name = document.name;
      if (!name && typeof pack?.getIndex === "function") {
        const index = await pack.getIndex();
        const entry =
          index?.get?.(id) ??
          [...(index?.values?.() ?? [])].find((row) => row?._id === id);
        if (typeof entry?.name === "string") name = entry.name;
      }
    } catch {
      // Missing packs are expected in the pure Node audit.
    }
  }
  if (!name) {
    const references = array(data?.flags?.tomeshare?.references);
    name =
      references.find(
        (reference) =>
          (reference?.uuid ?? reference?.target) === uuid &&
          typeof reference?.name === "string",
      )?.name ?? "";
  }
  return name || fallback || "Feature";
}

async function planItemChoice(step, node, catalog, data) {
  const advancement = step?.flow?.advancement ?? node;
  const config = nodeConfig(advancement);
  const level = levelOf(step, node);
  let current = choiceAtLevel(config.choices, level);
  // Raw level-zero items occasionally encode the first choice under level 1.
  if (!current && level === 0) current = choiceAtLevel(config.choices, 1);
  const count = Number(current?.count ?? 0);
  if (!Number.isInteger(count) || count < 1) return null;
  const addedByLevel = nodeValue(advancement).added;
  const added =
    addedByLevel instanceof Map
      ? (addedByLevel.get(level) ?? addedByLevel.get(String(level)) ?? {})
      : (addedByLevel?.[level] ?? addedByLevel?.[String(level)] ?? {});
  const already = array(added).length;
  const remaining = Math.max(0, count - already);
  if (!remaining) return null;
  const options = expandPool(config.pool, catalog);
  if (!options.length) return null;
  for (const option of options)
    option.label = await itemLabel(option.value, data, option.label);
  const type = typeof config.type === "string" ? config.type : "feature";
  return {
    id: nodeId(advancement),
    type: "ItemChoice",
    label: nodeName(advancement) || `Choose ${type}`,
    count: remaining,
    options,
  };
}

async function planTrait(step, node, catalog, owned) {
  const advancement = step?.flow?.advancement ?? node;
  if (typeof advancement?.availableChoices === "function") {
    try {
      return await nativeTrait(step, node, catalog, owned);
    } catch {
      // A malformed native flow should not hide the source's explicit choices.
    }
  }
  return rawTrait(step, node, catalog, owned);
}

function stylePool(row, data) {
  const entry = row?.entry ?? data?.flags?.tomeshare?.entryId;
  const candidates = [
    data?.flags?.tomeshare?.creatorStyles,
    row?.flags?.tomeshare?.creatorStyles,
    row?.creatorStyles,
  ];
  for (let pool of candidates) {
    if (pool instanceof Map) {
      const match = entry ? pool.get(entry) : undefined;
      pool = match ?? (pool.size === 1 ? pool.values().next().value : null);
    } else if (
      isRecord(pool) &&
      !Array.isArray(pool.options) &&
      entry &&
      isRecord(pool[entry])
    ) {
      pool = pool[entry];
    }
    if (pool) return pool;
  }
  return null;
}

function planStyle(actor, row, data, answers) {
  const pool = stylePool(row, data);
  if (!pool) return null;
  const level = Number(pool.level ?? 1);
  if (Number.isFinite(level) && level > 1) return null;
  if (
    !Array.isArray(pool.options) ||
    !pool.options.length ||
    pool.options.some(
      (option) =>
        typeof option?.key !== "string" ||
        !option.key ||
        typeof option?.text !== "string" ||
        !option.text.trim(),
    ) ||
    new Set(pool.options.map((option) => option.key)).size !==
      pool.options.length
  )
    throw new Error("Unsupported creator style options.");
  const supplied =
    answerFor(answers, "creatorStylePick", "style") ??
    row?.creatorStylePick ??
    row?.answers?.creatorStylePick ??
    data?.flags?.tomeshare?.creatorStylePick ??
    row?.flags?.tomeshare?.creatorStylePick;
  if (supplied) return null;
  const current = actorData(actor);
  const used = new Set();
  const items = Array.isArray(current?.items)
    ? current.items
    : [...(current?.items?.values?.() ?? [])];
  for (const item of items) {
    const key = item?.flags?.tomeshare?.style?.key;
    if (typeof key === "string") used.add(key);
    const match = /^Fighting Style:\s*(.+)$/i.exec(item?.name ?? "");
    if (match) used.add(match[1].toLowerCase());
  }
  const styleOptions = pool.options
    .filter((option) => !used.has(option.key))
    .map(({ key, text }) => ({ key, text }));
  if (!styleOptions.length) return null;
  return {
    id: "creatorStylePick",
    type: "style",
    label: "Fighting Style",
    count: 1,
    options: styleOptions.map(({ key, text }) => ({
      value: key,
      label: title(key),
      key,
      text,
    })),
    styleOptions,
  };
}

async function automaticApplication(step, node, type) {
  // Size's native 6.x automatic value compares a Set to a number and can
  // incorrectly report a multi-size choice as automatic. ItemChoice always
  // requires a selection, so both are planned explicitly here.
  if (type === "Size" || type === "ItemChoice") return false;
  const flow = step?.flow;
  if (typeof flow?.getAutomaticApplicationValue === "function") {
    try {
      const value = await flow.getAutomaticApplicationValue();
      if (value !== false && value != null) return true;
    } catch {
      // Fall through to the advancement's own automatic value or raw data.
    }
  }
  if (typeof node?.automaticApplicationValue === "function") {
    try {
      const value = await node.automaticApplicationValue(levelOf(step, node));
      if (value !== false && value != null) return true;
    } catch {
      // A partial offline actor is not enough to evaluate every native flow.
    }
  }
  return false;
}

function answerFor(answers, id, type) {
  if (!isRecord(answers)) return undefined;
  if (id && Object.hasOwn(answers, id)) return answers[id];
  if (isRecord(answers[type]) && id && Object.hasOwn(answers[type], id))
    return answers[type][id];
  for (const nested of Object.values(answers)) {
    if (isRecord(nested) && id && Object.hasOwn(nested, id)) return nested[id];
  }
  return undefined;
}

function hasAnswer(value) {
  if (value == null || value === false || value === "") return false;
  if (Array.isArray(value)) return value.length > 0;
  if (isRecord(value)) return Object.keys(value).length > 0;
  return true;
}

/** Return the outstanding level-one background choices for silent application. */
export async function planBackground(actor, row, sourceData, answers) {
  const data =
    typeof sourceData?.toObject === "function"
      ? sourceData.toObject()
      : sourceData;
  if (!isRecord(data))
    throw new TypeError("A background source item is required.");
  const suppliedAnswers = answers ?? row?.answers ?? row?.choiceAnswers ?? {};
  const catalog = makeCatalog();
  const owned = new Set();
  collectActorTraits(actor, data, owned);
  const choices = [];
  for (const step of stepsFor(actor, data)) {
    const node = step?.flow?.advancement;
    if (!node || (step?.type && step.type !== "forward")) continue;
    if (levelOf(step, node) > 1) continue;
    const type = nodeType(node);
    if (type === "HitPoints") continue;
    if (hasAnswer(answerFor(suppliedAnswers, nodeId(node), type))) continue;
    if (await automaticApplication(step, node, type)) continue;
    let choice = null;
    if (type === "Trait") choice = await planTrait(step, node, catalog, owned);
    else if (type === "AbilityScoreImprovement")
      choice = planAbility(step, node, catalog);
    else if (type === "Size") choice = planSize(step, node, catalog);
    else if (type === "ItemChoice")
      choice = await planItemChoice(step, node, catalog, data);
    else
      throw new Error(
        `Unsupported background advancement type ${type} at ${nodeId(node) || "unknown"}.`,
      );
    if (choice) choices.push(choice);
  }
  const style = planStyle(actor, row, data, suppliedAnswers);
  if (style) choices.push(style);
  return choices;
}
