/**
 | P12 Backgrounds extraction: extracts background suggestions with
 | skill proficiencies, tool proficiencies, and distinctive features
 | from heroic culture background sections.
 */
import { stableId } from "@tomeshare/core";
import type { ContentEntry } from "@tomeshare/schema";
import type { FlowPage } from "../flow.js";
import { reglueLines, repairSpacing } from "../text.js";
import { toTitleName } from "./heroic-cultures.js";

// Background leads are printed as a standalone all-caps name followed by a
// space and a capitalized sentence ("BY HAMMER AND ANVIL Your parents…"),
// unlike feature leads which glue to the text; matchAllCapsLead rejects the
// spaced form, so backgrounds need their own pattern. Sidebar leads in the
// same chapter never print the Skill Proficiencies label and are filtered
// downstream.
const BG_LEAD =
  /^([A-Z][A-Z'’\-]*(?:[ \-][A-Z][A-Z'’\-]*)*)(?=[.:]|$|[ ]?[A-Z][a-z])/;
function matchBackgroundLead(s: string): { lead: string; rest: string } | null {
  const m = BG_LEAD.exec(s);
  if (!m || !m[1]) return null;
  const lead = m[1].trim();
  if (!/ /.test(lead) && lead.length < 4) return null;
  if (/^(SKILL|TOOL|DISTINCTIVE)/.test(lead)) return null;
  return {
    lead,
    rest: s
      .slice(m[0].length)
      .replace(/^[.:]\s*/, "")
      .trim(),
  };
}

export type BackgroundSuggestion = {
  name: string;
  text: string;
  skillProficiencies?: string;
  toolProficiency?: string;
  distinctiveFeatures?: string;
};

/** Split printed prose from "Skill Proficiencies:" / "Tool Proficiency:" /
"Distinctive Features:" label spans. Each span ends at the next label. */
export function parseBackgroundLabels(
  text: string,
): Omit<BackgroundSuggestion, "name"> {
  const out: Omit<BackgroundSuggestion, "name"> = {
    text: text
      .replace(
        /(?:Skill Proficiencies|Tool Proficiency|Distinctive Features):[\s\S]*$/,
        "",
      )
      .trim(),
  };
  const labelRe = new RegExp(
    `(${LABELS.join("|")}):\\s*([\\s\\S]*?)\\s*(?=(?:${LABELS.join("|")}):|$)`,
    "g",
  );
  for (const m of text.matchAll(labelRe)) {
    const clean = (m[2] ?? "").trim().replace(/[.:\s]+$/, "");
    if (m[1] === "Skill Proficiencies") out.skillProficiencies = clean;
    else if (m[1] === "Tool Proficiency") out.toolProficiency = clean;
    else out.distinctiveFeatures = clean;
  }
  return out;
}

export function extractBackgrounds(text: string): BackgroundSuggestion[] {
  const open: { name: string; lines: string[] }[] = [];
  let cur: { name: string; lines: string[] } | null = null;
  for (const raw of text.split(/(?<=[.:])\s+/)) {
    const t = raw.trim();
    if (!t) continue;
    const m = matchBackgroundLead(t);
    if (m) {
      cur = { name: toTitleName(m.lead), lines: [m.rest] };
      open.push(cur);
      continue;
    }
    if (cur) cur.lines.push(t);
  }
  return open
    .map((b) => ({
      name: b.name,
      ...parseBackgroundLabels(repairSpacing(reglueLines(b.lines))),
    }))
    .filter((b) => b.name && (b.text || b.skillProficiencies));
}

/** A background located in the flow, with the page its lead was printed on. */
export interface FlowBackground extends BackgroundSuggestion {
  page: number;
}

// P12 flow path: the printed Backgrounds chapter is marked by the running
// header "backgrounds"; each real background is an ALL-CAPS-lead block that
// prints a "Skill Proficiencies:" label (sidebars in the same chapter do
// not). Page text is only ever joined for reading order — never stored in
// the repository.
const BG_HEADER = /^backgrounds?$/;
const LABELS = [
  "Skill Proficiencies",
  "Tool Proficiency",
  "Distinctive Features",
];

