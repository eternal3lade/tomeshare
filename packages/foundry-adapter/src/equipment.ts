import type { EquipmentEntry, Warning } from "@tomeshare/schema";
import {
  FLAG_KEY,
  formatCitation,
  MAPPER_VERSION,
  type DocumentPayload,
} from "./map.js";

// P14 equipment mapping. Only verified printed column layouts become native
// dnd5e Items: weapon rows (DAMAGE column schema) and armor rows whose
// ARMOUR CLASS column proves an absolute number. Everything else yields a
// journal reference plus a warning code — never a guessed Item. Damage
// formulas are carried exactly as printed using the flat-formula approach
// from adversary-attacks.ts (no invented ability additions).

type EquipmentEntryT = Extract<EquipmentEntry, { kind: "equipment" }>;

export type EquipmentMapping = {
  documents: DocumentPayload[];
  warnings: Warning[];
};

// Property tokens with an unambiguous dnd5e system key. Anything else is
// deferred: kept verbatim in structured flags, never guessed.
const PROPERTY_KEYS: Record<string, string> = {
  finesse: "fin",
  light: "lgt",
  heavy: "hvy",
  "two-handed": "two",
  reach: "rch",
  loading: "lod",
  thrown: "thr",
  ammunition: "amm",
};

const COIN_UNITS: Record<string, string> = {
  g: "gp",
  s: "sp",
  c: "cp",
};

const DAMAGE_RE =
  /^(\d+)d(\d+)(?:\s*([+-])\s*(\d+))?\s+(acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder)\b/i;
const AC_ABSOLUTE_RE =
  /^(\d+)(?:\s*\+\s*Dex\s*(?:mod(?:\.|ifier)?)?(?:\s*\(max\s*(\d+)\))?)?$/i;
const PRICE_RE = /^(\d+(?:\.\d+)?)\s*([gsc])$/i;
const WEIGHT_RE = /^(\d+(?:\.\d+)?|½|¾|\d+\s?\/\s?\d+)\s*(?:lbs?\.?|lb\.)\.?$/i;
const NONE_TOKENS = new Set(["", "-", "—", "–"]);

function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of text) {
    if (ch === "(") depth += 1;
    if (ch === ")") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      parts.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  parts.push(current);
  return parts
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && !NONE_TOKENS.has(p));
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function parseWeight(burden: string | undefined): {
  value?: number;
  warning?: string;
} {
  if (burden === undefined) return {};
  if (NONE_TOKENS.has(burden.trim())) return { value: 0 };
  const m = WEIGHT_RE.exec(burden.trim());
  if (!m) return { warning: "equipment.burden-unparsed" };
  let amount = m[1]!;
  amount = amount
    .replace("½", "0.5")
    .replace("¾", "0.75")
    .replace(/\s*\/\s*/, ".");
  const value = Number(amount);
  if (!Number.isFinite(value)) return { warning: "equipment.burden-unparsed" };
  return { value };
}

function parsePrice(price: string | undefined): {
  system?: { value: number; denomination: string };
  warning?: string;
} {
  if (price === undefined || NONE_TOKENS.has(price.trim())) return {};
  const m = PRICE_RE.exec(price.trim());
  if (!m) return { warning: "equipment.price-unparsed" };
  return {
    system: {
      value: Number(m[1]),
      denomination: COIN_UNITS[m[2]!.toLowerCase()]!,
    },
  };
}

function printedFields(entry: EquipmentEntryT): string[] {
  const lines: string[] = [];
  if (entry.price) lines.push(`Cost: ${entry.price}`);
  if (entry.burden) lines.push(`Weight: ${entry.burden}`);
  for (const [column, value] of Object.entries(entry.columns ?? {})) {
    lines.push(`${column}: ${value}`);
  }
  return lines;
}

