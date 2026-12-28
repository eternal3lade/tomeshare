import { branches } from "./creator-subculture.js";

const rules =
  "Ability Score Increase|Standard of Living|Silvan Folk|High-elven Lore|Skilled in Words and Craft|Fading Years of the Eldar|Extra Language|Skill in Language and Song|Skilful with Tools|Elven-lore|Elven-skill|Elvish Dreams|Hobbit-sense|Hobbit Elusiveness|Keen Eyes of the Elves|Archers of Dale|Trading People|Axes of the Dwarves|Endurance of the Dwarves|Make Light of Burdens|Tool Proficiencies|Songs of the Halls|Shod with Iron|Wrights of the Mountain|Wandering People|See Through a Brick Wall in Time|Pipe-weed Lore|Unobtrusive|Riverside Dweller|Shipwrights and Singers";

// Mapped Core headings are run-in capitals, often inside the previous
// feature. Split on sibling names, never on sentence or feature boundaries.
export function branchLore(raceDoc, rule) {
  const source = raceDoc?.toObject?.() ?? raceDoc;
  const value = source?.system?.description?.value;
  if (!source?.name || !rule || typeof value !== "string") return "";
  const siblings = branches({ name: source.name, entry: "race:culture" });
  const selected = siblings.find((item) => item.id === rule.id);
  if (!selected) return "";
  let text = value
    .replace(/<\/(?:p|h[1-6]|li|div)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/[^\S\n]+/g, " ");
  // Keepers alternatives have their own standalone descriptions.
  if (selected.id !== "high" && selected.id !== "wood") {
    const heading = new RegExp(
      `\\b(?:${siblings.map((item) => item.name.toUpperCase()).join("|")})\\b`,
      "g",
    );
    const matches = [...text.matchAll(heading)];
    const index = matches.findIndex(
      ([name]) => name === selected.name.toUpperCase(),
    );
    if (index < 0) return "";
    text = text.slice(
      matches[index].index + matches[index][0].length,
      matches[index + 1]?.index,
    );
  }
  const html = [];
  for (const raw of text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)) {
    const escaped = raw.replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    if (/^[A-Z][A-Z \d'’&-]{3,}\.?$/.test(raw)) {
      html.push(`<h4>${escaped.replace(/\.$/, "")}</h4>`);
      continue;
    }
    const starts = [
      ...escaped.matchAll(new RegExp(`(?:^|(?<=\\. ))((?:${rules})\\. )`, "g")),
    ].map((match) => match.index + match[0].indexOf(match[1]));
    if (!starts.length) html.push(`<p>${escaped}</p>`);
    for (let i = 0; i < starts.length; i++) {
      const part = escaped.slice(starts[i], starts[i + 1]).trim();
      const match = new RegExp(`^((?:${rules})\\.)(?:\\s+(.*))?$`).exec(part);
      html.push(
        match
          ? `<p><strong>${match[1]}</strong>${match[2] ? ` ${match[2]}` : ""}</p>`
          : `<p>${part}</p>`,
      );
    }
  }
  return html.join("");
}
