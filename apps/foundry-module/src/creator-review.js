import { escapeHtml } from "@tomeshare/foundry-adapter";

import {
  disclosure,
  linkedDetails,
  playerEntry,
  publicHtml,
  skillDetails,
  skillName,
} from "./creator-details.js";
// Key by the native Item's flags.tomeshare.entryId, not its journal sibling.
// Keep source choices separate from the often incomplete automated subset.
export function enrichReview(entries) {
  const result = new Map();
  const index = new Map();
  for (const e of entries) index.set(e.id, index.has(e.id) ? null : e);
  for (const e of entries) {
    if (!playerEntry(e) || !index.get(e.id)) continue;
    if (e.kind === "feature") result.set(e.id, { feature: true });
    if (e.kind === "background") {
      const culture = e.tags?.includes("heroic-culture");
      const names = new Map(
        (e.relationships ?? [])
          .filter((r) => r.type === "feature")
          .map((r) => [r.entryId, r.name]),
      );
      result.set(`${e.id}:${culture ? "culture" : "background"}`, {
        details: linkedDetails(e, index),
        skills: e.skillProficiencies ?? [],
        tools: e.toolProficiencies ?? [],
        features: (e.features ?? [])
          .map((id) => names.get(id) ?? id)
          .filter((n) => !/^[0-9a-f]{16}$/i.test(n)),
      });
    } else if (e.kind === "class" || e.kind === "subclass") {
      const fields = new Map(
        (e.automation?.payload ?? []).map((p) => [p.key, p.value]),
      );
      const links = e.links ?? [];
      result.set(`${e.id}:native`, {
        details: linkedDetails(e, index),
        progression: e.progression ?? [],
        hitDie: fields.get("hitDie") ?? "",
        proficiencies: fields.get("proficiencies") ?? {},
        choices: Array.isArray(fields.get("choices"))
          ? fields
              .get("choices")
              .map(({ source, min, max, options, level }) => ({
                source,
                min,
                max,
                options,
                level: level ?? 1,
              }))
          : [],
        subclasses: links
          .filter((l) => l.role === "has-subclass-option")
          .map((l) => l.name),
        grants: links
          .filter((l) => l.role === "grants-feature" && l.name)
          .map((l) => ({ level: Number(l.note) || 0, name: l.name })),
      });
    }
  }
  return result;
}

const esc = (value) => escapeHtml(String(value ?? ""));
const label = (value) =>
  String(value)
    .replace(/[-_]/g, " ")
    .replace(/^./, (s) => s.toUpperCase());
const list = (values) => Array.from(values ?? []).join(", ");
const sizes = { sm: "Small", med: "Medium", lg: "Large", tiny: "Tiny" };
const categories = {
  skills: "Skills",
  tool: "Tools",
  weapon: "Weapons",
  armor: "Armor",
  saves: "Saving throws",
  languages: "Languages",
};
function trait(key) {
  const [category, ...path] = String(key).split(":");
  if (!path.length) return key;
  const id = path.at(-1);
  const config = globalThis.CONFIG?.DND5E;
  const group = {
    skills: "skills",
    tool: "toolProficiencies",
    armor: "armorProficiencies",
    weapon: "weaponProficiencies",
    languages: "languages",
  }[category];
  const entry = config?.[group]?.[id];
  const name = entry?.label ?? (typeof entry === "string" ? entry : null);
  const text = name
    ? (globalThis.game?.i18n?.localize?.(name) ?? name)
    : category === "saves"
      ? id.toUpperCase()
      : category === "skills" && skillName(id)
        ? `${skillName(id)} (${id})`
        : path.join(":");
  return `${categories[category] ?? category}: ${text}`;
}

// All lines are text until the final render. Never resolve UUIDs, even to get a label.
function advancements(nodes, review, add) {
  for (const node of Object.values(nodes ?? {})) {
    const c = node.configuration ?? {},
      level = node.level ?? 0;
    const title =
      node.name ||
      node.title ||
      label(node.type.replace(/([a-z])([A-Z])/g, "$1 $2"));
    const lines = [];
    switch (node.type) {
      case "Trait":
        if (c.grants?.length) lines.push(list(c.grants.map(trait)));
        for (const choice of c.choices ?? [])
          lines.push(
            `Choose ${choice.count}: ${list(choice.pool?.map(trait))}`,
          );
        if (c.mode && c.mode !== "default") lines.push(label(c.mode));
        break;
      case "Size":
        lines.push(list(c.sizes?.map((s) => sizes[s] ?? s)));
        break;
      case "AbilityScoreImprovement":
        for (const [key, value] of Object.entries(c.fixed ?? {}))
          if (value) lines.push(`${key.toUpperCase()} +${value}`);
        if (c.points) {
          lines.push(`Allocate ${c.points} point${c.points === 1 ? "" : "s"}`);
          if (c.cap) lines.push(`Maximum per ability: ${c.cap}`);
          if (c.locked?.length)
            lines.push(`Excluded: ${list(c.locked).toUpperCase()}`);
        }
        break;
      case "ItemChoice": {
        const options =
          list(c.pool?.map((p) => p.name).filter(Boolean)) ||
          `${c.pool?.length ?? 0} options`;
        for (const [at, pick] of Object.entries(c.choices ?? {}))
          add(
            at,
            title,
            `Choose ${pick.count}: ${options}${pick.replacement ? " (replacement allowed)" : ""}`,
          );
        continue;
      }
      case "Subclass":
        lines.push(
          `Choose 1${review.subclasses?.length ? `: ${list(review.subclasses)}` : ""}`,
        );
        break;
      case "ItemGrant": {
        const grants = review.grants
          ?.filter((g) => g.level === level)
          .map((g) => g.name);
        lines.push(
          list(grants) ||
            list(c.items?.map((i) => i.name).filter(Boolean)) ||
            `${c.items?.length ?? 0} items`,
        );
        break;
      }
      case "HitPoints":
        lines.push("Each level");
        break;
    }
    if (node.classRestriction)
      lines.push(`${label(node.classRestriction)} class`);
    add(level, title, lines.filter(Boolean).join(" · "));
  }
}

