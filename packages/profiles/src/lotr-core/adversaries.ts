/**
 * LOTR Core (1P, 2020) — adversary stat-block extraction profile.
 *
 * Observed book structure (P06 diagnostics, ch. Adversaries, pp. 148–170):
 * dnd5e-style stat blocks. A block starts at a Title-Case heading
 * (size ≈ 13), followed by a creature-type line, an "STR DEX CON INT WIS
 * CHA" header with a values line, ALL-CAPS stat labels (ARMOUR CLASS,
 * HIT POINTS, SPEED, SKILLS, SENSES, LANGUAGES, CHALLENGE) frequently
 * GLUED to adjacent values, then passive traits and ACTIONS / REACTIONS
 * sections whose items are "ALL-CAPS NAME. text" (attacks carry
 * "Melee Weapon Attack :"). Group titles are ALL-CAPS subheads (size 12)
 * and end the open block.
 *
 * Known artifact: when the ability header omits CHA, its value is dropped
 * (p.153) — reported as an incomplete_scores warning, never guessed.
 */
import { normalizeName } from "@tomeshare/core";
import type { Warning } from "@tomeshare/schema";
import type { FlowBlock, FlowPage } from "../flow.js";
import { repairSpacing, toDisplayName } from "../text.js";
import { toTitleName } from "./heroic-cultures.js";

export type AdversaryTrait = { name: string; text: string };
export type AdversaryAttack = {
  name: string;
  kind: "melee" | "ranged" | "melee or ranged";
  toHit: number;
  damage: string;
  text: string;
};

export type ExtractedAdversary = {
  name: string;
  scores: Record<string, number>;
  stats: Record<string, string>;
  traits: AdversaryTrait[];
  attacks: AdversaryAttack[];
  biography: string;
  pages: number[];
  warnings: Warning[];
};

export type AdversaryExtractResult = {
  adversaries: ExtractedAdversary[];
  warnings: Warning[];
  stats: { adversaries: number };
};

export type AdversaryOpts = {
  /** Select a single adversary by display name. */
  name?: string;
};

const ABILITY_KEYS = ["str", "dex", "con", "int", "wis", "cha"] as const;
/** ALL-CAPS item lead, optional "(RECHARGE 5 & 6)"-style parenthetical.
 * Tolerates segment-final leads (split can cut before the continuation). */
const ITEM_LEAD =
  /^([A-Z][A-Z'’\-]*(?:[ \-,][A-Z][A-Z'’\-]*)*(?:\s*\([^)]*\))?)[.:](?=\s|$)/;

function isStatHeading(b: FlowBlock): boolean {
  return (
    b.kind === "heading" &&
    b.size >= 12.5 &&
    b.size < 16 &&
    !isItemSection(b) &&
    b.text.trim().length > 2
  );
}
function isItemSection(b: FlowBlock): boolean {
  return /^(ACTIONS|REACTIONS|SPECIAL)$/.test(b.text.trim());
}
function isBoundary(b: FlowBlock): boolean {
  if (isItemSection(b)) return false;
  return b.kind === "heading" || (b.kind === "subhead" && b.size >= 11.5);
}

/** Find stat-block start headings with their block ranges. */
function findBlocks(flow: FlowPage[]) {
  const found: { name: string; blocks: FlowBlock[]; pages: Set<number> }[] = [];
  for (const page of flow) {
    for (let i = 0; i < page.blocks.length; i++) {
      const b = page.blocks[i]!;
      if (!isStatHeading(b)) continue;
      // collect from this heading until the next boundary block anywhere ahead
      const blocks: FlowBlock[] = [];
      const pages = new Set<number>();
      let done = false;
      for (let pi = flow.indexOf(page); pi < flow.length && !done; pi++) {
        const start = pi === flow.indexOf(page) ? i : 0;
        for (let bj = start; bj < flow[pi]!.blocks.length; bj++) {
          const nb = flow[pi]!.blocks[bj]!;
          if (nb !== b && isBoundary(nb)) {
            done = true;
            break;
          }
          blocks.push(nb);
          pages.add(flow[pi]!.page);
        }
      }
      found.push({ name: toTitleName(b.text.trim()), blocks, pages });
    }
  }
  return found;
}