function journalReference(
  entry: EquipmentEntryT,
  bundleId: string,
  warn: (code: string, message: string) => void,
): DocumentPayload {
  // Reference payloads keep printed text verbatim; parsing warnings are
  // still reported so the audit can see unproven value columns.
  const price = parsePrice(entry.price);
  if (price.warning) warn(price.warning, `price "${entry.price}" not numeric`);
  const weight = parseWeight(entry.burden);
  if (weight.warning)
    warn(weight.warning, `weight "${entry.burden}" not numeric`);
  const content = printedFields(entry);
  const html = `<p><em>${escapeHtml(formatCitation(entry.provenance))}</em></p>${content
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join("")}`;
  return {
    documentType: "JournalEntry",
    data: {
      name: entry.name,
      pages: [{ name: entry.name, text: { content: html } }],
      flags: buildFlags(entry, bundleId, {
        category: entry.category ?? null,
        price: entry.price ?? null,
        burden: entry.burden ?? null,
        columns: entry.columns,
      }),
    },
  };
}

function buildFlags(
  entry: EquipmentEntryT,
  bundleId: string,
  structured: Record<string, unknown>,
) {
  return {
    [FLAG_KEY]: {
      schemaVersion: 1,
      mapperVersion: MAPPER_VERSION,
      entryId: entry.id,
      bundleId,
      provenance: entry.provenance,
      source: formatCitation(entry.provenance),
      sourceKey: entry.provenance.sourceKey ?? null,
      structured,
    },
  };
}

export function mapEquipmentEntry(
  entry: EquipmentEntryT,
  bundleId: string,
): EquipmentMapping {
  // Structural entries may legitimately carry no columns object; treat that
  // as "no printed schema recorded" rather than crashing downstream readers.
  entry = { ...entry, columns: entry.columns ?? {} };
  const warnings: Warning[] = [];
  const warn = (code: string, message: string) =>
    warnings.push({
      code,
      message,
      page: entry.provenance.pages[0]?.start,
    });

  const category = entry.category ?? "";
  if (category === "") {
    warn("equipment.category-missing", "no printed column schema recorded");
    return { documents: [journalReference(entry, bundleId, warn)], warnings };
  }

  if (category === "weapon") return mapWeapon(entry, bundleId, warnings);
  if (category === "armor") return mapArmor(entry, bundleId, warnings);
  if (category === "gear") return mapGear(entry, bundleId, warnings);
  warn(
    "equipment.category-unmapped",
    `category "${category}" has no verified dnd5e Item mapping in P18`,
  );
  return { documents: [journalReference(entry, bundleId, warn)], warnings };
}

// Adventuring gear (arrows, backpacks, tools, …) has no richer printed
// schema than cost/burden, so it maps to a generic equipment Item: the item
// exists, is draggable, and carries exactly the printed columns — never a
// guessed armor class or weapon property.
function mapGear(
  entry: EquipmentEntryT,
  bundleId: string,
  warnings: Warning[],
): EquipmentMapping {
  const warn = (code: string, message: string) =>
    warnings.push({
      code,
      message,
      page: entry.provenance.pages[0]?.start,
    });
  const price = parsePrice(entry.price);
  const weight = parseWeight(entry.burden);
  if (price.warning) warn(price.warning, `price "${entry.price}" not numeric`);
  if (weight.warning)
    warn(weight.warning, `weight "${entry.burden}" not numeric`);
  const description = [
    `<p><em>${escapeHtml(formatCitation(entry.provenance))}</em></p>`,
    ...printedFields(entry)
      .filter((l) => !/^(cost|weight):/i.test(l))
      .map((line) => `<p>${escapeHtml(line)}</p>`),
  ];
  return {
    documents: [
      {
        documentType: "Item",
        data: {
          name: entry.name,
          type: "equipment",
          system: {
            description: { value: description.join("") },
            source: { custom: formatCitation(entry.provenance) },
            ...(price.system ? { price: price.system } : {}),
            ...(weight.value !== undefined ? { weight: weight.value } : {}),
            properties: [],
          },
          flags: buildFlags(entry, bundleId, {
            category: "gear",
            columns: entry.columns,
            price: entry.price ?? null,
            burden: entry.burden ?? null,
          }),
        },
      },
    ],
    warnings,
  };
}

