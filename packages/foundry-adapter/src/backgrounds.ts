/**
 * P12 Background native Foundry adapter mapping: maps background content entries
 * to dnd5e Item (background) document payloads.
 */
import type { ContentEntry } from "@tomeshare/schema";
import { FLAG_KEY, formatCitation, type DocumentPayload } from "./map.js";
import { blocksToHtml } from "./render.js";
import { advancementNodeId, resolve } from "./progression.js";

export function mapBackgroundEntry(
  entry: ContentEntry,
  bundleId: string,
  baseFlags: Record<string, unknown>,
): DocumentPayload | null {
  if (entry.kind !== "background") return null;
  if (!entry.tags.includes("backgrounds")) return null; // culture backgrounds keep the culture path
  const source = formatCitation(entry.provenance);
  // A background's printed proficiencies become one mechanical Trait node
  // (origins24 shape, verified against the live dnd5e 6.1.2 pack:
  // {mode, allowReplacements, grants, choices:[{count,pool}]}).
  // Cross-system translation (documented in docs/P12_REPORT.md): the book's
  // Explore/Old Lore/Hunting map to their nearest dnd5e analogues via the
  // shared table; names dnd5e has no key for (Riddle, Travel, unlisted
  // tools) stay as printed prose in the description — never invented onto
  // the model. "X or Y" strings (a choice, kept whole by the profile's
  // list()) become a bounded choice pool.
  const grants: string[] = [];
  const choices: { count: number; pool: string[] }[] = [];
  const mapProficiency = (category: string, raw: string) => {
    const text = raw
      .replace(/^\s*(?:or|and)\s+/i, "")
      .replace(/[.,;]+\s*$/, "")
      .trim();
    if (
      category === "tools" &&
      /musical instrument/i.test(text) &&
      /choice/i.test(raw)
    ) {
      choices.push({ count: 1, pool: ["tool:mus:*"] });
      return;
    }
    const parts = /\bor\b/i.test(text)
      ? text
          .split(/\s*,\s*(?:and\s+|or\s+)?|\s+or\s+|\s+and\s+/i)
          .map((p) => p.replace(/[.,;]+\s*$/, "").trim())
          .filter(Boolean)
      : [text];
    const keys = parts
      .map((part) => resolve(category, part))
      .filter((key): key is string => !!key);
    if (!keys.length) return;
    if (parts.length > 1) choices.push({ count: 1, pool: [...new Set(keys)] });
    else for (const key of keys) grants.push(key);
  };
  for (const raw of entry.skillProficiencies) mapProficiency("skills", raw);
  for (const raw of entry.toolProficiencies) mapProficiency("tools", raw);
  const advancement: Record<string, object> = {};
  if (grants.length || choices.length) {
    advancement["1"] = {
      _id: advancementNodeId(entry.id, "proficiencies"),
      name: "Proficiencies",
      level: 0,
      type: "Trait",
      configuration: {
        mode: "default",
        allowReplacements: false,
        grants: [...new Set(grants)],
        choices,
      },
    };
  }
  const system: Record<string, unknown> = {
    description: { value: blocksToHtml(entry.body) },
    advancement,
    source: { custom: source },
    identifier: entry.id,
  };
  return {
    documentType: "Item",
    data: {
      name: entry.name,
      type: "background",
      system,
      flags: {
        ...baseFlags,
        [FLAG_KEY]: {
          ...((baseFlags?.[FLAG_KEY] as object) ?? {}),
          entryId: `${entry.id}:background`,
          bundleId,
        },
      },
    },
  };
}
