import { mapBackgroundEntry } from "./backgrounds.js";
import { mapProgression, normalizeProficiencyName } from "./progression.js";
/**
 * Map validated intermediate-schema entries to native Foundry v14 + dnd5e 6.x
 * document payloads. Output is plain JSON — the module app owns every Foundry
 * API call. Payload shapes verified live in P05 probes against dnd5e 6.1.2
 * (feat: system.description/requirements/source/type; journal pages[].text).
 */
import type { Block, ContentEntry, Provenance } from "@tomeshare/schema";
import { sanitizeHtml } from "./html.js";
import { adversaryAttackItems } from "./adversary-attacks.js";
import { mapCulture } from "./culture.js";
import { mapEquipmentEntry } from "./equipment.js";
import { blocksToHtml } from "./render.js";
import { advancementNodeId } from "./progression.js";

/** Flag namespace carrying round-trip identity inside Foundry documents. */
export const FLAG_KEY = "tomeshare" as const;

/**
 * Bump whenever the mapper's OUTPUT for unchanged source entries can change
 * (new mappings, table fixes, node shapes). Imported documents stamped with
 * an older value are refreshed on the next import even when their source
 * hash is unchanged — otherwise mapper fixes could never land.
 */
export const MAPPER_VERSION = "1.26";

export type TomeshareFlags = {
  references?: ContentEntry["links"];
  contentHash?: string;
  baselineHash?: string | null;
  schemaVersion: number;
  mapperVersion?: string;
  entryId: string;
  bundleId: string;
  provenance: Provenance;
  source: string;
  // P06 structured round-trip data (optional; present for complex kinds).
  features?: string[];
  relationships?: unknown[];
  skillProficiencies?: string[];
  toolProficiencies?: string[];
  structured?: Record<string, unknown>;
  // P34: pack-local folder chain for journal hierarchy (stream.js creates
  // the compendium folders before writing the document).
  folderPath?: string[];
};

export type DocumentPayload = {
  documentType: "Item" | "JournalEntry" | "RollTable" | "Actor";
  data: Record<string, unknown>;
};

export function formatCitation(provenance: Provenance): string {
  const title = provenance.book.title ?? "source book";
  const pages = provenance.pages
    .map((p) =>
      p.end && p.end !== p.start ? `${p.start}–${p.end}` : `${p.start}`,
    )
    .join(", ");
  return `${title}, pp. ${pages}`;
}

function commonFlags(entry: ContentEntry, bundleId: string) {
  const flags: TomeshareFlags = {
    schemaVersion: 1,
    mapperVersion: MAPPER_VERSION,
    entryId: entry.id,
    bundleId,
    provenance: entry.provenance,
    source: formatCitation(entry.provenance),
  };
  return { [FLAG_KEY]: flags };
}

/** Map one entry; null = kind not supported by this adapter version. */
export interface MapOptions {
  /** Normalized printed skill name → live CONFIG.DND5E.skills key. Supplied
   * by the importer from the running system config; without it, printed
   * skill-proficiency choices stay as prose (no advancement is emitted). */
  skillKeys?: Record<string, string>;
  /** Normalized printed tool name → live CONFIG.DND5E.tools key. */
  toolKeys?: Record<string, string>;
}

export function mapEntry(
  entry: ContentEntry,
  bundleId: string,
  options: MapOptions = {},
): DocumentPayload | null {
  const flags = commonFlags(entry, bundleId);
  const html = blocksToHtml(entry.body);
  switch (entry.kind) {
    case "feature": {
      const advancement = featureAdvancements(
        entry.body,
        entry.id,
        options.skillKeys,
      );
      return {
        documentType: "Item",
        data: {
          name: entry.name,
          type: "feat",
          system: {
            description: { value: html },
            requirements: "",
            source: { custom: formatCitation(entry.provenance) },
            type: { value: "general" },
            ...(advancement.length ? { advancement } : {}),
          },
          flags,
        },
      };
    }
    case "journal": {
      const page = entry.provenance.pages[0]!.start;
      flags[FLAG_KEY].references = entry.links.filter(
        (l) => l.role === "reference" || l.role === "optional",
      );
      // P34: a profile-declared pack-local folder chain, carried in flags so
      // stream.js can materialize the folders before writing the document.
      if (entry.folderPath?.length)
        flags[FLAG_KEY].folderPath = entry.folderPath;
      return {
        documentType: "JournalEntry",
        data: {
          name: entry.name,
          sort: page * 100000,
          pages: splitJournalPages(entry, html),
          flags,
        },
      };
    }
    case "species":
    case "class":
    case "subclass":
      // Prose-only representation for not-yet-mechanical kinds.
      return {
        documentType: "JournalEntry",
        data: {
          name: entry.name,
          pages: [{ name: entry.name, text: { content: html } }],
          flags,
        },
      };
    case "background":
      return mapBackground(entry, bundleId, flags);
    case "table":
      return mapTable(entry, bundleId, flags);
    case "adversary":
      return mapAdversary(entry, bundleId, flags);
  }
  return null;
}

/* ----------------------------- P06 complex kinds ---------------------------- */

/**
 * Journal page materialization. Default (all existing books): exactly one
 * page — entry id, printed page header — byte-identical to before P34.
 * With entry.splitPages (P34 Trials of Saruman): the level-2 body headings
 * become separate sidebar pages; the intro stays the first page.
 */
