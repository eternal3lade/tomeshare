/**
 * P12 Background native Foundry adapter mapping: maps background content entries
 * to dnd5e Item (background) document payloads.
 */
import type { ContentEntry } from "@tomeshare/schema";
import {
  FLAG_KEY,
  MAPPER_VERSION,
  formatCitation,
  type DocumentPayload,
} from "./map.js";
import { blocksToHtml } from "./render.js";
import {
  advancementNodeId,
  normalizeProficiencyName,
  resolve,
} from "./progression.js";

export interface BackgroundMapOptions {
  skillKeys?: Record<string, string>;
  toolKeys?: Record<string, string>;
}

export function mapBackgroundEntry(
  entry: ContentEntry,
  bundleId: string,
  baseFlags: Record<string, unknown>,
  options: BackgroundMapOptions = {},
): DocumentPayload | null {
  if (entry.kind !== "background") return null;
  if (!entry.tags.includes("backgrounds")) return null; // culture backgrounds keep the culture path
  const source = formatCitation(entry.provenance);
  // The profile removes proficiency labels from the body. Keep the printed
  // values visible even when there is no native equivalent.
  const labels = [
    { term: "Skill Proficiencies", values: entry.skillProficiencies },
    { term: "Tool Proficiency", values: entry.toolProficiencies },
  ];
  const grants: string[] = [];
  const choices: { count: number; pool: string[] }[] = [];
  const manual: string[] = [];
  const mapProficiency = (category: "skills" | "tools", raw: string) => {
    const text = raw
      .trim()
      .replace(/^(?:or|and)\s+/i, "")
      .replace(/[.,;]+$/, "");
    const parts = /\bor\b/i.test(text)
      ? text.split(/\s*,\s*(?:or\s+)?|\s+or\s+/i)
      : [text];
    const keys = new Set<string>();
    for (const part of parts) {
      const key = proficiencyKey(category, part, options);
      if (!key) {
        manual.push(raw);
        return;
      }
      keys.add(key);
    }
    if (parts.length > 1 || [...keys].some((key) => key.endsWith(":*")))
      choices.push({ count: 1, pool: [...keys] });
    else grants.push(...keys);
  };
  for (const raw of entry.skillProficiencies) mapProficiency("skills", raw);
  for (const raw of entry.toolProficiencies) mapProficiency("tools", raw);
  const advancement: Record<string, object> = {};
  if (grants.length || choices.length) {
    const _id = advancementNodeId(entry.id, "proficiencies");
    advancement[_id] = {
      _id,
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
    description: {
      value: blocksToHtml([
        ...entry.body,
        ...labels
          .filter((l) => l.values.length)
          .map(({ term, values }) => ({
            type: "definition" as const,
            term,
            text: values.join("; "),
          })),
      ]),
    },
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
          structured: { manual },
          schemaVersion: 1,
          mapperVersion: MAPPER_VERSION,
          provenance: entry.provenance,
          source,
        },
      },
    },
  };
}
// dnd5e derives tool paths from equipment24 subtypes, not the item slug.
const toolKeys = new Map([
  ["land vehicles", "tool:vehicle:land"],
  ["water vehicles", "tool:vehicle:water"],
  ["navigator's tools", "tool:navg"],
  ["herbalism kit", "tool:herb"],
  ["potter's tools", "tool:art:potter"],
  ["woodcarver's tools", "tool:art:woodcarver"],
  ["cartographer's tools", "tool:art:cartographer"],
  ["gaming set", "tool:game:*"],
  ["musical instrument", "tool:music:*"],
]);
export function proficiencyKey(
  category: "skills" | "tools",
  name: string,
  options: BackgroundMapOptions = {},
) {
  const dynamicName = normalizeProficiencyName(name);
  const dynamicKey =
    category === "skills"
      ? options.skillKeys?.[dynamicName]
      : options.toolKeys?.[dynamicName];
  if (dynamicKey && /^[a-zA-Z0-9_-]+$/.test(dynamicKey))
    return `${category === "tools" ? "tool" : category}:${dynamicKey}`;
  const normalized = name
    .trim()
    .toLowerCase()
    .replace(/’/g, "'")
    .replace(/^a | of your choice$/g, "");
  return (
    (category === "tools" ? toolKeys.get(normalized) : undefined) ??
    resolve(category, normalized)
  );
}
