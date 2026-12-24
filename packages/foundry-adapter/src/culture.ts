import type { ContentEntry } from "@tomeshare/schema";
import { formatCitation, MAPPER_VERSION } from "./map.js";
import { blocksToHtml } from "./render.js";

type Kind = "skills" | "languages" | "weapon" | "tool";
export interface CultureOptions {
  /** Return a verified, registered full Trait key, never a guessed slug. */
  resolveTrait?: (kind: Kind, name: string) => string | undefined;
  /** Complete, eligible feat UUIDs for this culture only. Omit if unresolved. */
  culturalVirtues?: (cultureId: string) => readonly string[] | undefined;
}
const stock: Record<Kind, Record<string, string>> = {
  skills: {
    acrobatics: "acr",
    "animal handling": "ani",
    arcana: "arc",
    athletics: "ath",
    deception: "dec",
    history: "his",
    insight: "ins",
    intimidation: "itm",
    investigation: "inv",
    medicine: "med",
    nature: "nat",
    perception: "prc",
    performance: "prf",
    persuasion: "per",
    religion: "rel",
    "sleight of hand": "slt",
    stealth: "ste",
    survival: "sur",
  },
  languages: {
    common: "standard:common",
    dwarvish: "standard:dwarvish",
    elvish: "standard:elvish",
    halfling: "standard:halfling",
  },
  weapon: {
    "battle axe": "mar:battleaxe",
    battleaxe: "mar:battleaxe",
    "great axe": "mar:greataxe",
    greataxe: "mar:greataxe",
  },
  tool: {
    "jeweller's tools": "art:jeweler",
    "jeweler's tools": "art:jeweler",
    "mason's tools": "art:mason",
    "smith's tools": "art:smith",
  },
};
function names(text: string) {
  return text.split(/,\s*(?:(?:and|or) )?| (?:and|or) /i).map((n) => n.trim());
}
type Advancement = {
  _id: string;
  type: string;
  level: number;
  configuration: Record<string, unknown>;
  value: Record<string, never>;
  name: string;
};
/** Companion to the reference journal. Never consume suggested background proficiencies. */
export function mapCulture(
  entry: ContentEntry,
  bundleId: string,
  options: CultureOptions = {},
) {
  if (entry.kind !== "background" || !entry.tags.includes("heroic-culture"))
    return null;
  const advancement: Advancement[] = [];
  const add = (
    type: string,
    title: string,
    configuration: Record<string, unknown>,
  ) =>
    advancement.push({
      _id: `tsCulture${String(advancement.length).padStart(7, "0")}`,
      type,
      name: title,
      level: 0,
      configuration,
      value: {},
    });
  const manual = new Set<string>();
  const printedLanguages = new Set<string>();
  const sizes = new Set<string>(),
    speeds = new Set<number>();
  const granted = new Set<string>();
  function resolve(kind: Kind, name: string) {
    const key = options.resolveTrait?.(kind, name);
    if (key?.startsWith(`${kind}:`) && /^[\w-]+(?::[\w-]+)+$/.test(key))
      return key;
    const id = stock[kind][name.toLowerCase().replaceAll("’", "'")];
    if (typeof id === "string") return `${kind}:${id}`;
  }
  function trait(title: string, kinds: Kind[], list: string[], count = 0) {
    const pool = new Set<string>();
    for (const name of list) {
      const key = kinds.map((kind) => resolve(kind, name)).find(Boolean);
      if (!key) manual.add(name);
      else if (count || !granted.has(key)) pool.add(key);
    }
    if (count && (pool.size !== list.length || pool.size < count)) {
      manual.add(title);
      return;
    }
    if (!pool.size) return;
    if (!count) pool.forEach((key) => granted.add(key));
    add("Trait", title, {
      mode: "default",
      allowReplacements: false,
      grants: count ? [] : [...pool],
      choices: count ? [{ count, pool: [...pool] }] : [],
    });
  }
  let active = false;
  for (const block of entry.body) {
    if (block.type === "heading") {
      if (active) break;
      active = block.text.toLowerCase() === "cultural traits";
      continue;
    }
    if (!active || block.type !== "definition") continue;
    const label = block.term.toLowerCase();
    if (/^subculture|^background/.test(label)) {
      manual.add(block.term);
      break;
    }
    if (label === "ability score increase") {
      const match =
        /^Your (.+?) scores? (?:each )?increases? by ([12])\.( Then, increase one ability score of your choice by 1\.)?$/i.exec(
          block.text.trim(),
        );
      const abilities = names(match?.[1] ?? "").map((n) => n.toLowerCase());
      if (
        !match ||
        !abilities.every((n) =>
          /^(strength|dexterity|constitution|intelligence|wisdom|charisma)$/.test(
            n,
          ),
        )
      )
        manual.add(block.term);
      else
        add("AbilityScoreImprovement", block.term, {
          points: match[3] ? 1 : 0,
          cap: 2,
          locked: [],
          fixed: Object.fromEntries(
            abilities.map((n) => [n.slice(0, 3), Number(match[2])]),
          ),
        });
      continue;
    }
    for (const sentence of block.text.split(/\.\s+|\.$/)) {
      if (
        label === "starting virtue" &&
        /^You gain one cultural virtue of your choice(?: \(see page \d+\))?$/i.test(
          sentence,
        )
      ) {
        const items = [...new Set(options.culturalVirtues?.(entry.id))];
        if (
          items.length &&
          items.every((uuid) =>
            /^(?:Compendium\.[\w-]+\.[\w-]+\.)?Item\.[a-zA-Z0-9]{16}$/.test(
              uuid,
            ),
          )
        )
          add("ItemChoice", block.term, {
            type: "feat",
            allowDrops: false,
            choices: { 0: { count: 1, replacement: false } },
            pool: items.map((uuid, sort) => ({ uuid, sort })),
          });
        else manual.add(block.term);
        continue;
      }
      const skill =
        /^You have proficiency in the (.+?) skill(?:, and .*)?$/i.exec(
          sentence,
        )?.[1];
      const choice =
        /^You have proficiency in (one|two) of the following skills of your choice: (.+)$/i.exec(
          sentence,
        );
      const tools =
        /^You have proficiency with the artisan[’']s tools of your choice: (.+)$/i.exec(
          sentence,
        )?.[1];
      const equipment = /^You have proficiency with (?:the )?(.+)$/i.exec(
        sentence,
      )?.[1];
      const languages =
        label === "languages" &&
        /^You (?:can )?speak, read,? and write ([^,]+)(?:,.*)?$/i.exec(
          sentence,
        )?.[1];
      if (skill) trait(block.term, ["skills"], [skill]);
      else if (choice)
        trait(
          block.term,
          ["skills"],
          names(choice[2]!),
          choice[1]?.toLowerCase() === "two" ? 2 : 1,
        );
      else if (tools) trait(block.term, ["tool"], names(tools), 1);
      else if (equipment && !/\bor\b|choice/i.test(equipment))
        trait(block.term, ["weapon", "tool"], names(equipment));
      else if (languages && !/\bor\b|choice/i.test(languages)) {
        const list = names(languages);
        const unresolved = list.filter(
          (n) => !resolve("languages", n) && n.length > 1 && n.length < 40,
        );
        // Book languages the running system does not know stay as printed;
        // the creator applies them as free-text custom languages on the sheet.
        for (const name of unresolved) printedLanguages.add(name);
        const known = list.filter((n) => !unresolved.includes(n));
        if (known.length) trait(block.term, ["languages"], known);
      } else if (/proficiency (?:in|with)/i.test(sentence))
        manual.add(block.term);
      if (label === "size") {
        const size = /^Your size is (Medium|Small)$/i.exec(sentence)?.[1];
        if (size) sizes.add(size.toLowerCase() === "small" ? "sm" : "med");
      }
      if (label === "speed") {
        const speed = /^Your (?:base )?walking speed is ([1-9]\d?) feet$/i.exec(
          sentence,
        )?.[1];
        if (speed) speeds.add(Number(speed));
      }
    }
  }
  if (sizes.size === 1) add("Size", "Size", { sizes: [...sizes] });
  else manual.add("Size");
  if (speeds.size !== 1) manual.add("Speed");
  const source = formatCitation(entry.provenance);
  return {
    documentType: "Item" as const,
    data: {
      name: entry.name,
      type: "race",
      system: {
        description: { value: blocksToHtml(entry.body) },
        source: { custom: source },
        advancement: Object.fromEntries(advancement.map((x) => [x._id, x])),
        ...(speeds.size === 1
          ? {
              movement: {
                units: "ft",
                speeds: { walk: String([...speeds][0]) },
              },
            }
          : {}),
      },
      flags: {
        tomeshare: {
          entryId: `${entry.id}:culture`,
          schemaVersion: 1,
          mapperVersion: MAPPER_VERSION,
          bundleId,
          source,
          provenance: entry.provenance,
          structured: {
            parentId: entry.id,
            manual: [...manual],
            ...(printedLanguages.size
              ? { languages: [...printedLanguages] }
              : {}),
          },
        },
      },
    },
  };
}
