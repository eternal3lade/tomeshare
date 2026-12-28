import { collectLanguageKeys } from "./lotr-compat.js";
import { GREAT_BOW, MATTOCK } from "./lotr-weapons.js";
import { publicHtml } from "./creator-details.js";
const scope = "tomeshare-import";
const key = (name) =>
  String(name ?? "")
    .trim()
    .toLowerCase();
// Pre-review imports retain the adapter's heading + definition markup.
function legacyDetails(culture) {
  const text = culture.system?.description?.value ?? "";
  const section =
    text
      .split(/<h[2-4]>Cultural Traits<\/h[2-4]>/i)[1]
      ?.split(/<h[2-4]>/i)[0] ?? "";
  const details = [];
  for (const [, term, value] of section.matchAll(
    /<p><strong>([^<]+)\.<\/strong>\s*([\s\S]*?)<\/p>/gi,
  )) {
    const name =
      key(culture.name) === "high elves" && key(term) === "languages"
        ? "Extra Language"
        : term;

    details.push({ name, body: `<p>${value}</p>` });
  }
  return details;
}
// The review snapshot contains the linked features AND the ordered printed
// definitions. Neither alone is a list of unconditional grants.
function fixed(culture) {
  const review = culture.flags.tomeshare.creatorReview;
  const details = review?.details?.length
    ? review.details
    : legacyDetails(culture);
  const names = new Set(
    (review?.features?.length
      ? review.features
      : details.map((d) => d.name)
    ).map(key),
  );
  const result = [];
  for (const { name, level, body } of details) {
    if (/^(subculture|background)/i.test(name)) break;
    if (
      /^(ability score increase|adventuring age|size|speed|languages|standard of living)$/i.test(
        name,
      )
    )
      continue;
    if (level || !names.has(key(name)) || key(name) === "starting virtue")
      continue;
    result.push({
      name,
      body: publicHtml(body),
      source: culture.system?.source?.custom,
    });
  }
  return result;
}
// Keepers alternatives inherit the Core base, never the Lindon branch.
// Without an accessible Core import retain the rules and names, not book prose.
const baseElf = [
  "Elvish Dreams",
  "Elven-skill",
  "Immortal Folk",
  "Keen Eyes of the Elves",
];
function readable(pack) {
  return (
    pack.metadata?.packageType === "world" &&
    pack.documentName === "Item" &&
    pack.visible &&
    game.packs.get(pack.collection) === pack &&
    pack.testUserPermission(game.user, "OBSERVER")
  );
}
function lindon(doc) {
  const flags = doc?.flags?.tomeshare;
  return (
    doc?.type === "race" &&
    key(doc.name) === "elves of lindon" &&
    doc.visible !== false &&
    flags?.schemaVersion === 1 &&
    flags.bundleId &&
    flags.entryId?.endsWith(":culture") &&
    !flags.gmOnly &&
    flags.creatorAllowed !== false
  );
}
async function inherited() {
  for (const pack of globalThis.game?.packs?.values() ?? []) {
    if (!readable(pack)) continue;
    try {
      const index = await pack.getIndex({
        fields: [
          "entryId",
          "bundleId",
          "schemaVersion",
          "gmOnly",
          "creatorAllowed",
        ].map((k) => "flags.tomeshare." + k),
      });
      const row = [...index.values()].find(lindon);
      if (!row || !readable(pack)) continue;
      const doc = await pack.getDocument(row._id);
      if (
        !readable(pack) ||
        !lindon(doc) ||
        doc.flags.tomeshare.entryId !== row.flags.tomeshare.entryId
      )
        continue;
      const traits = fixed(doc);
      return baseElf.map(
        (name) =>
          traits.find((t) => key(t.name) === key(name)) ?? { name, body: "" },
      );
    } catch {
      /* An unavailable pack must not block a Keepers-only build. */
    }
  }
  return baseElf.map((name) => ({ name, body: "" }));
}
// Preserve custom entries and native grants. No registered base item exists
// for Great Bow or Mattock; do not substitute another weapon or grant Martial.
function addTraits(actor, patch, trait, names, keys = {}) {
  const current = actor.system.traits?.[trait];
  const known = new Set(current?.value ?? []);
  if (trait === "weaponProf" && known.has("mar")) return;
  const custom = (current?.custom ?? "")
    .split(/[,;]/)
    .map((x) => x.trim())
    .filter(Boolean);
  for (const name of names) {
    const id = keys[key(name)]?.split(":").at(-1);
    if (
      known.has(id ?? key(name).replaceAll(" ", "")) ||
      custom.some((x) => key(x) === key(name))
    )
      continue;
    if (id) {
      known.add(id);
      patch[`system.traits.${trait}.value`] = [...known];
    } else {
      custom.push(name);
      patch[`system.traits.${trait}.custom`] = custom.join(", ");
    }
  }
}
export async function ensureCultureGrants(actor, culture) {
  const flags = culture?.flags?.tomeshare;
  if (
    culture?.type !== "race" ||
    !flags?.entryId?.endsWith(":culture") ||
    !flags.bundleId
  )
    return;
  const features = fixed(culture);
  const alternative = ["high elves", "wood-elves"].includes(key(culture.name));
  if (alternative) features.push(...(await inherited()));
  const owned = new Set();
  for (const item of actor.items.values())
    if (item.type === "feat") {
      owned.add(key(item.name));
      owned.add(key(item.flags?.[scope]?.cultureFeature));
    }
  const docs = [];
  for (const { name, body, source } of features) {
    if (owned.has(key(name))) continue;
    owned.add(key(name));
    docs.push({
      name,
      type: "feat",
      system: {
        type: { value: "race" },
        description: { value: body },
        ...(key(name) === "elven-skill"
          ? {
              uses: {
                max: "@prof",
                spent: 0,
                recovery: [{ period: "lr", type: "recoverAll" }],
              },
            }
          : {}),
        source: { custom: source ?? "" },
      },
      flags: { [scope]: { cultureFeature: name } },
    });
  }
  if (docs.length) {
    const created = await actor.createEmbeddedDocuments("Item", docs);
    if (created.length !== docs.length)
      throw Error("Incomplete culture grants. Retry Apply.");
  }
  const patch = {};
  if (alternative) {
    if (!Number(culture.system.movement?.speeds?.walk))
      await culture.update({
        "system.movement.speeds.walk": "30",
        "system.movement.units": "ft",
      });
    if (!actor.system.traits?.size) patch["system.traits.size"] = "med";
    if (!(actor.system.skills?.prc?.value >= 1))
      patch["system.skills.prc.value"] = 1;
    addTraits(
      actor,
      patch,
      "languages",
      ["Westron", "Sindarin"],
      collectLanguageKeys(),
    );
  }
  const names = new Set(features.map((f) => key(f.name)));
  if (names.has("archers of dale"))
    addTraits(actor, patch, "weaponProf", [GREAT_BOW]);
  if (names.has("axes of the dwarves"))
    addTraits(actor, patch, "weaponProf", [MATTOCK]);
  if (names.has("pipe-weed lore") && !(actor.system.tools?.pipes?.value >= 1)) {
    patch["system.tools.pipes.value"] = 1;
    if (!actor.system.tools?.pipes?.ability)
      patch["system.tools.pipes.ability"] =
        globalThis.CONFIG?.DND5E?.tools?.pipes?.ability ?? "wis";
  }
  if (Object.keys(patch).length) await actor.update(patch);
}