function splitJournalPages(entry: ContentEntry, html: string): unknown[] {
  if (!entry.splitPages) {
    const page = entry.provenance.pages[0]!.start;
    return [
      {
        _id: entry.id,
        name: entry.name,
        text: { content: `<h2 id="page-${page}">Page ${page}</h2>${html}` },
      },
    ];
  }
  const groups: { name: string; blocks: Block[] }[] = [
    { name: entry.name, blocks: [] },
  ];
  for (const b of entry.body) {
    if (b.type === "heading" && b.level === 2)
      groups.push({ name: b.text.replace(/<[^>]+>/g, "").trim(), blocks: [b] });
    else groups[groups.length - 1]!.blocks.push(b);
  }
  // An entry whose first block is an H2 has no intro: do not ship a blank
  // title page — the first real section becomes page 0 and keeps the _id.
  if (groups[0]!.blocks.length === 0) groups.shift();
  return groups.map((g, i) => ({
    ...(i === 0 ? { _id: entry.id } : {}),
    name: g.name,
    text: { content: blocksToHtml(g.blocks) },
  }));
}

const ASI_ABILITIES: Record<string, string> = {
  strength: "str",
  dexterity: "dex",
  constitution: "con",
  intelligence: "int",
  wisdom: "wis",
  charisma: "cha",
};

/** Deterministic alphanumeric advancement _id (Foundry id alphabet). */
function advancementId(...parts: string[]): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (const s of parts)
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ (c + 0x9e37), 0x01000193) >>> 0;
    }
  let out = "";
  // Foundry document ids: exactly 16 alphanumeric characters.
  for (const seed of [h1, h2]) {
    let v = seed >>> 0;
    for (let i = 0; i < 8; i++) {
      out += "0123456789abcdef"[v & 0xf];
      v >>>= 4;
    }
  }
  return out;
}

/**
 * dnd5e 6.x ability-score-increase advancements parsed from printed effect
 * bullets ("Increase your Wisdom score by 1, to a maximum of 20."). A single
 * named ability becomes a deterministic `fixed` increase; an "A or B" choice
 * becomes `points` with every other ability `locked` — the same encoding the
 * official 2024 backgrounds use. Anything unrecognised yields no advancement;
 * the printed text always remains in the description either way.
 */
const SKILL_COUNTS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
};

