import {
  blocksToHtml,
  escapeHtml,
  sanitizeHtml,
} from "@tomeshare/foundry-adapter";

// Original examples of checks, not rules text or a lookup into system packs.
const skills = [
  [
    "acr",
    "Acrobatics",
    "Keep your balance on a narrow ledge or land a tricky jump.",
  ],
  [
    "ani",
    "Animal Handling",
    "Calm a frightened animal or guide a mount through danger.",
  ],
  ["arc", "Arcana", "Recall what a magical symbol or spell means."],
  [
    "ath",
    "Athletics",
    "Climb a slippery wall or swim against a strong current.",
  ],
  ["dec", "Deception", "Pass off a false story or disguise your intentions."],
  ["his", "History", "Recall past events or recognize an old emblem."],
  ["ins", "Insight", "Read motives or notice hesitation in a reply."],
  [
    "itm",
    "Intimidation",
    "Use a threat or an imposing display to make someone back down.",
  ],
  [
    "inv",
    "Investigation",
    "Connect clues to work out how a hidden mechanism operates.",
  ],
  ["med", "Medicine", "Diagnose an illness or give first aid."],
  ["nat", "Nature", "Identify plants or recall how an animal behaves."],
  [
    "prc",
    "Perception",
    "Spot a concealed watcher or hear approaching footsteps.",
  ],
  ["prf", "Performance", "Hold an audience’s attention with a song or story."],
  [
    "per",
    "Persuasion",
    "Win cooperation by negotiating or making an honest appeal.",
  ],
  ["rel", "Religion", "Recognize a sacred symbol or recall a ritual."],
  [
    "slt",
    "Sleight of Hand",
    "Palm a small object or slip something into a pocket unnoticed.",
  ],
  [
    "ste",
    "Stealth",
    "Use Dexterity (Stealth) to hide or move quietly. For example, sneak past a guard without being seen or heard.",
  ],
  ["sur", "Survival", "Track footprints or find food in the wilderness."],
  [
    "explore",
    "Explore",
    "Search unfamiliar terrain for a safe path or a concealed entrance.",
  ],
  ["hunting", "Hunting", "Follow signs of game or find prey for food."],
  [
    "oldlore",
    "Old Lore",
    "Recall a forgotten custom or the story behind an ancient ruin.",
  ],
  ["riddle", "Riddle", "Interpret a cryptic clue or solve a word puzzle."],
  [
    "travel",
    "Travel",
    "Plan a route and manage the demands of a long journey.",
  ],
];
export const skillName = (id) => skills.find(([key]) => key === id)?.[1];
export function disclosure(name, content) {
  return `<details style="margin:.25rem 0;padding-left:.6rem"><summary style="cursor:pointer">${escapeHtml(String(name))} <small>— See details</small></summary>${content}</details>`;
}
export function skillDetails(text) {
  return skills
    .filter(([, name]) => new RegExp(`\\b${name}\\b`, "i").test(text))
    .map(([, name, example]) =>
      disclosure(
        name,
        `<p>${example}</p><p>If proficient, add your proficiency bonus to the ability check. Proficiency does not guarantee success.</p>`,
      ),
    )
    .join("");
}

// Reject private fragments before the adapter strips attributes. Never enrich HTML.
export function publicHtml(value) {
  const html = String(value ?? "");
  if (
    /<[^>]*(?:secret|data-visibility|gm-only|hidden)|&lt;[^&]*(?:secret|gm-only)/i.test(
      html,
    )
  )
    return "";
  return sanitizeHtml(html).replace(
    /&amp;(?=(?:amp|lt|gt|quot|apos|nbsp|#\d+|#x[\da-f]+);)/gi,
    "&",
  );
}
export function playerEntry(e) {
  return (
    e &&
    !e.gmOnly &&
    !e.secret &&
    e.approved !== false &&
    !["gm", "private", "gm-only"].includes(e.visibility) &&
    !e.tags?.some((t) =>
      /^(?:gm|gm-only|secret|loremaster|loremaster-only)$/i.test(t),
    )
  );
}
// Snapshot only explicit player-facing edges within the approved import batch.
export function linkedDetails(e, index) {
  const details = [];
  const fingerprint = e.provenance?.book?.fingerprint;
  if (e.kind === "background") {
    for (const b of e.body ?? []) {
      if (b.type !== "definition" || !playerEntry(b) || !b.term || !b.text)
        continue;
      const body = blocksToHtml([{ type: "paragraph", text: b.text }]);
      if (publicHtml(body)) details.push({ name: b.term, level: 0, body });
    }
  }
  if (!fingerprint) return details;
  function add(id, name, kind, level) {
    if (details.some((d) => d.name === name && d.level === level)) return;
    const target = index.get(id);
    if (
      !playerEntry(target) ||
      target.kind !== kind ||
      target.name !== name ||
      target.provenance?.book?.fingerprint !== fingerprint
    )
      return;
    const body = blocksToHtml(
      (target.body ?? []).filter(
        (b) =>
          playerEntry(b) &&
          ["definition", "paragraph", "list", "heading", "quote"].includes(
            b.type,
          ),
      ),
    );
    if (body && publicHtml(body)) details.push({ name, level, body });
  }
  if (e.kind === "background") {
    for (const r of e.relationships ?? [])
      if (r.type === "feature" && e.features?.includes(r.entryId))
        add(r.entryId, r.name, "feature", 0);
  } else if (["class", "subclass"].includes(e.kind)) {
    for (const l of e.links ?? []) {
      if (l.role === "grants-feature")
        add(l.target, l.name, "feature", Number(l.note) || 0);
      if (l.role === "has-subclass-option")
        add(l.target, l.name, "subclass", Number(l.note) || 0);
    }
  }
  return details;
}
