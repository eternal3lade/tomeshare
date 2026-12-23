import { reconcileWeaponGrants } from "./creator-weapons.js";

export function collectSkillKeys() {
  const out = {};
  const norm = (s) =>
    String(s || "")
      .toLowerCase()
      .replace(/[.,;:]/g, "")
      .replace(/^(?:the|a|an)\s+/, "")
      .replace(/\s+/g, " ")
      .trim();
  const loc = (s) => {
    try {
      return game.i18n?.localize ? game.i18n.localize(s) : s;
    } catch {
      return s;
    }
  };
  for (const [key, skill] of Object.entries(
    globalThis.CONFIG?.DND5E?.skills ?? {},
  )) {
    for (const label of [
      key,
      skill?.abbreviation,
      skill?.fullKey,
      skill?.label,
      skill?.label ? loc(skill.label) : "",
    ]) {
      const n = norm(label);
      if (n) out[n] ??= key;
    }
  }
  return out;
}
// Packs imported before a world registered its skills can contain missing
// choices or fallback proficiencies. Only edit the new embedded copy.
export function reconcileSkills(data, keys = collectSkillKeys()) {
  const review = data.flags?.tomeshare?.creatorReview;
  const nodes = data.system?.advancement;
  if (!review || !nodes || Array.isArray(nodes)) return;
  const traits = Object.values(nodes).filter((n) => n.type === "Trait");
  function resolve(names) {
    if (!Array.isArray(names) || !names.length) return;
    const pool = [];
    for (const name of names) {
      const key = typeof name === "string" && keys[name.trim().toLowerCase()];
      if (!key || typeof key !== "string" || !/^[a-z0-9_-]+$/i.test(key))
        return;
      pool.push(`skills:${key}`);
    }
    if (new Set(pool).size === pool.length) return pool;
  }
  const skill = (v) => typeof v === "string" && v.startsWith("skills:");
  if (data.type === "background") {
    const grants = resolve(review.skills);
    if (!grants) return;
    const matches = traits.filter(
      (n) => n.level === 0 && n.configuration?.grants?.some(skill),
    );
    if (matches.length !== 1) return;
    const cfg = matches[0].configuration;
    cfg.grants = [...grants, ...cfg.grants.filter((v) => !skill(v))];
    return;
  }
  if (data.type !== "class") return;
  reconcileWeaponGrants(traits, review.proficiencies?.weapons);
  if (!Array.isArray(review.choices)) return;
  const picks = review.choices.filter(
    (c) => c?.source === "Skills" && c.level === 1,
  );
  if (picks.length !== 1) return;
  const { min, max, options } = picks[0];
  const pool = resolve(options);
  if (
    !pool ||
    !Number.isInteger(min) ||
    min !== max ||
    min < 1 ||
    min > pool.length
  )
    return;
  const choices = traits
    .filter((n) => n.level === 1 && n.configuration?.mode !== "expertise")
    .flatMap((n) => n.configuration?.choices ?? [])
    .filter((c) => c.pool?.some(skill));
  if (choices.length) {
    const [choice] = choices;
    if (
      choices.length === 1 &&
      choice.count === min &&
      choice.pool.every(skill)
    )
      choice.pool = pool;
    return;
  }
  const id = "tsCreatorSkills1";
  if (nodes[id]) return;
  nodes[id] = {
    _id: id,
    type: "Trait",
    classRestriction: "primary",
    level: 1,
    configuration: {
      mode: "default",
      allowReplacements: false,
      grants: [],
      choices: [{ count: min, pool }],
    },
    value: { chosen: null },
  };
}