/** Lower-case, strip punctuation/lead articles, collapse spaces. */
function normSkillName(s: string): string {
  return s
    .toLowerCase()
    .replace(/[.,;:]/g, "")
    .replace(/^(?:the|a|an)\s+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** "You gain proficiency in one of the following skills of your choice:
 * Explore, Hunting, or Travel." → { count, names }. */
function parseSkillChoice(
  text: string,
): { count: number; names: string[] } | null {
  const m =
    /proficiency in (one|two|three|four) of the following skills of your choice:\s*(.+)/i.exec(
      text,
    );
  if (!m) return null;
  const count = SKILL_COUNTS[m[1]!.toLowerCase()];
  if (!count) return null;
  const list = m[2]!
    .split(/\.\s|\.$/)[0]!
    .replace(/\s*\(([^)]*)\)\s*$/, "")
    .trim();
  const names = list
    .split(/,|\bor\b|\band\b/i)
    .map(normSkillName)
    .filter(Boolean);
  if (!names.length || new Set(names).size < names.length) return null;
  return { count, names };
}

function featureAdvancements(
  body: Block[],
  entryId: string,
  skillKeys?: Record<string, string>,
): unknown[] {
  const out: unknown[] = [];
  for (const block of body) {
    if (block.type !== "list") continue;
    for (const item of block.items ?? []) {
      const m = /^Increase your ([A-Za-z ]+?) score by (\d+)/.exec(
        item.text.trim(),
      );
      if (m) {
        const names = m[1]!.toLowerCase().split(/\s+or\s+/);
        const keys = [...new Set(names.map((n) => ASI_ABILITIES[n]))];
        const points = Number(m[2]);
        if (
          !points ||
          keys.some((k): k is undefined => !k) ||
          keys.length === 6 ||
          !/maximum of 20/.test(item.text)
        )
          continue;
        const fixed = Object.fromEntries(
          Object.values(ASI_ABILITIES).map((k) => [
            k,
            keys.length === 1 && keys[0] === k ? points : 0,
          ]),
        );
        const locked = Object.values(ASI_ABILITIES).filter(
          (k) => !(keys as string[]).includes(k),
        );
        const single = keys.length === 1;
        out.push({
          _id: advancementId(entryId, item.text),
          type: "AbilityScoreImprovement",
          level: 0,
          configuration: {
            points: single ? 0 : points,
            cap: points,
            fixed,
            locked: single ? [] : locked,
          },
          value: {},
          name: "",
          hint: "",
        });
      } else if (skillKeys) {
        const choice = parseSkillChoice(item.text.trim());
        if (!choice) continue;
        const pool = choice.names.map((n) => skillKeys[n]);
        // Only emit when EVERY printed option resolves to a live skill;
        // a silently narrowed pool would change the printed rules.
        if (pool.some((k) => !k)) continue;
        out.push({
          _id: advancementId(entryId, item.text),
          type: "Trait",
          level: 0,
          configuration: {
            allowReplacements: false,
            choices: [
              {
                count: choice.count,
                pool: (pool as string[]).map((k) => `skills:${k}`),
              },
            ],
            grants: [],
            mode: "default",
          },
          value: {},
          name: "",
          hint: "",
        });
      }
    }
  }
  return out;
}

type BackgroundEntryT = Extract<ContentEntry, { kind: "background" }>;
type AdversaryEntryT = Extract<ContentEntry, { kind: "adversary" }>;

/** Heroic cultures arrive as backgrounds; features/relationships from
 * DL-010 are rendered as readable sections AND kept structured in flags.
 * Mechanical advancement entries are deferred (documented P06 limitation). */
function mapBackground(
  entry: BackgroundEntryT,
  bundleId: string,
  baseFlags: Record<string, unknown>,
): DocumentPayload {
  const extra: Block[] = [];
  const profs: string[] = [];
  if (entry.skillProficiencies.length)
    profs.push(`Skills: ${entry.skillProficiencies.join(", ")}.`);
  if (entry.toolProficiencies.length)
    profs.push(`Tools: ${entry.toolProficiencies.join(", ")}.`);
  if (profs.length)
    extra.push({
      type: "definition",
      term: "Proficiencies",
      text: profs.join(" "),
    });
  for (const rel of entry.relationships) {
    if (rel.type === "feature")
      extra.push({
        type: "definition",
        term: rel.name,
        text: rel.note ?? "Cultural feature.",
      });
  }
  const suggested = entry.relationships.filter((r) => r.type === "background");
  if (suggested.length)
    extra.push({
      type: "definition",
      term: "Suggested Backgrounds",
      text: suggested.map((r) => r.name).join(", "),
    });
  const other = entry.relationships.filter(
    (r) => r.type !== "feature" && r.type !== "background",
  );
  if (other.length)
    extra.push({
      type: "definition",
      term: "Relationships",
      text: other.map((r) => `${r.name} (${r.type})`).join(", "),
    });

  const flags = Object.values(baseFlags)[0] as TomeshareFlags;
  flags.features = entry.features;
  flags.relationships = entry.relationships;
  flags.skillProficiencies = entry.skillProficiencies;
  flags.toolProficiencies = entry.toolProficiencies;
  void bundleId;

  return {
    documentType: "JournalEntry",
    data: {
      name: entry.name,
      pages: [
        {
          name: entry.name,
          text: { content: blocksToHtml([...entry.body, ...extra]) },
        },
      ],
      flags: baseFlags,
    },
  };
}

const ABILITY_KEYS = ["str", "dex", "con", "int", "wis", "cha"];
const modOf = (v: number): number => Math.floor((v - 10) / 2);
const leadingNum = (s: string | undefined): number | undefined => {
  if (!s) return undefined;
  const m = /^(\d+(?:\.\d+)?)(?:\s*[/⁄]\s*(\d+))?/.exec(
    s.trim().normalize("NFKC"),
  );
  if (!m) return undefined;
  const value = Number(m[1]) / Number(m[2] ?? 1);
  return Number.isFinite(value) ? value : undefined;
};

// dnd5e 6.1.2 CONFIG.DND5E.skills: only configured keys survive validation.
// LOTR5e replaces the default skill list (History→Old Lore, Survival→
// Hunting/Travel, Religion→Riddle, …); the labels below are verified
// against the live CONFIG.DND5E.skills of the installed LOTR5e game system.
const SKILLS = new Map<string, [string, string]>([
  ["acrobatics", ["acr", "dex"]],
  ["animalhandling", ["ani", "wis"]],
  ["arcana", ["arc", "int"]],
  ["athletics", ["ath", "str"]],
  ["deception", ["dec", "cha"]],
  ["history", ["his", "int"]],
  ["insight", ["ins", "wis"]],
  ["intimidation", ["itm", "cha"]],
  ["investigation", ["inv", "int"]],
  ["medicine", ["mdc", "int"]],
  ["nature", ["nat", "int"]],
  ["perception", ["prc", "wis"]],
  ["performance", ["prf", "cha"]],
  ["persuasion", ["per", "cha"]],
  ["religion", ["rel", "int"]],
  ["sleightofhand", ["slt", "dex"]],
  ["stealth", ["ste", "dex"]],
  ["survival", ["sur", "wis"]],
  // LOTR5e game-system skills (label/ability pairs verified live)
  ["explore", ["exp", "wis"]],
  ["hunting", ["hun", "wis"]],
  ["oldlore", ["lor", "int"]],
  ["travel", ["tra", "wis"]],
  ["riddle", ["rid", "int"]],
]);

type Skill = {
  ability: string;
  value: number;
  roll?: { bonus: string };
  bonuses?: { passive: string };
};

function mapSkills(entry: AdversaryEntryT, cr: number, passive?: number) {
  const skills: Record<string, Skill> = {};
  const proficiency = Math.floor((Math.max(cr, 1) + 7) / 4);
  let perception = modOf(entry.scores.wis ?? 10);
  for (const part of entry.stats.skills?.split(/[,;]/) ?? []) {
    // Not anchored at the end: interleaved two-column plates print the
    // facing box's next row straight onto this line ("Intimidation +4 or
    // 15 (2d10 + 4)"). The leading "Name +N" total is the box's own.
    const match = /^([a-z\s]+?)\s*([+−-]\d+)/i.exec(
      part.replace(/^\s*\([^)]*\)\s*/, "").trim(),
    );
    if (!match) continue;
    const skill = SKILLS.get(match[1]!.toLowerCase().replace(/\s/g, ""));
    if (!skill) continue;
    const [key, ability] = skill;
    const total = Number(match[2]!.replace("−", "-"));
    if (!Number.isSafeInteger(total)) continue;
    if (key === "prc") perception = total;
    // Printed modifiers are totals, not proficiency multipliers. Preserve
    // nonstandard differences as flat bonuses rather than inventing training.
    const delta = total - modOf(entry.scores[ability] ?? 10);
    const value = delta === proficiency ? 1 : delta === 2 * proficiency ? 2 : 0;
    // Always emit roll.bonus — a present-but-empty string — because pack
    // updates deep-merge: a skill that was flat-bonus before and is
    // proficiency-shaped now would otherwise KEEP its stale bonus and
    // render as double-counted totals on the sheet.
    skills[key] = {
      ability,
      value,
      roll: { bonus: value ? "" : String(delta || "") },
    };
  }
  if (passive !== undefined && passive !== 10 + perception) {
    const prc = (skills.prc ??= { ability: "wis", value: 0 });
    prc.bonuses = { passive: String(passive - 10 - perception) };
  }
  return skills;
}