/** Read-only review of an already validated imported Item. */
export async function reviewHtml(doc, options) {
  return renderReview(doc, options);
}
function renderReview(doc, { inline = false } = {}) {
  const data = doc.toObject?.() ?? doc;
  const system = data.system ?? {},
    flags = data.flags?.tomeshare ?? {},
    review = flags.creatorReview ?? {};
  const levels = new Map();
  function add(level, title, value) {
    const at = Number(level) || 0;
    if (!levels.has(at)) levels.set(at, []);
    levels
      .get(at)
      .push(
        `<li><strong>${esc(title)}</strong>${value ? `: ${esc(value)}` : ""}${skillDetails(value)}</li>`,
      );
  }
  const die = system.hd?.denomination ?? review.hitDie;
  if (die) add(0, "Hit dice", `${die} per level`);
  if (system.requirements) add(0, "Requirements", system.requirements);
  for (const [mode, speed] of Object.entries(system.movement?.speeds ?? {}))
    if (speed) add(0, label(mode), `${speed} ${system.movement.units ?? ""}`);
  for (const [key, names] of Object.entries({
    skills: review.skills,
    tools: review.tools,
    features: review.features,
    ...review.proficiencies,
  }))
    if (names?.length) add(0, label(key), list(names));
  for (const row of review.progression ?? [])
    for (const [key, value] of Object.entries(row.cells))
      add(row.level, label(key), value);
  for (const pick of review.choices ?? []) {
    const count = pick.min === pick.max ? pick.min : `${pick.min}–${pick.max}`;
    add(
      pick.level,
      pick.source,
      `Choose ${count}: ${list(pick.options) || "See description"}`,
    );
  }
  advancements(system.advancement, review, add);
  for (const detail of review.details ?? []) {
    const body = publicHtml(detail.body);
    if (!body) continue;
    const at = Number(detail.level) || 0;
    if (!levels.has(at)) levels.set(at, []);
    levels
      .get(at)
      .push(`<li>${disclosure(detail.name, body + skillDetails(body))}</li>`);
  }
  if (flags.structured?.manual?.length)
    add(0, "Review manually", list(flags.structured.manual));
  const sections = [...levels]
    .sort(([a], [b]) => a - b)
    .map(
      ([level, lines]) =>
        `<h3>${level ? `Level ${level}` : "Benefits &amp; choices"}</h3><ul>${lines.join("")}</ul>`,
    );
  const description = publicHtml(system.description?.value);
  const body = description
    ? inline
      ? description + skillDetails(description)
      : disclosure(
          data.name || "Description",
          description + skillDetails(description),
        )
    : "";
  return `<section class="tomeshare-review" tabindex="0" style="max-height:55vh;overflow:auto;overflow-wrap:anywhere"><h2>${esc(data.name)}</h2><small>${esc(flags.source || system.source?.custom)}</small>${sections.join("")}${body}</section>`;
}
let registered;
export function registerDetails() {
  const hooks = globalThis.Hooks;
  if (!hooks || registered === hooks) return;
  hooks.on("renderAdvancementManager", (app, root) => {
    root.querySelector(".tomeshare-advancement")?.remove();
    const item = app.step?.flow?.item,
      flags = item?.flags?.tomeshare;
    if (
      app.actor?.isOwner === false ||
      flags?.schemaVersion !== 1 ||
      !flags.bundleId ||
      !flags.entryId ||
      !flags.creatorReview
    )
      return;
    root
      .querySelector(".step + nav")
      ?.insertAdjacentHTML(
        "beforebegin",
        `<div class="tomeshare-advancement" style="flex:none">${disclosure(item.name || "Advancement", renderReview(item))}</div>`,
      );
  });
  registered = hooks;
}