function parseScores(t: string): {
  scores: Record<string, number>;
  missing: string[];
  headerFound: boolean;
} {
  const header = /STR\s+DEX\s+CON\s+INT\s+WIS(?:\s+(CHA))?/.exec(t);
  if (!header)
    return { scores: {}, missing: [...ABILITY_KEYS], headerFound: false };
  const present = header[1]
    ? [...ABILITY_KEYS]
    : (ABILITY_KEYS.slice(0, 5) as string[]);
  const after = t.slice(header.index + header[0].length);
  const stop = after.search(/ARMOUR?\s*CLASS/i);
  const valueRegion = stop >= 0 ? after.slice(0, stop) : after.slice(0, 120);
  const values = [...valueRegion.matchAll(/(-?\d+)\s*\(\s*[+-](\d+)\s*\)/g)];
  const out: Record<string, number> = {};
  present.forEach((k, i) => {
    const v = values[i];
    if (v) out[k] = Number(v[1]);
  });
  const missing = present.filter((k) => out[k] === undefined);
  return { scores: out, missing, headerFound: true };
}

function grab(
  t: string,
  label: string,
  stopWords: string[],
): string | undefined {
  const stop = stopWords.length ? `(?!)[\\s\\S]*?` : "";
  void stop;
  const re = new RegExp(
    `${label}\\s+([\\s\\S]*?)(?=${
      stopWords.length ? stopWords.join("|") : "$"
    }|$)`,
  );
  const m = t.match(re);
  if (!m) return undefined;
  const v = m[1]!
    .replace(/\s+/g, " ")
    .replace(/[;:\s]+$/, "")
    .replace(/(?<!ft)\.$/, "")
    .trim();
  return v || undefined;
}

function parseStats(t: string): Record<string, string> {
  const stats: Record<string, string> = {};
  const type = /\b(Small|Medium|Large|Huge)\s+[a-z][a-z ]*(?:\([^)]*\))?/.exec(
    t,
  );
  if (type) stats["creature_type"] = type[0].trim();
  const ac = /ARMOUR?\s*CLASS\s+(\d+(?:\s*\([^)]*\))?)/.exec(t);
  if (ac) stats["armor_class"] = ac[1]!.replace(/\s+/g, " ").trim();
  const hp = /HIT POINTS\s+(\d+\s*(?:\([^)]*\))?)/.exec(t);
  if (hp) stats["hit_points"] = hp[1]!.replace(/\s+/g, " ").trim();
  const tail = ["SKILLS", "SENSES", "LANGUAGES", "CHALLENGE", "ACTIONS"];
  const speed = grab(t, "SPEED", tail);
  if (speed) stats["speed"] = speed;
  const skills = grab(t, "SKILLS", tail.slice(1));
  if (skills) stats["skills"] = skills;
  const senses = grab(t, "SENSES", tail.slice(2));
  if (senses) stats["senses"] = senses;
  const languages = grab(t, "LANGUAGES", tail.slice(3));
  if (languages) stats["languages"] = languages;
  const challenge = /CHALLENGE\s+(\d+(?:\/\d+)?(?:\s*\([^)]*\))?)/.exec(t);
  if (challenge) stats["challenge"] = challenge[1]!.replace(/\s+/g, " ").trim();
  return stats;
}