// Printed stat-block TOOLS lines ("Brewer's Supplies +5, Water Vehicles +4")
// map to canonical dnd5e 6.x CONFIG.DND5E.tools base items so each imported
// actor gets a real, rollable tool: a `tool` item whose Check activity
// auto-associates to system.type.baseItem (verified against dnd5e 6.3.5
// BaseCheckActivityData: tool items with empty `check.associated` roll their
// own base item), and a system.tools flag entry carrying proficiency and the
// residual flat bonus (same totals-preserve rule as mapSkills). Category is
// the item-side type.value ("art" = artisan in the system config); "pipes" is
// the TomeShare custom tool type registered by lotr-config.js, and
// "waterVehicles" is the custom tools key registered there as well.
const TOOLS = new Map<
  string,
  { key: string; category: string; subtype: string; ability: string }
>([
  [
    "brewerssupplies",
    { key: "brewer", category: "art", subtype: "", ability: "int" },
  ],
  [
    "calligrapherssupplies",
    { key: "calligrapher", category: "art", subtype: "", ability: "dex" },
  ],
  [
    "herbalismkit",
    { key: "herb", category: "art", subtype: "", ability: "int" },
  ],
  [
    "smithstools",
    { key: "smith", category: "art", subtype: "", ability: "str" },
  ],
  ["pipes", { key: "pipes", category: "pipe", subtype: "", ability: "wis" }],
  [
    "watervehicles",
    {
      key: "waterVehicles",
      category: "vehicle",
      subtype: "water",
      ability: "wis",
    },
  ],
  [
    "watervehicle",
    {
      key: "waterVehicles",
      category: "vehicle",
      subtype: "water",
      ability: "wis",
    },
  ],
]);

type ParsedTool = {
  printed: string;
  key: string;
  category: string;
  subtype: string;
  ability: string;
  value: number;
  flat: number;
};

function parseTools(entry: AdversaryEntryT, cr: number): ParsedTool[] {
  const raw = entry.stats["tools"] ?? "";
  if (!raw.trim()) return [];
  const proficiency = Math.floor((Math.max(cr, 1) + 7) / 4);
  const parsed: ParsedTool[] = [];
  for (const part of raw.split(/[,;]/)) {
    if (!part.trim()) continue;
    const match = /^(.+?)\s*\(\w+\)\s*([+−-]\d+)$|^(.+?)\s+([+−-]\d+)$/i.exec(
      part.trim(),
    );
    if (!match) continue;
    const printed = (match[1] ?? match[3]!).replace(/[.·]+\s*$/, "").trim();
    const total = Number((match[2] ?? match[4]!).replace("−", "-"));
    if (!Number.isSafeInteger(total)) continue;
    const tool = TOOLS.get(printed.toLowerCase().replace(/[^a-z]/g, ""));
    // The whole printed TOOLS inventory was audited across all supported
    // books; an unmapped name is new content and must fail loudly rather
    // than silently drop a printed mechanic.
    if (!tool)
      throw new Error(`Unmapped printed tool proficiency: "${printed}"`);
    const mod = modOf(entry.scores[tool.ability] ?? 10);
    const delta = total - mod;
    const value = delta === proficiency ? 1 : delta === 2 * proficiency ? 2 : 0;
    const flat = value ? 0 : delta;
    parsed.push({ printed, ...tool, value, flat });
  }
  return parsed;
}

// dnd5e 6.1.2 CONFIG.DND5E.damageTypes / CONFIG.DND5E.conditionTypes,
// verified against the live system (dnd5e.mjs). 6.x has no template.json:
// TraitsField defines system.traits.{dr,di,dv} = {value,custom,bypasses}
// and system.traits.ci = {value,custom} (SetFields, serialized as arrays).
// Only keys in these sets may enter the native fields; anything else stays
// prose in the biography.
const DAMAGE_TYPES = new Set([
  "acid",
  "bludgeoning",
  "cold",
  "fire",
  "force",
  "lightning",
  "necrotic",
  "piercing",
  "poison",
  "psychic",
  "radiant",
  "slashing",
  "thunder",
]);
const CONDITION_TYPES = new Set([
  "bleeding",
  "blinded",
  "burning",
  "charmed",
  "cursed",
  "dehydration",
  "deafened",
  "diseased",
  "exhaustion",
  "falling",
  "frightened",
  "grappled",
  "incapacitated",
  "invisible",
  "malnutrition",
  "paralyzed",
  "petrified",
  "poisoned",
  "prone",
  "restrained",
  "silenced",
  "stunned",
  "suffocation",
  "surprised",
  "transformed",
  "unconscious",
]);

/** A trailing restriction can qualify an entire comma list. Only automate
 * complete, unconditional clauses; keep everything else in the biography. */
function traitValues(raw: string | undefined, choices: Set<string>): string[] {
  if (!raw) return [];
  const found = new Set<string>();
  for (const clause of raw.toLowerCase().split(";")) {
    const words = clause
      .trim()
      .replace(/\.$/, "")
      .replace(/\bparalysed\b/g, "paralyzed")
      .split(/\s*,\s*(?:and\s+)?|\s+and\s+/);
    if (words.every((word) => choices.has(word)))
      for (const word of words) found.add(word);
  }
  return [...found].sort();
}

