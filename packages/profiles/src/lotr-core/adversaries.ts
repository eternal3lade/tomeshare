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
 * Column-flow artifacts (P15 audit, all recovered without guessing):
 * - a running chapter title (lowercase, size ≈ 33, e.g. "trolls") splits
 *   a stat block mid-page; it is skipped unless the block's ACTIONS have
 *   already been collected (then it is a boundary again);
 * - when the ability header omits CHA, its value is dropped into the text
 *   ("one CHA target … 6 (-2) CLAWS", "CHA ACTIONS 10 (+0)", …); it is
 *   recovered from there, and the stray label/cell is stripped from the
 *   parsed text. Only when no value exists anywhere is an
 *   incomplete_scores warning emitted.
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
  reactions: AdversaryTrait[];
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

/** Every ALL-CAPS stat label. Used as the stop set for value grabs so a
 * glued trailing label can never bleed into the preceding field, and at
 * the same time as the capture list (P15 defect: label-glued stats). */
const STAT_STOPS = [
  "ARMOUR?\\s*CLASS",
  "HIT\\s+POINTS",
  "INITIATIVE",
  "SPEED",
  "SAVING\\s+THROWS",
  "SKILLS",
  "DAMAGE\\s+VULNERABILITIES",
  "DAMAGE\\s+RESISTANCES",
  "DAMAGE\\s+IMMUNITIES",
  "CONDITION\\s+IMMUNITIES",
  "SENSES",
  "LANGUAGES",
  "CHALLENGE",
  "ACTIONS",
  "REACTIONS",
];

function isStatHeading(b: FlowBlock): boolean {
  // Family stat headings are size-13 headings; in the beasts/creatures
  // sections the same role is played by size-13 subheads ("Wild Wolf",
  // "Hound of Sauron", "Nameless Thing"). Group titles are size-12.
  return (
    (b.kind === "heading" || b.kind === "subhead") &&
    b.size >= 12.5 &&
    b.size < 16 &&
    !isItemSection(b) &&
    b.text.trim().length > 2
  );
}
function isItemSection(b: FlowBlock): boolean {
  return /^(ACTIONS|REACTIONS|SPECIAL)$/.test(b.text.trim());
}
/** Running chapter titles ("trolls", "nameless things"): lowercase, size ≈ 33. */
function isChapterTitle(b: FlowBlock): boolean {
  return b.kind === "heading" && b.size >= 20;
}
function isBoundary(b: FlowBlock): boolean {
  if (isItemSection(b)) return false;
  if (isChapterTitle(b)) return false;
  return b.kind === "heading" || (b.kind === "subhead" && b.size >= 11.5);
}

/** A stray "CHA" column remnant whose text is flavor prose ("CHA Feared
 * by its own handlers … 7 (-2) to smash …"). Dropped from the parsed
 * item text; its value is read from the full block set beforehand. */
