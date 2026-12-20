import type { ContentEntry } from "@tomeshare/schema";
import { formatCitation, MAPPER_VERSION, type DocumentPayload } from "./map.js";
import { blocksToHtml } from "./render.js";

const traits: Record<string, Record<string, string>> = {
  armor: {
    light: "armor:lgt",
    medium: "armor:med",
    heavy: "armor:hvy",
    shields: "armor:shl",
  },
  weapons: { simple: "weapon:sim", martial: "weapon:mar" },
  saves: {
    strength: "saves:str",
    dexterity: "saves:dex",
    constitution: "saves:con",
    intelligence: "saves:int",
    wisdom: "saves:wis",
    charisma: "saves:cha",
  },
  skills: {
    acrobatics: "skills:acr",
    "animal handling": "skills:ani",
    arcana: "skills:arc",
    athletics: "skills:ath",
    deception: "skills:dec",
    history: "skills:his",
    insight: "skills:ins",
    intimidation: "skills:itm",
    investigation: "skills:inv",
    medicine: "skills:med",
    nature: "skills:nat",
    perception: "skills:prc",
    performance: "skills:prf",
    persuasion: "skills:per",
    religion: "skills:rel",
    "sleight of hand": "skills:slt",
    stealth: "skills:ste",
    survival: "skills:sur",
    // Cross-system translation from the book's skill list to the nearest
    // dnd5e analogue (documented decisions; Riddle and Travel have no
    // defensible analogue and are intentionally absent).
    explore: "skills:inv",
    "old lore": "skills:his",
    hunting: "skills:sur",
  },
  tools: {
    "smith's tools": "tool:art:smith",
    "mason's tools": "tool:art:mason",
    "jeweller's tools": "tool:art:jeweler",
    "jeweler's tools": "tool:art:jeweler",
    "brewer's supplies": "tool:art:brewer",
    "calligrapher's supplies": "tool:art:calligrapher",
    "carpenter's tools": "tool:art:carpenter",
    "cobbler's tools": "tool:art:cobbler",
    "leatherworker's tools": "tool:art:leatherworker",
    "weaver's tools": "tool:art:weaver",
    "cook's utensils": "tool:art:cook",
    "herbalism kit": "tool:art:herb",
  },
};
/** dnd5e validates advancement node _ids as 16-char alphanumerics; derive
them deterministically so re-imports produce identical documents. */
export function advancementNodeId(seed: string, key: string): string {
  const h = [0x811c9dc5, 0x1000193, 0x811c9dc7, 0x01000193];
  const s = `${seed}|${key}`;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    for (let k = 0; k < 4; k++) {
      h[k] = (((h[k] as number) ^ c) * 0x01000193) >>> 0;
      h[k] =
        (((h[k] as number) << (k + 3)) | ((h[k] as number) >>> (29 - k))) >>> 0;
    }
  }
  return h
    .map((x) => (x >>> 0).toString(36).padStart(7, "0").slice(-4))
    .join("")
    .slice(0, 16);
}