function mapWeapon(
  entry: EquipmentEntryT,
  bundleId: string,
  warnings: Warning[],
): EquipmentMapping {
  const warn = (code: string, message: string) =>
    warnings.push({
      code,
      message,
      page: entry.provenance.pages[0]?.start,
    });
  const damageText = entry.columns["damage"] ?? "";
  const damage = DAMAGE_RE.exec(damageText.trim());
  if (!damage) {
    warn(
      "equipment.damage-unparsed",
      `damage column "${damageText}" is not a printed dice formula`,
    );
    return { documents: [journalReference(entry, bundleId, warn)], warnings };
  }
  const sign = damage[3] === "-" ? "-" : "";
  const bonus = damage[4] ? `${sign}${damage[4]}` : "";
  const damageType = damage[5]!.toLowerCase();
  const price = parsePrice(entry.price);
  const weight = parseWeight(entry.burden);
  if (price.warning) warn(price.warning, `price "${entry.price}" not numeric`);
  if (weight.warning)
    warn(weight.warning, `weight "${entry.burden}" not numeric`);

  const properties: string[] = [];
  const raw: string[] = [];
  let range: { normal: number; long: number } | undefined;
  let versatile: string | undefined;
  for (const token of splitTopLevel(entry.columns["properties"] ?? "")) {
    raw.push(token);
    const rangeMatch =
      /^(?:thrown|ammunition)\s*\(range\s*(\d+)\s*\/\s*(\d+)\)/i.exec(token);
    if (rangeMatch) {
      range = {
        normal: Number(rangeMatch[1]),
        long: Number(rangeMatch[2]),
      };
    }
    const versatileMatch = /^versatile\s*\((\d+d\d+)\)/i.exec(token);
    if (versatileMatch) versatile = versatileMatch[1]!;
    // Property keys match the base token before any parenthesized detail
    // (e.g. "ammunition" in "Ammunition (range 150/600)").
    const base = token.split("(")[0]!.trim().toLowerCase();
    const key = versatileMatch ? "ver" : PROPERTY_KEYS[base];
    if (key) properties.push(key);
    else
      warn(
        "equipment.property-deferred",
        `property "${token}" has no verified system key; kept printed`,
      );
  }

  const description = [
    `<p><em>${escapeHtml(formatCitation(entry.provenance))}</em></p>`,
    `<p>Damage: ${escapeHtml(damageText)}.</p>`,
  ];
  if (entry.columns["properties"])
    description.push(
      `<p>Properties: ${escapeHtml(entry.columns["properties"])}.</p>`,
    );

  // Proficiency tier comes from the printed section band captured during
  // extraction ("Martial Melee" etc.); the book prints no per-row column.
  // Ammunition proves a ranged weapon (thrown weapons stay melee, matching
  // the source's own "Melee or Ranged Weapon Attack" wording).
  const band = (entry.columns["proficiency"] ?? "").trim().toLowerCase();
  const martial = /^martial\b/.test(band);
  const ranged = properties.includes("amm");
  if (band.length === 0)
    warn(
      "equipment.proficiency-band-missing",
      "no section band in scope; defaulted to simple",
    );
  const weaponType = `${martial ? "martial" : "simple"}${ranged ? "R" : "M"}`;

  return {
    documents: [
      {
        documentType: "Item",
        data: {
          name: entry.name,
          type: "weapon",
          system: {
            description: { value: description.join("") },
            source: { custom: formatCitation(entry.provenance) },
            ...(price.system ? { price: price.system } : {}),
            ...(weight.value !== undefined ? { weight: weight.value } : {}),
            type: { value: weaponType },
            damage: {
              ...(versatile
                ? {
                    versatile: {
                      number: Number(versatile.split("d")[0]),
                      denomination: Number(versatile.split("d")[1]),
                      custom: { enabled: false },
                    },
                  }
                : {}),
              // dnd5e 6.x derives attack/damage rolls from damage.base only
              // (live-probed 6.1.2: flat value/parts are accepted but inert).
              base: {
                number: Number(damage[1]),
                denomination: Number(damage[2]),
                bonus,
                types: [damageType],
                custom: { enabled: false },
                scaling: { number: 1 },
              },
            },
            ...(properties.length > 0 ? { properties } : {}),
            ...(range
              ? {
                  // dnd5e 6.x stores normal range as range.value
                  // (live-probed: {normal} is dropped; Dagger's own entry
                  //  uses {value, long, units}).
                  range: { value: range.normal, long: range.long, units: "ft" },
                }
              : {}),
          },
          flags: buildFlags(entry, bundleId, {
            damagePrinted: damageText,
            properties: raw,
            ...(versatile ? { versatile } : {}),
            price: entry.price ?? null,
            burden: entry.burden ?? null,
          }),
        },
      },
    ],
    warnings,
  };
}

