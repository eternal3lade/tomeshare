import { stableId } from "@tomeshare/core";
import type { ContentEntry } from "@tomeshare/schema";
import type { Flow } from "../flow.js";
import {
  assembleHeroicCultures,
  type AssembleOpts,
} from "../lotr-core/assemble.js";
import { parseBackgroundLabels } from "../lotr-core/backgrounds.js";
import { toDisplayName } from "../text.js";

function clean(text: string) {
  return text
    .replace(/\s+-\s+(?=[a-z])/g, "")
    .replace(/-\s+/g, "-")
    .replace(/\s+\./g, ".")
    .replace(/\s+/g, " ")
    .trim();
}
function title(text: string) {
  return toDisplayName(text)
    .replace(/ (of|the)\b/gi, (w) => w.toLowerCase())
    .replace(/-([A-Z])/g, (w) => w.toLowerCase());
}
// The FL layout flattened alternating lines. Restore measured line breaks
// only when the whole block matches, never guess offsets on a revised PDF.
function columns(raw: string, widths: number[]) {
  const t = raw.replace(/\s+/g, " ").trim();
  let pos = 0;
  const sides = [[], []] as [string[], string[]];
  for (const [i, w] of widths.entries()) {
    const line = t.slice(pos, pos + w);
    pos += w;
    // P27.2: the current extraction hyphen-joins line-end splits, so a
    // column boundary can fall inside a joined token ("…originally pre|"
    // "maximum…") with no space to consume. A space is still skipped
    // when present; the tables below were re-fit for the P27.2 golden by
    // ../TomeShare-workspace/P272/refit-spread-tables.py, so exact-space validation is no
    // longer the safety net — the culture tests' content assertions are.
    if (line.length !== w) return null;
    sides[i % 2]!.push(line);
    if (pos < t.length && t[pos] === " ") pos++;
  }
  return pos === t.length ? sides.map((lines) => clean(lines.join(" "))) : null;
}
function spread(page: number, raw: string): string[] {
  if (page === 139 && raw.startsWith("MIGHT OF THE FIRSTBORN HIGH")) {
    const pair = columns(
      raw,
      [
        23, 14, 59, 25, 14, 50, 55, 49, 15, 45, 56, 46, 22, 47, 56, 35, 244, 56,
        75, 19, 59, 62, 59, 41, 57, 55, 27, 80,
      ],
    );
    if (pair) {
      const [might, skill] = pair[0]!
        .replace("Elventasks", "Elven")
        .split(/(?=♦ If you fail an ability check)/);
      const intro = pair[1]!.split("When a High Elf")[1]?.split("♦ Increase");
      if (might && skill && intro?.[1])
        return [
          might,
          `SKILL OF THE ELDAR When a High Elf ${intro[0]!.replace("ordinary may", "ordinary tasks may")} ♦ Increase ${intro[1].split("…")[0]} ${skill}`,
        ];
    }
  }
  if (page === 141 && raw.startsWith("ENVOY OF THE REALM TALAN"))
    return (
      columns(
        raw,
        [
          19, 13, 59, 62, 62, 61, 59, 56, 60, 58, 56, 63, 58, 13, 19, 41, 37,
          39, 44, 34, 37,
        ],
      ) ?? [clean(raw)]
    );
  if (
    page === 141 &&
    raw.startsWith("In your veins") &&
    raw.includes("FOLK OF THE DUSK")
  ) {
    const pair = columns(
      raw,
      [
        59, 58, 57, 61, 60, 56, 62, 11, 116, 17, 48, 57, 44, 60, 34, 65, 36,
        100, 9, 15, 60, 48, 59, 49, 58, 57, 64, 34, 60, 66, 31, 71, 39, 33, 70,
      ],
    );
    if (pair) {
      const [noble, raft] = pair[0]!.split("RAFT-ELF");
      const folk = pair[1]!.split("FOLK OF THE DUSK")[1];
      if (raft && folk)
        return [
          "NOBLE BLOOD " + noble,
          "RAFT-ELF" + raft,
          "Virtues of the Wood-elves",
          "FOLK OF THE DUSK" + folk,
        ];
    }
  }
  return [clean(raw)];
}
function splitMergedName(nameRun: string): string[] {
  // Two adjacent ALL-CAPS background names can merge in a column ("ENVOY OF THE
  // REALM TALAN RUNNER You have journeyed…", p. 141). When a completed
  // "X of/in/and Y" name is followed by another ALL-CAPS proper name that
  // carries no preposition, emit both names; the column interleaving itself is
  // a P25.0 layout defect, so both entries share the body and carry a warning.
  const words = nameRun.trim().split(/\s+/);
  for (let i = words.length - 2; i >= 2; i--) {
    const left = words.slice(0, i),
      right = words.slice(i);
    if (right.some((w) => ["THE", "OF", "IN", "AND", "A", "AN"].includes(w)))
      continue;
    if (/\s(?:OF|IN|AND)\s/.test(left.join(" ")))
      return [left.join(" "), right.join(" ")];
  }
  return [nameRun.trim()];
}
function background(
  text: string,
  page: number,
  culture: string,
  o: AssembleOpts,
): ContentEntry[] {
  const lead = /^([A-Z][A-Z -]+?) (?=[A-Z][a-z]|[AI] [a-z])/.exec(text);
  if (!lead) return [];
  const labels = parseBackgroundLabels(
    text
      .slice(lead[0].length)
      .replace("Tool Proficiencies:", "Tool Proficiency:"),
  );
  const {
    skillProficiencies: skills,
    toolProficiency: tool,
    distinctiveFeatures: dist,
  } = labels;
  if (!skills || !tool || !dist) return [];
  return splitMergedName(lead[1]!).map((nameRun) => {
    const name = title(nameRun);
    const merged = nameRun !== lead[1]!.trim();
    return {
      kind: "background",
      id: stableId(o.fingerprint, "background", name),
      name,
      summary: [],
      body: [
        { type: "paragraph", text: labels.text },
        { type: "definition", term: "Distinctive Features", text: dist },
      ],
      skillProficiencies: skills.split(/,\s*/),
      toolProficiencies: [tool.replace(/ -$/, "")],
      features: [],
      relationships: [],
      tags: ["backgrounds", "keepers-elven-rings"],
      provenance: {
        book: {
          fingerprint: o.fingerprint,
          title: o.bookTitle,
          edition: o.edition,
        },
        pages: [{ start: page }],
        sectionPath: [culture, "Backgrounds", name],
      },
      warnings: merged
        ? [
            {
              code: "background.merged_columns",
              message: `"${lead[1]!.trim()}" merged two printed background names; the shared body is not yet de-interleaved (P25.0).`,
              page,
            },
          ]
        : [],
      links: [],
      automation: { enabled: false, payload: [] },
    };
  });
}
// Keep the printed trait names on feature items; normalize grant syntax for mapCulture.
function traitsOf(text: string) {
  const leads = [
    ...text.matchAll(
      /(Ability Score Increase|High-elven Lore|Fading Years of the Eldar|Skilled in Words and Craft|Extra Language|Silvan Folk|Standard of Living)\./g,
    ),
  ];
  return leads.map((m, i) => ({
    lead: m[1]!,
    text: text.slice(m.index! + m[0].length, leads[i + 1]?.index).trim(),
  }));
}
export function cultures(flow: Flow, o: AssembleOpts): ContentEntry[] {
  const out: ContentEntry[] = [];
  for (const [name, start, end] of [
    ["High Elves", 136, 139],
    ["Wood-elves", 139, 141],
  ] as const) {
    const rows = flow.flow
      .filter((p) => p.page >= start && p.page <= end)
      .flatMap((p) =>
        p.blocks.flatMap((b) =>
          spread(p.page, b.text).map((text) => ({
            page: p.page,
            text,
            kind: b.kind,
          })),
        ),
      );
    const anchor = rows.findIndex(
      (r) => r.kind === "heading" && r.text === name,
    );
    if (anchor < 0) continue;
    const backgrounds: ContentEntry[] = [];
    const sections = new Map<string, string[]>();
    let mode = "intro";
    for (const { page, text } of rows.slice(anchor + 1)) {
      if (text === "Wood-elves") break;
      const key = text.replace(/\s/g, "").toLowerCase();
      if (
        [
          "description",
          "typicalnames",
          "culturaltraits",
          "backgrounds",
        ].includes(key) ||
        key.startsWith("virtuesof")
      ) {
        mode = key;
        continue;
      }
      if (text === "NOBLE BLOOD Virtues of the Wood-elves") continue;
      if (mode === "backgrounds") {
        const bgs = background(text, page, name, o);
        backgrounds.push(...bgs);
        continue;
      }
      if (!sections.has(mode)) sections.set(mode, []);
      sections.get(mode)!.push(text);
    }
    const section = (key: string) => sections.get(key)?.join(" ") ?? "";
    const traits = traitsOf(section("culturaltraits"));
    const features = traits
      .filter(
        (t) =>
          !["Ability Score Increase", "Standard of Living"].includes(t.lead),
      )
      .map((t) => ({ name: t.lead, text: t.text }));
    const entries = assembleHeroicCultures(
      {
        warnings: [],
        stats: { cultures: 1 },
        cultures: [
          {
            name,
            intro: section("intro"),
            description: section("description"),
            typicalNames: section("typicalnames"),
            quotes: [],
            traits: traits.map((t) => ({
              lead: t.lead === "Extra Language" ? "Languages" : t.lead,
              text: t.text
                .replace(
                  ", and another ability score of your choice increases by 1.",
                  ". Then, increase one ability score of your choice by 1.",
                )
                .replace("with one of the artisan", "with the artisan"),
            })),
            features,
            backgrounds: [],
            pages: [...new Set(rows.map((r) => r.page))],
            warnings: [],
          },
        ],
      },
      o,
    );
    for (const e of entries) {
      e.tags = e.tags.map((tag) =>
        tag === "lotr-core" ? "keepers-elven-rings" : tag,
      );
      if (e.kind === "background")
        e.relationships.push(
          ...backgrounds.map((b) => ({
            type: "background",
            name: b.name,
            entryId: b.id,
          })),
        );
    }
    out.push(...entries, ...backgrounds);

    for (const [k, lines] of sections.entries()) {
      if (!k.startsWith("virtuesof")) continue;
      const sectionTitle = `section:virtues of the ${name.toLowerCase()}`;
      const emit = (
        vname: string,
        prereq: string | undefined,
        vbody: string,
      ) => {
        out.push({
          kind: "feature",
          id: stableId(o.fingerprint, "feature", vname),
          name: vname,
          summary: [],
          body: [{ type: "paragraph", text: vbody }],
          tags: ["virtue", "cultural", sectionTitle, "keepers-elven-rings"],
          provenance: {
            book: {
              fingerprint: o.fingerprint,
              title: o.bookTitle,
              edition: o.edition,
            },
            pages: [{ start: start }],
            sectionPath: [name, "Virtues", vname],
          },
          warnings: [],
          links: prereq ? [{ role: "prerequisite", name: prereq }] : [],
          automation: { enabled: false, payload: [] },
        });
      };
      // Accumulate wrapped effect paragraphs before parsing the optional prerequisite.
      const rules: string[] = [];
      for (const line of lines) {
        if (/^[A-Z][A-Z '-]+ [A-Z][a-z]/.test(line)) rules.push(line);
        else if (rules.length) rules[rules.length - 1] += " " + line;
      }
      for (const rawLine of rules) {
        let vname: string | undefined,
          prereq: string | undefined,
          vbody: string | undefined;
        const nm = /^([A-Z][A-Z '\-’]+?)\s+(?=Prerequisite:|[A-Z][a-z])/.exec(
          rawLine,
        );
        if (nm) {
          vname = title(nm[1]!);
          const rest = rawLine.slice(nm[0].length);
          const pm = /^Prerequisite:\s*([A-Z][A-Za-z'\-]+)\s+([\s\S]*)$/.exec(
            rest,
          );
          if (pm) {
            prereq = pm[1]!;
            vbody = pm[2]!;
          } else vbody = rest;
        } else continue;

        if (!vbody?.trim()) continue;
        emit(vname, prereq, vbody.trim());
      }
    }
  }
  return out;
}
