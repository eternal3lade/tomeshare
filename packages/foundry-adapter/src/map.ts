import { mapBackgroundEntry } from "./backgrounds.js";
import { mapProgression } from "./progression.js";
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
export const MAPPER_VERSION = "1.8";

export type TomeshareFlags = {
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
export function mapEntry(
  entry: ContentEntry,
  bundleId: string,
): DocumentPayload | null {
  const flags = commonFlags(entry, bundleId);
  const html = blocksToHtml(entry.body);
  switch (entry.kind) {
    case "feature":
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
          },
          flags,
        },
      };
    case "journal":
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
  ["medicine", ["med", "wis"]],
  ["nature", ["nat", "int"]],
  ["perception", ["prc", "wis"]],
  ["performance", ["prf", "cha"]],
  ["persuasion", ["per", "cha"]],
  ["religion", ["rel", "int"]],
  ["sleightofhand", ["slt", "dex"]],
  ["stealth", ["ste", "dex"]],
  ["survival", ["sur", "wis"]],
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
    const match = /^([a-z\s]+?)\s*([+−-]\d+)$/i.exec(part.trim());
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
    skills[key] = { ability, value };
    if (!value && delta) skills[key].roll = { bonus: String(delta) };
  }
  if (passive !== undefined && passive !== 10 + perception) {
    const prc = (skills.prc ??= { ability: "wis", value: 0 });
    prc.bonuses = { passive: String(passive - 10 - perception) };
  }
  return skills;
}