function mapArmor(
  entry: EquipmentEntryT,
  bundleId: string,
  warnings: Warning[],
): EquipmentMapping {
  const warn = (code: string, message: string) =>
    warnings.push({
      code,
      message,
      page: entry.provenance.pages[0]?.start,
    });
  const acText = (entry.columns["ac"] ?? "").trim();
  const ac = AC_ABSOLUTE_RE.exec(acText);
  // The book prints shields as a flat bonus ("+2"); dnd5e's shield items
  // carry that same number as their flat armor.value and add it to the
  // actor's AC separately (prepareBaseArmorClass separates equipment by
  // system.type.value === "shield"). Only the printed shield row gets
  // this reading — any other relative AC stays unproven and journalizes.
  const shield =
    !ac &&
    /^\+(\d+)$/.test(acText) &&
    /shield/i.test(entry.name) &&
    Number(/^\+(\d+)$/.exec(acText)![1]);
  if (!ac && !shield) {
    warn(
      "equipment.ac-not-absolute",
      `AC column "${acText}" is not an absolute printed number`,
    );
    return { documents: [journalReference(entry, bundleId, warn)], warnings };
  }
  // dnd5e classifies an equipped item as armor vs shield purely by
  // system.type.value; a shield typed as anything else becomes the
  // character's whole armor (AC dropped 10→2 in the field with the
  // earlier "heavy" guess — the 2026-12-21 lesson).
  const typeValue = shield
    ? "shield"
    : ac?.[2]
      ? "medium"
      : /dex/i.test(acText)
        ? "light"
        : "heavy";
  // system.type.baseItem is how dnd5e joins an item to a native armor for
  // proficiency (preparePhysicalData). Decoded from the live dnd5e 6.1.2
  // equipment24 pack (2026-12-21): Shield is {value:"shield", baseItem:
  // "shield", armor.value:2}; e.g. native Ring Mail is AC 14 and Chain Mail
  // 16 — the book's Mail Shirt (13), Ring-mail (15) and Coat of Mail (16)
  // are all near-misses, and a wrong baseItem silently imports the twin's
  // strength requirement and stealth penalty. The book prints neither, so no
  // row here has an unambiguous twin: baseItem stays unset on purpose.
  const price = parsePrice(entry.price);
  const weight = parseWeight(entry.burden);
  if (price.warning) warn(price.warning, `price "${entry.price}" not numeric`);
  if (weight.warning)
    warn(weight.warning, `weight "${entry.burden}" not numeric`);

  const description = [
    `<p><em>${escapeHtml(formatCitation(entry.provenance))}</em></p>`,
    `<p>Armour class: ${escapeHtml(acText)}.</p>`,
  ];
  if (entry.columns["fatigue"])
    description.push(
      `<p>Fatigue: ${escapeHtml(entry.columns["fatigue"])}.</p>`,
    );

  return {
    documents: [
      {
        documentType: "Item",
        data: {
          name: entry.name,
          type: "equipment",
          system: {
            description: { value: description.join("") },
            source: { custom: formatCitation(entry.provenance) },
            ...(price.system ? { price: price.system } : {}),
            ...(weight.value !== undefined ? { weight: weight.value } : {}),
            // dnd5e 6.x has no "armor" Item type; the flat armor.value is
            // the live-verified carrier for an absolute printed AC, and the
            // printed Dexterity rule selects the AC calculation. The module
            // clamps dex via type.value==="heavy" or a numeric armor.dex;
            // an uncapped printed rule stays null (NOT 0 — 0 zeroes the mod).
            type: { value: typeValue },
            armor: {
              value: ac ? Number(ac[1]) : shield,
              dex: ac?.[2] ? Number(ac[2]) : null,
            },
          },
          flags: buildFlags(entry, bundleId, {
            acPrinted: acText,
            ...(ac?.[2] ? { dexMax: Number(ac[2]) } : {}),
            fatigue: entry.columns["fatigue"] ?? null,
            price: entry.price ?? null,
            burden: entry.burden ?? null,
          }),
        },
      },
    ],
    warnings,
  };
}