function isBackgroundPage(page: FlowPage): boolean {
  return page.blocks.some(
    (b) =>
      b.kind === "subhead" &&
      b.size >= 10 &&
      BG_HEADER.test(b.text.trim().toLowerCase()),
  );
}

function chapterText(page: FlowPage): string {
  return page.blocks
    .filter(
      (b) =>
        b.kind !== "subhead" &&
        b.text.trim() &&
        !/^[\d.]+$/.test(b.text.trim()) &&
        !BG_HEADER.test(b.text.trim().toLowerCase()),
    )
    .sort((a, b) => a.col - b.col || b.y - a.y)
    .map((b) => b.text.trim())
    .join(" ");
}

function list(s: string | undefined): string[] {
  if (!s) return [];
  // A string containing "or" expresses a choice, not a list of separate
  // proficiencies: keep it whole so the adapter can map it to a choice pool.
  if (/\bor\b/i.test(s)) return [s.trim()];
  return [
    ...new Set(
      s
        .split(/\s*,\s*|\s+and\s+/i)
        .map((x) => x.trim().replace(/\.$/, ""))
        .filter(Boolean),
    ),
  ];
}

export function extractBackgroundsFromFlow(flow: FlowPage[]): FlowBackground[] {
  const byName = new Map<string, FlowBackground>();
  let last: FlowBackground | undefined;
  for (const page of flow) {
    if (!isBackgroundPage(page)) {
      last = undefined;
      continue;
    }
    const blocks = page.blocks
      .filter(
        (b) =>
          b.kind !== "subhead" &&
          b.text.trim() &&
          !/^[\d.]+$/.test(b.text.trim()) &&
          !BG_HEADER.test(b.text.trim().toLowerCase()),
      )
      .sort((a, b) => a.col - b.col || b.y - a.y);
    for (const block of blocks) {
      const t = repairSpacing(block.text);
      for (const found of extractBackgrounds(t)) {
        const key = found.name.toLowerCase();
        const prev = byName.get(key);
        last = prev ?? { ...found, page: page.page };
        byName.set(key, last);
      }
      // A background's labels can print in a following block or on the
      // facing page; attach them to the last incomplete suggestion.
      if (
        last &&
        !last.skillProficiencies &&
        /Skill Profiances|Skill Proficiencies/.test(t)
      ) {
        const extra = parseBackgroundLabels(t);
        if (extra.skillProficiencies) {
          last.skillProficiencies = extra.skillProficiencies;
          if (extra.toolProficiency)
            last.toolProficiency = extra.toolProficiency;
          if (extra.distinctiveFeatures)
            last.distinctiveFeatures = extra.distinctiveFeatures;
          if (extra.text) last.text = `${last.text} ${extra.text}`.trim();
        }
      }
    }
  }
  return [...byName.values()].filter((b) => b.skillProficiencies);
}

export interface BackgroundEntriesOptions {
  bookTitle?: string;
  edition?: string;
}

export function backgroundEntries(
  flow: FlowPage[],
  fingerprint: string,
  options: BackgroundEntriesOptions = {},
): ContentEntry[] {
  return extractBackgroundsFromFlow(flow).map((b) => {
    const entry = {
      kind: "background" as const,
      id: stableId(fingerprint, "background", b.name),
      name: b.name,
      summary: [],
      body: [
        ...(b.text ? [{ type: "paragraph" as const, text: b.text }] : []),
        ...(b.distinctiveFeatures
          ? [
              {
                type: "definition" as const,
                term: "Distinctive Features",
                text: b.distinctiveFeatures,
              },
            ]
          : []),
      ],
      skillProficiencies: list(b.skillProficiencies),
      toolProficiencies: list(b.toolProficiency),
      tags: ["backgrounds"],
      provenance: {
        book: {
          fingerprint,
          ...(options.bookTitle ? { title: options.bookTitle } : {}),
          ...(options.edition ? { edition: options.edition } : {}),
        },
        pages: [{ start: b.page, end: b.page }],
        sectionPath: ["Backgrounds", b.name],
      },
      warnings: [],
    };
    return entry as unknown as ContentEntry;
  });
}