const label = (key: string): string =>
  key
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join(" ");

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

  const abilities: Record<string, { value: number; mod: number }> = {};
  for (const k of ABILITY_KEYS) {
    const v = entry.scores[k];
    if (typeof v === "number") abilities[k] = { value: v, mod: modOf(v) };
  }

  const stats = entry.stats;
  const ac = leadingNum(stats["armor_class"]);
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
    ["Small", "sm"],
    ["Medium", "med"],
    ["Large", "lg"],
    ["Huge", "huge"],
  ]);
  const size = sizes.get(stats["creature_type"]?.split(/\s+/)[0] ?? "");
  if (size) nativeTraits.size = size;
  for (const [field, statKey] of [
    ["dr", "damage_resistances"],
    ["di", "damage_immunities"],
    ["dv", "damage_vulnerabilities"],
  ] as const) {
    const value = traitValues(stats[statKey], DAMAGE_TYPES);
    if (stats[statKey])
      nativeTraits[field] = { value, custom: "", bypasses: [] };
  }
  const ci = traitValues(stats["condition_immunities"], CONDITION_TYPES);
  if (stats["condition_immunities"])
    nativeTraits.ci = { value: ci, custom: "" };

  // biography: full readable stat block (prose + every parsed line)
  const bio: Block[] = [...entry.body];
  for (const [key, text] of Object.entries(stats))
    if (text) bio.push({ type: "definition", term: label(key) || key, text });
  if (entry.traits.length) {
    bio.push({ type: "heading", level: 2, text: "Traits" });
    for (const t of entry.traits)
      for (const b of t.body)
        if (b.type === "paragraph")
          bio.push({ type: "definition", term: t.name, text: b.text });
        else bio.push(b);
  }
  if (entry.attacks.length) {
    bio.push({ type: "heading", level: 2, text: "Actions" });
    for (const a of entry.attacks) {
      const summary = [
        a.toHit ? `To Hit: ${a.toHit}` : "",
        a.damage ? `Damage: ${a.damage}` : "",
      ]
        .filter(Boolean)
        .join(" — ");
      bio.push(
        {
          type: "definition",
          term: a.name,
          text: summary || (a.body.length ? "" : "See stat block."),
        },
        ...a.body,
      );
    }
  }

  if (entry.reactions.length) {
    bio.push({ type: "heading", level: 3, text: "Reactions" });
    for (const r of entry.reactions)
      for (const b of r.body)
        if (b.type === "paragraph")
          bio.push({ type: "definition", term: r.name, text: b.text });
        else bio.push(b);
  }

  // Deterministic 16-char child ids (same derivation as advancement nodes)
  // so repeated imports produce byte-identical embedded documents.
  const itemId = (section: string, index: number, name: string) =>
    advancementNodeId(entry.id, `item:${section}:${index}:${name}`);
  const feat = (
    section: string,
    index: number,
    x: { name: string; body: Block[] },
  ) => ({
    _id: itemId(section, index, x.name),
    name: x.name,
    type: "feat",
    system: { description: { value: blocksToHtml(x.body) } },
  });
  const items = entry.traits.map((t, i) => feat("trait", i, t));

  return {
    documentType: "Actor",
    data: {
      name: entry.name,
      type: "npc",
      system: {
        abilities,
        attributes: {
          ac: { override: ac ?? 0 },
          hp: { value: hp ?? 0, max: hp ?? 0 },
          movement: { speeds },
          senses: { ranges: senseRanges },
        },
        details: { cr, biography: { value: blocksToHtml(bio) } },
        skills: mapSkills(entry, cr, passive),
        ...(Object.keys(nativeTraits).length ? { traits: nativeTraits } : {}),
      },
      items: [
        ...items,
        ...entry.attacks.flatMap(adversaryAttackItems).map((item, index) => ({
          ...item,
          _id: itemId("attack", index, item.name),
        })),
        ...entry.reactions.map((r, i) => feat("reaction", i, r)),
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
  let acc = 0;
  const results = entry.results.map((r) => {
    const from = acc + 1;
    acc += r.weight;
    return {
      description: sanitizeHtml(r.text),
      range: [from, acc] as [number, number],
      weight: r.weight,
      type: "text",
    };
  });
  return {
    documentType: "RollTable",
    data: {
      name: entry.name,
      formula: `1d${acc || 1}`,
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
): DocumentPayload[] {
  // P14 equipment has its own mapper: only printed column schemas that
  // prove a dnd5e mapping produce an Item; everything else is an explicit
  // journal reference with a warning code.
  if (entry.kind === "equipment")
    return mapEquipmentEntry(
      entry as Parameters<typeof mapEquipmentEntry>[0],
      bundleId,
    ).documents;
  const primary = mapEntry(entry, bundleId);
  if (!primary) return [];
  // Documents may share identity NAMESPACE but never the same flags object:
  // the importer stamps each document independently.
  const docs = [primary];
  const companion =
    mapProgression(entry, bundleId) ??
    mapBackgroundEntry(entry, bundleId, {}) ??
    mapCulture(entry, bundleId);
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
  options: { documentType?: DocumentPayload["documentType"] } = {},
): ImportPlan {
  const ambiguous = new Set<string>();
  const byEntryId = new Map<string, ExistingDoc>();
  for (const d of existing) {
    const eid = d.flags?.[FLAG_KEY]?.entryId;
    if (eid && byEntryId.has(eid)) ambiguous.add(eid);
    if (eid) byEntryId.set(eid, d);
  }
  const plan: ImportPlan = { create: [], update: [], skip: [] };
  const seen = new Set<string>();
  for (const entry of bundle.entries) {
    if (seen.has(entry.id)) {
      plan.skip.push({ entryId: entry.id, reason: "duplicate_in_bundle" });
      continue;
    }
    seen.add(entry.id);
    const payloads = mapEntries(entry, bundle.bundleId);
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
    if (ambiguous.has(entryId))
      plan.skip.push({ entryId, reason: "ambiguous" });
    else if (
      !prior?.baselineHash ||
      !prior.contentHash ||
      !/^[a-f0-9]{64}$/.test(prior.contentHash)
    )
      plan.skip.push({ entryId, reason: "no_baseline" });
    else if (prior.baselineHash !== prev.liveHash)
      plan.skip.push({ entryId, reason: "local_edit" });
    else if (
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