function isStrayChaFlavor(b: FlowBlock): boolean {
  const s = b.text.trim();
  if (!/^CHA\b/.test(s)) return false;
  return !/[A-Z][A-Z'’\-]{2,}\./.test(s) && !/Weapon Attack/i.test(s);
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
      let sawActions = false;
      const startPage = page.page;
      for (let pi = flow.indexOf(page); pi < flow.length && !done; pi++) {
        const pg = flow[pi]!;
        // Once the ACTIONS section has been collected the block's page is
        // closed: material on a later page belongs to the prose after the
        // block, not to the block itself.
        if (sawActions && pg.page !== startPage) {
          done = true;
          break;
        }
        const start = pi === flow.indexOf(page) ? i : 0;
        for (let bj = start; bj < pg.blocks.length; bj++) {
          const nb = pg.blocks[bj]!;
          if (nb !== b && isBoundary(nb)) {
            done = true;
            break;
          }
          if (nb !== b && isChapterTitle(nb)) {
            // column-flow artifact inside the block: skip it, unless the
            // ACTIONS have already been seen (then it ends the block).
            if (sawActions) {
              done = true;
              break;
            }
            continue;
          }
          blocks.push(nb);
          pages.add(pg.page);
          if (!sawActions && /(?:^|\s)(?:ACTIONS|REACTIONS)(?:\s|$)/.test(nb.text))
            sawActions = true;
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
  // Walk exactly one cell per header label: either "N (±M)", or — when
  // the book defers the value to a table (Nameless Thing) — a "Table NN"
  // cell. Stopping at the first non-cell keeps glued "ARMOUR CLASS 18"
  // material out of the walk.
  const cellRe =
    /(?:See\s+Table\s+\d+|Table\s+\d+|(-?\d+)\s*\(\s*[+-]\d+\s*\))/y;
  let pos = header.index + header[0].length;
  const cells: (number | null)[] = [];
  for (;;) {
    const gap = /\s+/y;
    gap.lastIndex = pos;
    const g = gap.exec(t);
    if (!g) break;
    cellRe.lastIndex = g.index + g[0].length;
    const c = cellRe.exec(t);
    if (!c) break;
    cells.push(c[1] === undefined ? null : Number(c[1]));
    pos = c.index + c[0].length;
  }
  const out: Record<string, number> = {};
  present.forEach((k, i) => {
    const v = cells[i];
    if (v !== undefined && v !== null) out[k] = v;
  });
  const missing = present.filter((k) => out[k] === undefined);
  if (!out.cha) {
    // Column flow drops the CHA header out of the header line; the label
    // survives in the text and its value follows it ("CHA ACTIONS 10 (+0)",
    // "one CHA target. Hit: … 6 (-2) CLAWS", "…successful 16 (+3)").
    const stray = /\bCHA\b[\s\S]{0,400}?(-?\d+)\s*\(\s*[+-]\d+\s*\)/.exec(t);
    if (
      stray &&
      !/ARMOUR?\s*CLASS|HIT\s+POINTS|STR\s+DEX\s+CON/.test(stray[0])
    ) {
      out.cha = Number(stray[1]);
      const mi = missing.indexOf("cha");
      if (mi >= 0) missing.splice(mi, 1);
    }
  }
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
  // Every value stops at ANY stat label: a glued trailing label can never
  // leak into the preceding field, and saves/resistances/etc. are captured
  // as their own fields (P15 defect: label-glued stats fields).
  const speed = grab(t, "SPEED", STAT_STOPS);
  if (speed) stats["speed"] = speed;
  const initiative = grab(t, "INITIATIVE", STAT_STOPS);
  if (initiative) stats["initiative"] = initiative;
  const savingThrows = grab(t, "SAVING THROWS", STAT_STOPS);
  if (savingThrows) stats["saving_throws"] = savingThrows;
  const skills = grab(t, "SKILLS", STAT_STOPS);
  if (skills) stats["skills"] = skills;
  const vulnerabilities = grab(t, "DAMAGE VULNERABILITIES", STAT_STOPS);
  if (vulnerabilities) stats["danger_vulnerabilities"] = vulnerabilities;
  const resistances = grab(t, "DAMAGE RESISTANCES", STAT_STOPS);
  if (resistances) stats["danger_resistances"] = resistances;
  const immunities = grab(t, "DAMAGE IMMUNITIES", STAT_STOPS);
  if (immunities) stats["danger_immunities"] = immunities;
  const conditionImmunities = grab(t, "CONDITION IMMUNITIES", STAT_STOPS);
  if (conditionImmunities) stats["condition_immunities"] = conditionImmunities;
  const senses = grab(t, "SENSES", STAT_STOPS);
  if (senses) stats["senses"] = senses;
  const languages = grab(t, "LANGUAGES", STAT_STOPS);
  if (languages) stats["languages"] = languages;
  const challenge = /CHALLENGE\s+(\d+(?:\/\d+)?(?:\s*\([^)]*\))?)/.exec(t);
  if (challenge) {
    const raw = challenge[1]!.replace(/\s+/g, " ").trim();
    stats["challenge"] = raw;
    // Parseable CR + proficiency bonus alongside the raw line (P15).
    const cr = /^(\d+(?:\/\d+)?)/.exec(raw);
    if (cr) stats["challenge_rating"] = cr[1]!;
    const pb = /proficiency bonus\s*\+(\d+)/i.exec(raw);
    if (pb) stats["proficiency_bonus"] = pb[1]!;
  } else {
    // "CHALLENGE See Table 06" (Nameless Thing): no printed CR.
    const deferred = /CHALLENGE\s+(See\s+Table\s+\d+)/i.exec(t);
    if (deferred) stats["challenge"] = deferred[1]!.replace(/\s+/g, " ").trim();
  }
  return stats;
}

function parseItems(rest: string): {
  traits: Map<string, AdversaryTrait>;
  attacks: AdversaryAttack[];
  reactions: Map<string, AdversaryTrait>;
} {
  // Isolate ACTIONS / REACTIONS headers even when glued ("ACTIONSMULTIATTACK.")
  const t = rest.replace(
    /(^|[\n.\s])(ACTIONS|REACTIONS|SPECIAL)(?=\s*[A-Z][A-Z'’\-]*(?:[.,\s(]|$))/g,
    (_m, pre: string, h: string) => `${pre}\n${h}\n`,
  );
  const traits = new Map<string, AdversaryTrait>();
  const reactions = new Map<string, AdversaryTrait>();
  const attacks: AdversaryAttack[] = [];
  let section = "passive";
  let cur: { key: string; trait: AdversaryTrait; section: string } | null =
    null;

  const close = () => {
    if (!cur) return;
    const text = repairSpacing(cur.trait.text)
      .replace(/\s*\n\s*/g, " ")
      .replace(/\s{2,}/g, " ")
      .trim();
    cur.trait.text = text;
    const target = cur.section === "reactions" ? reactions : traits;
    const existing = target.get(cur.key);
    if (existing) {
      if (text.length > existing.text.length) existing.text = text;
    } else target.set(cur.key, cur.trait);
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
        /^(ACTIONS|REACTIONS|SPECIAL)(?=[A-Z][A-Z'’\-]*(?:\.|\())/.exec(s);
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
        section,
      };
      continue;
    }
    if (cur) cur.trait.text += " " + s;
    else if (section === "passive") cur = null;
  }
  close();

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
  return { traits, attacks: pendingAttacks, reactions };
}

/** Insert a space between a stat label and a numeric value it was glued to. */
function delabel(t: string): string {
  return repairSpacing(t).replace(
    /(ARMOUR?\s*CLASS|HIT POINTS|INITIATIVE|SPEED|SAVING THROWS|SKILLS|DAMAGE VULNERABILITIES|DAMAGE RESISTANCES|DAMAGE IMMUNITIES|CONDITION IMMUNITIES|SENSES|LANGUAGES|CHALLENGE)(?=\d)/g,
    "$1 ",
  );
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
    // Scores must be read from the full block set (a stray CHA column can
    // exist only in blocks dropped as flavor for the item text).
    const rawAll = f.blocks.map((b) => b.text.trim()).join("\n");
    const raw = f.blocks
      .filter((b) => !isStrayChaFlavor(b))
      .map((b) => b.text.trim())
      .join("\n");
    // Numeric values can touch their labels; normalize once for both
    // stat parsing and the boundary between challenge and passive traits.
    const t = delabel(raw);
    const { scores, missing, headerFound } = parseScores(delabel(rawAll));
    if (!headerFound || missing.length > 0 || Object.keys(scores).length < 6)
      entryWarnings.push({
        code: "adversary.incomplete_scores",
        message: `Ability values missing for: ${missing.join(", ") || "header incomplete"}`,
      });
    const stats = parseStats(t);
    // Heading size alone also matches ordinary chapter prose.
    if (!headerFound && !(stats.armor_class && stats.hit_points)) return [];
    // After scores are read, stray ability headers/cells are pure noise in
    // the item text ("one CHA target", "… 6 (-2) CLAWS", "successful 16 (+3)").
    const clean = t
      .replace(/\bCHA\b/g, " ")
      .replace(/\s-?\d+\s*\(\s*[+-]\d+\s*\)/g, " ")
      .replace(/[ \t]{2,}/g, " ");
    const ch = /CHALLENGE\s+\d+(?:\/\d+)?\s*(?:\([^)]*\))?/.exec(clean);
    const chDeferred = ch ? null : /CHALLENGE\s+See\s+Table\s+\d+/i.exec(clean);
    const cut = ch ?? chDeferred;
    const rest = cut ? clean.slice(cut.index + cut[0].length) : clean;
    const { traits, attacks, reactions } = parseItems(rest);
    return {
      name: f.name,
      scores,
      stats,
      traits: [...traits.values()],
      attacks,
      reactions: [...reactions.values()],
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
