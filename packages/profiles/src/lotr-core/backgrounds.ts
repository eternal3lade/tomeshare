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
  /^([A-Z][A-Z'’\-]*(?:[ \-][A-Z][A-Z'’\-]*)*)(?=[.:]|$|[ ]?[A-Z][a-z]| [AI] [a-z])/;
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

// Backgrounds is a section heading, not a running header.
const BG_HEADER = /^backgrounds?$/;
const LABELS = [
  "Skill Proficiencies",
  "Tool Proficiency",
  "Distinctive Features",
];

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
  let active = false;
  let previous: number | undefined;
  let pending: { page: number; lines: string[] } | undefined;
  function flush() {
    if (!pending) return;
    for (const found of extractBackgrounds(reglueLines(pending.lines))) {
      if (found.skillProficiencies)
        byName.set(found.name.toLowerCase(), { ...found, page: pending.page });
    }
    pending = undefined;
  }
  for (const page of flow) {
    if (previous !== page.page - 1) {
      flush();
      active = false;
    }
    previous = page.page;
    const blocks = [...page.blocks].sort((a, b) => a.col - b.col || b.y - a.y);
    for (const block of blocks) {
      const t = repairSpacing(block.text);
      if (block.kind === "heading" || block.kind === "subhead") {
        flush();
        active =
          block.kind === "subhead" &&
          block.size >= 10 &&
          BG_HEADER.test(t.toLowerCase());
        continue;
      }
      if (!active || !t || /^[\d.]+$/.test(t)) continue;
      // Prose and even individual labels may wrap across columns or pages.
      if (matchBackgroundLead(t)) {
        flush();
        pending = { page: page.page, lines: [] };
      }
      pending?.lines.push(t);
    }
  }
  flush();
  return [...byName.values()];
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