// P26.2 (defect-audit D4): qualified physical damage clauses — "bludgeoning,
// piercing, and slashing from non-magical weapons". dnd5e models these as the
// physical types plus a bypasses tag ("mgc"/"sil"); the sheet renders the
// qualified form natively. A qualifier we cannot map with certainty keeps the
// clause unmechanised (the printed line survives in flags + biography) —
// recording the immunity unqualified would be wrong.
const DAMAGE_BYPASS_TAGS: [RegExp, string][] = [
  [/non-?magical|not\s+(?:be\s+)?magical|aren[\u2019'’]t\s+enchanted/i, "mgc"],
  [/non-?silvered?|not\s+silver/i, "sil"],
];
function damageTraitValues(raw: string | undefined): {
  value: string[];
  bypasses: string[];
} {
  const value = new Set<string>();
  const bypasses = new Set<string>();
  for (const clause of (raw ?? "").split(";")) {
    const clean = clause.trim().replace(/\.$/, "");
    if (!clean) continue;
    const qualified = /^(.*?)\s+\bfrom\s+(.+)$/is.exec(clean);
    if (!qualified) {
      for (const w of traitValues(clause, DAMAGE_TYPES)) value.add(w);
      continue;
    }
    const coreText = qualified[1]!;
    const qualifier = qualified[2]!;
    const core = traitValues(coreText, DAMAGE_TYPES);
    const coreWords = coreText
      .toLowerCase()
      .split(/\s*,\s*(?:and\s+)?|\s+and\s+/)
      .filter(Boolean);
    // Only automate when every core word is a known type AND the qualifier
    // maps to a real bypasses tag.
    if (core.length !== coreWords.length) continue;
    const tag = DAMAGE_BYPASS_TAGS.find(([re]) => re.test(qualifier));
    if (!tag) continue;
    for (const w of core) value.add(w);
    bypasses.add(tag[1]);
  }
  return { value: [...value].sort(), bypasses: [...bypasses] };
}

/** dnd5e-style NPC: mechanical attributes from structured scores/stats,
 * traits and rollable attacks embedded as feats; preserve the printed text. */
function mapAdversary(
  entry: AdversaryEntryT,
  bundleId: string,
  baseFlags: Record<string, unknown>,
): DocumentPayload {
  const flags = Object.values(baseFlags)[0] as TomeshareFlags;
  void bundleId;
  flags.structured = {
    scores: entry.scores,
    stats: entry.stats,
    attacks: entry.attacks.map((a) => ({
      name: a.name,
      toHit: a.toHit,
      damage: a.damage,
    })),
    reactions: entry.reactions.map((r) => ({ name: r.name })),
  };

  const abilities: Record<
    string,
    { value: number; mod: number; save?: number }
  > = {};
  for (const k of ABILITY_KEYS) {
    const v = entry.scores[k];
    if (typeof v === "number") abilities[k] = { value: v, mod: modOf(v) };
  }

  const stats = entry.stats;
  // PRINTED SAVING THROWS ("Str +5, Con +5, Int +4, Cha +3"): dnd5e's
  // abilities.x.save is a flat modifier ADDED to the ability modifier, so
  // store printed-total − mod. Proficiency guessing (value:true) would
  // misprint every nonstandard total, so the printed number is the source.
  if (stats["saving_throws"]) {
    for (const part of stats["saving_throws"].split(/[,;]/)) {
      const m =
        /^(str|dex|con|int|wis|cha)\s*[+−-]\s*(\d+|\d+\s*\/\s*\d+)$/i.exec(
          part.trim(),
        );
      if (!m) continue;
      const ab = m[1]!.toLowerCase();
      const total = Number(m[2]!.replace(/\s/g, "").replace("−", "-"));
      if (!Number.isFinite(total) || !abilities[ab]) continue;
      // dnd5e 6.x abilities.x.save is a RollConfigField. prepareData
      // recomputes save.bonus/save.value from `save.roll.bonus` + global
      // bonuses, so the printed total must ride in save.roll.bonus as a
      // flat formula (mod + bonus = printed total; proficiency untouched).
      const flatBonus = Math.round(total - abilities[ab].mod);
      abilities[ab].save = { roll: { bonus: String(flatBonus) } } as never;
    }
  }
  // The English edition of this line prints "ARMOUR CLASS"; accept either
  // spelling so AC never silently drops.
  const ac = leadingNum(stats["armor_class"] ?? stats["armour_class"]);
  const hp = leadingNum(stats["hit_points"]);
  // dnd5e 6.x MovementField: speeds is a numeric ft mapping.
  const speeds: Record<string, number> = {};
  if (stats["speed"]) {
    for (const m of stats["speed"].matchAll(
      /\b(walk|climb|fly|swim|burrow)\s+(\d+)\s*ft\.?/gi,
    ))
      speeds[m[1]!.toLowerCase()] = Number(m[2]);
    if (!speeds["walk"]) {
      const w = /^(\d+)\s*ft\.?/.exec(stats["speed"].trim());
      if (w) speeds["walk"] = Number(w[1]);
    }
  }
  // dnd5e 6.x SensesField: ranges is a numeric ft mapping; passive Perception is derived from skills.prc.
  const senseRanges: Record<string, number> = {};
  let passive: number | undefined;
  if (stats["senses"]) {
    for (const m of stats["senses"].matchAll(
      /\b(darkvision|blindsight|tremorsense|truesight)\s+(\d+)\s*ft/gi,
    ))
      senseRanges[m[1]!.toLowerCase()] = Number(m[2]);
    const pp = /passive\s+Perception\s+(\d+)/i.exec(stats["senses"]);
    if (pp) passive = Number(pp[1]);
  }
  // Prefer the dedicated CR field the extractor now emits; fall back to the
  // raw combined line. Non-numeric values ("See Table 06") map to 0 and stay
  // visible in the biography via the stats loop below.
  const cr =
    leadingNum(stats["challenge_rating"]) ??
    leadingNum(stats["challenge"]) ??
    0;

  // Native dnd5e traits: only config-valid keys enter these fields; the raw
  // printed lines remain in the biography and flags.structured.stats.
  const nativeTraits: Record<string, unknown> = {};
  const sizes = new Map([
    ["Tiny", "tiny"],
    ["Small", "sm"],
    ["Medium", "med"],
    ["Large", "lg"],
    ["Huge", "huge"],
    ["Gargantuan", "grg"],
  ]);
  const size = sizes.get(stats["creature_type"]?.split(/\s+/)[0] ?? "");
  if (size) nativeTraits.size = size;
  for (const [field, statKey] of [
    ["dr", "damage_resistances"],
    ["di", "damage_immunities"],
    ["dv", "damage_vulnerabilities"],
  ] as const) {
    const t = damageTraitValues(stats[statKey]);
    if (stats[statKey])
      nativeTraits[field] = {
        value: t.value,
        custom: "",
        bypasses: t.bypasses,
      };
  }
  const ci = traitValues(stats["condition_immunities"], CONDITION_TYPES);
  if (stats["condition_immunities"])
    nativeTraits.ci = { value: ci, custom: "" };

  // Languages: names with a direct dnd5e equivalent use the config key so
  // the sheet renders them natively; the rest (Dunlendish, Adûnaic, …) stay
  // verbatim in `custom`, which the sheet prints in the traits block. The
  // printed line also remains in flags.structured.stats.
  const LANGUAGE_KEYS: Record<string, string> = {
    common: "common",
    westron: "common",
    dwarvish: "dwarvish",
    khuzdul: "dwarvish",
    orcish: "orc",
  };
  const languages: { value: string[]; custom: string } | undefined = stats[
    "languages"
  ]
    ? (() => {
        const names = (stats["languages"] ?? "")
          .replace(/^languages\s*[:\-]?\s*/i, "")
          .split(/[,;]/)
          .map((s) => s.trim())
          .filter(Boolean);
        const value: string[] = [];
        const custom: string[] = [];
        for (const name of names) {
          const key = LANGUAGE_KEYS[name.toLowerCase()];
          if (key && !value.includes(key)) value.push(key);
          else if (!custom.includes(name)) custom.push(name);
        }
        return { value, custom: custom.join(", ") };
      })()
    : undefined;
  // dnd5e 6.x renders languages from `system.traits.languages` (the
  // SheetTraits field); `details.languages` is ignored by the sheet.
  if (languages) nativeTraits.languages = languages;

  // biography: flavor prose plus the OCCUPATION / DISTINCTIVE FEATURES rows,
  // which have no native dnd5e field and would otherwise only live in flags.
  // Mechanics (ability scores, traits, attacks) stay native on the sheet —
  // duplicating them in the Details tab would restate what the sheet shows.
  // The full printed stat block remains available in flags.structured.
  const bio: Block[] = [];
  if (stats["occupation"])
    bio.push({
      type: "definition",
      term: "Occupation",
      text: stats["occupation"],
    });
  if (stats["distinctive_features"])
    bio.push({
      type: "definition",
      term: "Distinctive Features",
      text: stats["distinctive_features"],
    });
  bio.push(...entry.body);

  // Deterministic 16-char child ids (same derivation as advancement nodes)
  // so repeated imports produce byte-identical embedded documents. Activity
  // ids must satisfy Foundry's /^[a-z0-9]{16}$/ DocumentIDField — the base36
  // output of advancementNodeId is exactly that; anything else is silently
  // dropped by the ActivitiesField schema (P27: an invalid key made every
  // feature fall into the sheet's default "features" group).
  const itemId = (section: string, index: number, name: string) =>
    advancementNodeId(entry.id, `item:${section}:${index}:${name}`);
  const activityId = (
    section: string,
    index: number,
    name: string,
    kind: string,
  ) =>
    advancementNodeId(entry.id, `activity:${section}:${index}:${name}:${kind}`);
  // The dnd5e 6.x sheets group an item by the activation type of its first
  // activity (character sheet groups by `activityActivationTypes[…].passive`);
  // without activities every item lands in the Features list. Emit a utility
  // activity for printed Actions/Reactions so the sheet splits them.
  type UtilityActivation =
    "action" | "bonus" | "reaction" | "legendary" | "special";
  const usesField = (usage?: {
    value: number;
    per: string;
    formula?: string;
  }) =>
    usage
      ? {
          // dnd5e 6.x UsesField: max is a formula, value is derived
          // (max − spent), recovery carries the refresh period
          // (sr/lr/day/recharge…). Printed (N/day) counters apply to traits and
          // reactions as well as weapon attacks (P27). 'recharge' is a valid
          // period the client renders as "Recharge X"; the engine defaults the
          // formula to 6 when omitted, so a printed 5–6 range must carry its
          // minimum (P26.2, verified live against dnd5e 6.3.5).
          uses: {
            max: String(usage.value),
            spent: 0,
            recovery: [
              usage.per === "recharge"
                ? {
                    period: "recharge",
                    type: "recoverAll",
                    ...(usage.formula ? { formula: usage.formula } : {}),
                  }
                : {
                    period:
                      usage.per === "short"
                        ? "sr"
                        : usage.per === "long"
                          ? "lr"
                          : "day",
                    type: "recoverAll",
                  },
            ],
          },
        }
      : {};
  const feat = (
    section: string,
    index: number,
    x: {
      name: string;
      body: Block[];
      usage?: { value: number; per: string; formula?: string };
    },
    opts: { activation?: UtilityActivation } = {},
  ): Record<string, unknown> => {
    const uses = usesField(x.usage);
    return {
      _id: itemId(section, index, x.name),
      name: x.name,
      type: "feat",
      system: {
        description: { value: blocksToHtml(x.body) },
        ...uses,
        ...(opts.activation
          ? {
              activities: {
                [activityId(section, index, x.name, opts.activation)]: {
                  _id: activityId(section, index, x.name, opts.activation),
                  type: "utility",
                  name: x.name,
                  activation: { type: opts.activation, scalar: false },
                },
              },
            }
          : {}),
      },
    };
  };
  const items = entry.traits.map((t, i) => feat("trait", i, t));
  const actionItems = entry.attacks.concat(entry.activities).flatMap((a, i) => {
    const mapped = adversaryAttackItems(a, (mode, twoHands) =>
      activityId("attack", i, a.name, `attack:${mode}:${twoHands}`),
    );
    if (!mapped.length)
      // Multiattack and any action that is not a weapon attack line
      // previously produced no item at all — keep it as a feat.
      return [feat("attack", i, a, { activation: "action" })];
    return mapped.map((item) => ({
      ...item,
      _id: itemId("attack", i, item.name),
      system: {
        ...item.system,
        ...usesField(a.usage),
      },
    }));
  });

  const tools = parseTools(entry, cr);
  const toolFlags: Record<
    string,
    { value: number; ability: string; roll: { bonus: string } }
  > = {};
  for (const t of tools) {
    // Same always-emit rule as mapSkills: updates deep-merge, so a tool
    // whose bonus became proficiency-shaped must actively clear its bonus.
    toolFlags[t.key] = {
      value: t.value,
      ability: t.ability,
      roll: { bonus: String(t.flat || "") },
    };
  }
  const toolItems = tools.map((t, i) => {
    const aid = activityId("tool", i, t.printed, "check");
    return {
      _id: itemId("tool", i, t.printed),
      name: t.printed,
      type: "tool",
      system: {
        description: { value: "" },
        ability: t.ability,
        // The residual lives in the actor's tools flag (one source of
        // truth); the item stays bonus-free for every roll path.
        bonus: "",
        prof: { value: t.value, step: 1 },
        type: { value: t.category, subtype: t.subtype, baseItem: t.key },
        activities: {
          [aid]: {
            _id: aid,
            type: "check",
            name: "Tool Check",
            section: "",
            activation: { type: "action", cost: 0, condition: [] },
            consumption: {
              type: "",
              target: { value: null, units: "", type: "" },
              scope: "self",
            },
            scale: null,
            check: {
              associated: [],
              dc: { calculation: "", steps: "", formula: "" },
              ability: t.ability,
              visible: true,
            },
          },
        },
      },
    };
  });

  return {
    documentType: "Actor",
    data: {
      name: entry.name,
      type: "npc",
      system: {
        abilities,
        attributes: {
          // dnd5e 6.x computes AC from formulas; `override` is inert legacy.
          // Printed AC must enter via the "flat" calculation mode.
          ac: ac
            ? { calc: "flat", flat: ac, value: ac, formula: "" }
            : { override: 0 },
          hp: { value: hp ?? 0, max: hp ?? 0 },
          movement: { speeds },
          senses: { ranges: senseRanges },
        },
        details: {
          cr,
          biography: { value: blocksToHtml(bio) },
        },
        skills: mapSkills(entry, cr, passive),
        ...(Object.keys(toolFlags).length ? { tools: toolFlags } : {}),
        ...(Object.keys(nativeTraits).length ? { traits: nativeTraits } : {}),
      },
      items: [
        ...items,
        ...actionItems,
        ...toolItems,
        ...entry.reactions.map((r, i) =>
          feat("reaction", i, r, { activation: "reaction" }),
        ),
      ],
      flags: baseFlags,
    },
  };
}

function mapTable(
  entry: Extract<ContentEntry, { kind: "table" }>,
  bundleId: string,
  flags: Record<string, unknown>,
): DocumentPayload {
  const explicit = entry.results.some((r) => r.range);
  let acc = 0;
  const results = entry.results.map((r) => {
    if (explicit && !r.range)
      throw new Error("Mixed explicit and implicit table ranges");
    const from = r.range?.min ?? acc + 1;
    const to = r.range?.max ?? acc + r.weight;
    acc = Math.max(acc, to);
    // v13+ chat renders each result exactly once: `name` as the bold heading
    // plus `description` as the body. The extractor joins the printed grid's
    // name and description cells with " — ", so split them back apart here;
    // rows without a separable short heading stay name-only.
    const heading = /^([^.\n—–]{1,60})\s[—–]\s(\S[\s\S]*)$/.exec(r.text);
    return {
      name: heading ? heading[1]!.trim() : r.text,
      ...(heading
        ? { description: `<p>${sanitizeHtml(heading[2]!.trim())}</p>` }
        : {}),
      range: [from, to],
      weight: r.weight,
      type: "text",
    };
  });
  const formula = entry.formula ?? `1d${acc}`;
  const [count = 0, faces = 0] = formula.split("d").map(Number);
  if (
    faces > 9999 ||
    results.some(({ range }) => range[0]! < count || range[1]! > count * faces)
  )
    throw new Error("Table range outside dice domain");
  return {
    documentType: "RollTable",
    data: {
      name: entry.name,
      formula,
      // The printed grid is the results list (rendered once per row by the
      // sheet); restating it in the description duplicated every entry.
      // Only genuine preamble prose stays in the description.
      description: blocksToHtml(entry.body.filter((b) => b.type !== "table")),
      results,
      flags,
    },
  };
}

/* ------------------------------ import plan -------------------------------- */

/** Minimal projection of an existing compendium document needed for planning. */
export type ExistingDoc = {
  liveHash?: string;
  _id: string;
  flags?: Record<string, Partial<TomeshareFlags> | undefined>;
};

export type ImportPlan = {
  create: DocumentPayload[];
  update: (DocumentPayload & { _id: string })[];
  skip: {
    entryId: string;
    reason:
      | "ambiguous"
      | "local_edit"
      | "no_baseline"
      | "unchanged"
      | "duplicate_in_bundle"
      | "unsupported_kind";
  }[];
  /**
   * Documents this import will leave untouched (skipped) whose stored
   * mapper stamp differs from the running MAPPER_VERSION. Without this
   * signal a protected entry can keep a stale mapper version forever:
   * "unchanged" already requires the current stamp, so only skips can
   * strand one. P27.2 follow-up: surfaced in import reports.
   */
  stale: {
    entryId: string;
    reason: "ambiguous" | "local_edit" | "no_baseline";
    liveMapperVersion: string | null;
  }[];
};

/**
 * Every document an entry produces. Heroic cultures keep their journal (P06)
 * and additionally get a native race companion item (P12 playtest); a
 * companion is identified by `${entryId}:culture`, so it round-trips with the
 * same identity, hashing and edit-protection rules as any other document.
 */
export function mapEntries(
  entry: ContentEntry,
  bundleId: string,
  options: MapOptions = {},
): DocumentPayload[] {
  // P14 equipment has its own mapper: only printed column schemas that
  // prove a dnd5e mapping produce an Item; everything else is an explicit
  // journal reference with a warning code.
  if (entry.kind === "equipment")
    return mapEquipmentEntry(
      entry as Parameters<typeof mapEquipmentEntry>[0],
      bundleId,
    ).documents;
  const primary = mapEntry(entry, bundleId, options);
  if (!primary) return [];
  // Documents may share identity NAMESPACE but never the same flags object:
  // the importer stamps each document independently.
  const docs = [primary];
  const resolveTrait = (kind: string, name: string) => {
    const keys =
      kind === "skills"
        ? options.skillKeys
        : kind === "tool"
          ? options.toolKeys
          : undefined;
    const key = keys?.[normalizeProficiencyName(name)];
    return key ? `${kind}:${key}` : undefined;
  };
  const companion =
    mapProgression(entry, bundleId, options.skillKeys, options.toolKeys) ??
    mapBackgroundEntry(
      entry,
      bundleId,
      {},
      {
        skillKeys: options.skillKeys,
        toolKeys: options.toolKeys,
      },
    ) ??
    mapCulture(entry, bundleId, { resolveTrait });
  if (companion)
    docs.push(structuredClone(companion) as unknown as DocumentPayload);
  return docs;
}

/** Entry id → every document id (primary first) planned for that entry. */
export function planIndex(payloads: { data: Record<string, unknown> }[]) {
  const index: Record<string, string[]> = {};
  for (const p of payloads) {
    const entryId = (
      (p.data.flags as Record<string, TomeshareFlags>)[
        FLAG_KEY
      ] as TomeshareFlags
    ).entryId.split(":")[0]!;
    const id = (p.data.flags as Record<string, TomeshareFlags>)[FLAG_KEY]!
      .entryId;
    (index[entryId] ??= []).push(id);
  }
  return index;
}

/**
 * Duplicate-safe plan: identity is `flags.tomeshare.entryId` (a stable id,
 * DL-005). Only refresh content against a verified unmodified baseline.
 */
export function planImport(
  bundle: {
    bundleId: string;
    entries: ContentEntry[];
    hashes: ReadonlyMap<string, string>;
  },
  existing: ExistingDoc[],
  options: {
    documentType?: DocumentPayload["documentType"];
    mapOptions?: MapOptions;
  } = {},
): ImportPlan {
  const ambiguous = new Set<string>();
  const byEntryId = new Map<string, ExistingDoc>();
  for (const d of existing) {
    const eid = d.flags?.[FLAG_KEY]?.entryId;
    if (eid && byEntryId.has(eid)) ambiguous.add(eid);
    if (eid) byEntryId.set(eid, d);
  }
  const plan: ImportPlan = { create: [], update: [], skip: [], stale: [] };
  const seen = new Set<string>();
  for (const entry of bundle.entries) {
    if (seen.has(entry.id)) {
      plan.skip.push({ entryId: entry.id, reason: "duplicate_in_bundle" });
      continue;
    }
    seen.add(entry.id);
    const payloads = mapEntries(entry, bundle.bundleId, options.mapOptions);
    if (!payloads.length) {
      plan.skip.push({ entryId: entry.id, reason: "unsupported_kind" });
      continue;
    }
    const contentHash = bundle.hashes.get(entry.id);
    if (!contentHash || !/^[a-f0-9]{64}$/.test(contentHash))
      throw new Error("missing source digest");
    for (const payload of payloads) {
      if (options.documentType && payload.documentType !== options.documentType)
        continue;
      const flags = (payload.data.flags as Record<string, TomeshareFlags>)[
        FLAG_KEY
      ]!;
      flags.contentHash = contentHash;
      flags.baselineHash = null;
      // Systemic guarantee: every planned document carries the runtime
      // mapper stamp, whatever bespoke flag builder produced the payload.
      flags.mapperVersion = MAPPER_VERSION;
      planPayload(payload, contentHash);
    }
  }
  return plan;

  function planPayload(payload: DocumentPayload, contentHash: string): void {
    const entryId = (payload.data.flags as Record<string, TomeshareFlags>)[
      FLAG_KEY
    ]!.entryId;
    const prev = byEntryId.get(entryId);
    if (!prev) {
      plan.create.push(payload);
      return;
    }
    const prior = prev.flags?.[FLAG_KEY];
    const noteStale = (reason: "ambiguous" | "local_edit" | "no_baseline") => {
      if (prior?.mapperVersion !== MAPPER_VERSION)
        plan.stale.push({
          entryId,
          reason,
          liveMapperVersion: prior?.mapperVersion ?? null,
        });
    };
    if (ambiguous.has(entryId)) {
      noteStale("ambiguous");
      plan.skip.push({ entryId, reason: "ambiguous" });
    } else if (
      !prior?.baselineHash ||
      !prior.contentHash ||
      !/^[a-f0-9]{64}$/.test(prior.contentHash)
    ) {
      noteStale("no_baseline");
      plan.skip.push({ entryId, reason: "no_baseline" });
    } else if (prior.baselineHash !== prev.liveHash) {
      noteStale("local_edit");
      plan.skip.push({ entryId, reason: "local_edit" });
    } else if (
      prior.contentHash === contentHash &&
      prior.mapperVersion === MAPPER_VERSION
    )
      plan.skip.push({ entryId, reason: "unchanged" });
    // Same source but a newer mapper: the desired payload changed even
    // though the entry did not. The baseline check above already proved
    // the document is unmodified, so refreshing loses nothing.
    else plan.update.push({ ...payload, _id: prev._id });
  }
}