function parseItems(rest: string): {
  traits: Map<string, AdversaryTrait>;
  attacks: AdversaryAttack[];
} {
  // Isolate ACTIONS / REACTIONS headers even when glued ("ACTIONSMULTIATTACK.")
  const t = rest.replace(
    /(^|[\n.\s])(ACTIONS|REACTIONS|SPECIAL)(?=\s*[A-Z][A-Z'’\-]*(?:[.,\s(]|$))/g,
    (_m, pre: string, h: string) => `${pre}\n${h}\n`,
  );
  const traits = new Map<string, AdversaryTrait>();
  const attacks: AdversaryAttack[] = [];
  let section = "passive";
  let cur: { key: string; trait: AdversaryTrait } | null = null;

  const close = () => {
    if (!cur) return;
    const text = repairSpacing(cur.trait.text)
      .replace(/\s*\n\s*/g, " ")
      .replace(/\s{2,}/g, " ")
      .trim();
    cur.trait.text = text;
    const existing = traits.get(cur.key);
    if (existing) {
      if (text.length > existing.text.length) existing.text = text;
    } else traits.set(cur.key, cur.trait);
    cur = null;
  };

  for (const seg of t.split(/(?<=\.)\s+/)) {
    let s = seg.trim();
    if (!s) continue;
    // consume any leading section headers
    let guard = 0;
    while (guard++ < 4) {
      const hm = /^(ACTIONS|REACTIONS|SPECIAL)\b[\s.,]*(?![A-Za-z])/.exec(s);
      if (hm) {
        section = hm[1]!.toLowerCase();
        s = s.slice(hm[0].length).trim();
        continue;
      }
      // glued header directly followed by the ALL-CAPS item lead
      const gm =
        /^(ACTIONS|REACTIONS|SPECIAL)(?=[A-Z][A-Z'’\-]*(?:\s|\.|\())/.exec(s);
      if (gm) {
        section = gm[1]!.toLowerCase();
        s = s.slice(gm[0].length).trim();
        continue;
      }
      break;
    }
    if (!s) continue;
    const lm = ITEM_LEAD.exec(s);
    if (lm) {
      close();
      const rawName = lm[1]!.replace(/\s*\([^)]*\)\s*$/, "").trim();
      const name = toDisplayName(rawName);
      cur = {
        key: normalizeName(name),
        trait: { name, text: s.slice(lm[0].length).trim() },
      };
      continue;
    }
    if (cur) cur.trait.text += " " + s;
    else if (section === "passive") cur = null;
  }
  close();

  const out: {
    traits: Map<string, AdversaryTrait>;
    attacks: AdversaryAttack[];
  } = { traits, attacks };
  const pendingAttacks: AdversaryAttack[] = [];
  for (const trait of traits.values()) {
    const am =
      /(Melee or Ranged|Melee|Ranged)\s+Weapon\s+Attack\s*:?\s*([+-]\d+)\s*to hit([\s\S]*)/.exec(
        trait.text,
      );
    if (!am) continue;
    const kind = am[1]!
      .toLowerCase()
      .replace(/ /g, " ") as AdversaryAttack["kind"];
    const tail = am[3] ?? "";
    const dmg = /Hit:\s*(.+?)(?=\.\s|$)/s.exec(tail);
    pendingAttacks.push({
      name: trait.name,
      kind,
      toHit: Number(am[2]!),
      damage: dmg ? dmg[1]!.replace(/\s+/g, " ").trim() : tail.trim(),
      text: trait.text,
    });
  }
  for (const atk of pendingAttacks) traits.delete(normalizeName(atk.name));
  void out;
  void attacks;
  return { traits, attacks: pendingAttacks };
}

/** Extract adversary stat blocks from a LOTR Core flow document. */
export function extractAdversaries(
  flow: FlowPage[],
  fingerprint: string,
  opts: AdversaryOpts,
): AdversaryExtractResult {
  void fingerprint;
  const warnings: Warning[] = [];
  const found = findBlocks(flow);

  let adversaries: ExtractedAdversary[] = found.flatMap((f) => {
    const entryWarnings: Warning[] = [];
    const raw = f.blocks.map((b) => b.text.trim()).join("\n");
    // Numeric values can touch their labels; normalize once for both
    // stat parsing and the boundary between challenge and passive traits.
    const t = repairSpacing(raw).replace(
      /(ARMOUR?\s*CLASS|HIT POINTS|SPEED|CHALLENGE)(?=\d)/g,
      "$1 ",
    );
    const { scores, missing, headerFound } = parseScores(t);
    if (!headerFound || missing.length > 0 || Object.keys(scores).length < 6)
      entryWarnings.push({
        code: "adversary.incomplete_scores",
        message: `Ability values missing for: ${missing.join(", ") || "header incomplete"}`,
      });
    const stats = parseStats(t);
    // Heading size alone also matches ordinary chapter prose.
    if (!headerFound && !(stats.armor_class && stats.hit_points)) return [];
    const ch = /CHALLENGE\s+\d+(?:\/\d+)?\s*(?:\([^)]*\))?/.exec(t);
    const rest = ch ? t.slice(ch.index + ch[0].length) : t;
    const { traits, attacks } = parseItems(rest);
    return {
      name: f.name,
      scores,
      stats,
      traits: [...traits.values()],
      attacks,
      biography: "",
      pages: [...f.pages].sort((a, z) => a - z),
      warnings: entryWarnings,
    };
  });

  if (opts.name) {
    adversaries = adversaries.filter(
      (a) => normalizeName(a.name) === normalizeName(opts.name!),
    );
    if (adversaries.length === 0)
      warnings.push({
        code: "adversary.not_found",
        message: `Adversary "${opts.name}" not found among ${found.length} detected`,
      });
  }
  return {
    adversaries,
    warnings,
    stats: { adversaries: adversaries.length },
  };
}