export function resolve(category: string, name: unknown) {
  if (typeof name !== "string" || !Object.hasOwn(traits, category)) return;
  let key = name.trim().toLowerCase().replace(/’/g, "'").replace(/\.$/, "");
  if (category === "armor") key = key.replace(/ armou?r$/, "");
  if (category === "weapons") key = key.replace(/ weapons$/, "");
  const table = traits[category]!;
  return Object.hasOwn(table, key) ? table[key] : undefined;
}
function validLevel(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 20;
}
function item(id: string, sort: number) {
  return { uuid: `Compendium.world.TOMESHAREPACK.Item.${id}`, sort };
}
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function mapProgression(
  entry: ContentEntry,
  bundleId: string,
): DocumentPayload | null {
  if (entry.kind !== "class" && entry.kind !== "subclass") return null;
  const fields = new Map<string, unknown>();
  if (entry.automation.enabled)
    for (const field of entry.automation.payload) {
      if (record(field) && typeof field.key === "string")
        fields.set(field.key, field.value);
    }
  const manual = new Set<string>();
  const advancement: Record<string, unknown> = {};
  function add(
    type: string,
    configuration: Record<string, unknown>,
    level?: number,
  ) {
    const _id = `tsProgress${String(Object.keys(advancement).length).padStart(6, "0")}`;
    advancement[_id] = {
      _id,
      type,
      configuration,
      value: {},
      ...(type === "Trait" ? { classRestriction: "primary" } : {}),
      ...(level === undefined ? {} : { level }),
    };
  }
  const source = formatCitation(entry.provenance);
  const system: Record<string, unknown> = {
    identifier: entry.id,
    description: { value: blocksToHtml(entry.body) },
    source: { custom: source },
    advancement,
  };
  if (entry.kind === "subclass") system.classIdentifier = entry.classRef;
  else {
    const die = fields.get("hitDie");
    if (typeof die !== "string" || !/^d(?:6|8|10|12)$/.test(die)) return null;
    // The printed progression table's top level is the class's level cap.
    const printedMaxLevel = fields.get("maxLevel");
    system.levels =
      typeof printedMaxLevel === "number" && validLevel(printedMaxLevel)
        ? printedMaxLevel
        : 1;
    system.hd = { denomination: die, spent: 0 };
    add("HitPoints", {});
    const fixed = fields.get("proficiencies");
    if (record(fixed))
      for (const [category, names] of Object.entries(fixed)) {
        if (!Array.isArray(names)) continue;
        const grants = new Set<string>();
        for (const name of names) {
          const key = resolve(category, name);
          if (key) grants.add(key);
          else manual.add(category);
        }
        if (grants.size) add("Trait", { grants: [...grants] }, 1);
      }
    const choices = fields.get("choices");
    if (Array.isArray(choices))
      for (const choice of choices) {
        if (
          !record(choice) ||
          typeof choice.source !== "string" ||
          !Array.isArray(choice.options)
        )
          continue;
        const { min, max, source, options } = choice;
        // ItemChoice requires resolved feature IDs, never names or subclass options.
        if (source === "Features") {
          const { targets, level } = choice;
          if (
            validLevel(level) &&
            Array.isArray(targets) &&
            targets.length === options.length &&
            targets.every(
              (id) => typeof id === "string" && /^[0-9a-f]{16}$/.test(id),
            ) &&
            new Set(targets).size === targets.length &&
            typeof min === "number" &&
            Number.isInteger(min) &&
            min === max &&
            min > 0 &&
            min <= targets.length
          ) {
            add("ItemChoice", {
              type: "feat",
              allowDrops: false,
              pool: targets.map(item),
              choices: { [level]: { count: min, replacement: false } },
            });
          } else manual.add(source);
          continue;
        }
        const pool = [
          ...new Set(
            options.map((name) => resolve(source.toLowerCase(), name)),
          ),
        ];
        if (
          typeof min !== "number" ||
          !Number.isInteger(min) ||
          min < 1 ||
          min !== max ||
          min > pool.length ||
          pool.includes(undefined)
        ) {
          manual.add(source);
          continue;
        }
        add("Trait", { choices: [{ count: min, pool }] }, 1);
      }
    const level = fields.get("subclassLevel");
    if (entry.subclassOptions.length && validLevel(level))
      add("Subclass", {}, level);
  }
  const grants = new Map<number, string[]>();
  const seen = new Set<string>();
  for (const { role, target, note } of entry.links) {
    const level = Number(note);
    if (
      role !== "grants-feature" ||
      !target ||
      !validLevel(level) ||
      note !== String(level) ||
      seen.has(target)
    )
      continue;
    seen.add(target);
    const ids = grants.get(level) ?? [];
    ids.push(target);
    grants.set(level, ids);
  }
  for (const [level, ids] of grants)
    add(
      "ItemGrant",
      {
        items: ids.map((id, sort) => ({ ...item(id, sort), optional: false })),
      },
      level,
    );
  return {
    documentType: "Item",
    data: {
      name: entry.name,
      type: entry.kind,
      system,
      flags: {
        tomeshare: {
          entryId: `${entry.id}:native`,
          bundleId,
          schemaVersion: 1,
          mapperVersion: MAPPER_VERSION,
          provenance: entry.provenance,
          source,
          structured: { parentId: entry.id, manual: [...manual] },
        },
      },
    },
  };
}
