// Structural rules only. Descriptions come from the user's imported race.
const music = [
  "bagpipes",
  "drum",
  "dulcimer",
  "flute",
  "horn",
  "lute",
  "lyre",
  "panflute",
  "shawm",
  "viol",
];
const labels = {
  calligrapher: "Calligrapher’s supplies",
  cartographer: "Cartographer’s tools",
  herb: "Herbalism kit",
  mason: "Mason’s tools",
  weaver: "Weaver’s tools",
  carpenter: "Carpenter’s tools",
  water: "Water vehicles",
  woodcarver: "Woodcarver’s tools",
  jeweler: "Jeweller’s tools",
  smith: "Smith’s tools",
  panflute: "Pan flute",
  lor: "Old Lore",
  med: "Medicine",
  nat: "Nature",
  inv: "Investigation",
  ani: "Animal Handling",
  ste: "Stealth",
  tra: "Travel",
};
const rules = {
  "hobbits of the shire": [
    {
      id: "fallohide",
      name: "Fallohide",
      bonus: ["cha"],
      tool: ["calligrapher", "cartographer", ...music],
      features: ["Skill in Language and Song"],
    },
    {
      id: "harfoot",
      name: "Harfoot",
      bonus: ["wis"],
      tool: ["herb", "mason", "weaver"],
      features: ["Skilful with Tools"],
    },
    {
      id: "stoor",
      name: "Stoor",
      bonus: ["con"],
      tool: ["carpenter", "water", "woodcarver"],
      features: ["Riverside Dweller"],
    },
  ],
  "dwarves of durin's folk": [
    {
      id: "erebor",
      name: "Dwarf of Erebor",
      bonus: ["cha"],
      tool: ["jeweler", "mason", "smith"],
      language: "Dalish",
      features: ["Wrights of the Mountain", "Extra Language"],
    },
    {
      id: "blue",
      name: "Dwarf of the Blue Mountains",
      bonus: ["int"],
      fixed: "lor",
      tool: music,
      features: ["Songs of the Halls"],
    },
    {
      id: "iron",
      name: "Dwarf of the Iron Hills",
      bonus: ["str"],
      armor: true,
      features: ["Shod with Iron"],
    },
    {
      id: "wandering",
      name: "Wandering Dwarf",
      bonus: ["wis"],
      fixed: "tra",
      features: ["Wandering People"],
    },
  ],
  "elves of lindon": [
    {
      id: "lindon",
      name: "Elves of Lindon",
      bonus: ["dex", "int"],
      skill: ["med", "nat", "lor"],
      tool: ["carpenter", "water", ...music],
      features: ["Elven-lore", "Shipwrights and Singers"],
    },
  ],
  // Keepers prints the alternative ASI on its own race; inherit Core Wisdom only.
  "high elves": [
    {
      id: "high",
      name: "High Elf",
      bonus: ["wis", "wis"],
      language: "Quenya",
      skill: ["inv", "med", "lor"],
      tool: ["calligrapher", "jeweler", "smith"],
      features: [],
    },
  ],
  "wood-elves": [
    {
      id: "wood",
      name: "Wood-elf",
      bonus: ["wis", "wis"],
      skill: ["ani", "nat", "ste"],
      features: [],
    },
  ],
};
export function branches(row) {
  if (!row?.entry?.endsWith(":culture")) return [];
  const key = row.name.trim().toLowerCase().replaceAll("’", "'");
  return Object.hasOwn(rules, key) ? rules[key] : [];
}
export function branch(row, pick) {
  return branches(row).find((x) => x.id === pick?.id);
}
export function validBranch(row, pick) {
  if (!branches(row).length) return true;
  const rule = branch(row, pick);
  return (
    !!rule &&
    ["tool", "skill"].every((k) => !rule[k] || rule[k].includes(pick?.[k]))
  );
}
const optionLabel = (value) =>
  labels[value] ?? value[0].toUpperCase() + value.slice(1);
export function branchBenefits(rule) {
  return [...new Set(rule.bonus)]
    .map(
      (k) =>
        "+" +
        rule.bonus.filter((value) => value === k).length +
        " " +
        k.toUpperCase(),
    )
    .concat(rule.features, rule.language || [], labels[rule.fixed] || [])
    .join(" · ");
}
export function branchHtml(rule, pick) {
  const fields = ["skill", "tool"]
    .filter((k) => rule[k])
    .map(
      (k) =>
        `<label>${k === "skill" ? "Skill" : "Tool"}<select aria-label="${rule.name} ${k}" data-subculture="${k}"><option value="">Choose…</option>${rule[k].map((value) => `<option value="${value}" ${pick?.[k] === value ? "selected" : ""}>${optionLabel(value)}</option>`).join("")}</select></label>`,
    )
    .join("");
  return fields
    ? `<div class="pair" data-subculture-fields>${fields}</div>`
    : "";
}
const scope = "tomeshare-import";
// Only the actor-bound copy is modified. The native advancement manager owns
// scores (before class HP), languages and all unrelated base choices.
export function prepareBranch(data, row, pick) {
  if (data.type !== "race" || !branches(row).length) return;
  if (!validBranch(row, pick))
    throw Error("Choose a valid subculture and its proficiencies.");
  const rule = branch(row, pick);
  const nodes = data.system.advancement;
  const asi = Object.values(nodes ?? {}).find(
    (n) => n.type === "AbilityScoreImprovement",
  )?.configuration;
  if (!asi?.fixed)
    throw Error(
      "The culture is missing its ability advancement. Check the imported source.",
    );
  for (const key of rule.bonus) asi.fixed[key] = (asi.fixed[key] ?? 0) + 1;
  if (rule.id === "high")
    asi.locked = [...new Set([...(asi.locked ?? []), "int"])];
  // Keepers may already include the choice. Don't ask a second time.
  if (["wood", "high"].includes(rule.id))
    for (const [key, node] of Object.entries(nodes)) {
      if (
        node.type === "Trait" &&
        [
          "Silvan Folk",
          "High-elven Lore",
          "Skilled in Words and Craft",
        ].includes(node.name) &&
        node.configuration?.choices?.length &&
        !node.configuration.grants?.length
      )
        delete nodes[key];
    }
  if (rule.language) {
    const structured = (data.flags.tomeshare.structured ??= {});
    structured.languages = [
      ...new Set([...(structured.languages ?? []), rule.language]),
    ];
  }
  data.flags[scope] = {
    ...data.flags[scope],
    subculture: {
      id: rule.id,
      name: rule.name,
      ...(rule.tool && { tool: pick.tool }),
      ...(rule.skill && { skill: pick.skill }),
    },
  };
}
function featureText(html, name) {
  const plain = String(html ?? "")
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ");
  const start = plain.indexOf(name + ".");
  if (start < 0) return "";
  const text = plain
    .slice(start + name.length + 1)
    .trim()
    .split(
      /\s+(?:[A-Z][A-Z -]{4,}|Extra Language\.|Shipwrights and Singers\.|Standard of Living[.:]|Ability Score Increase\.)/,
    )[0];
  return text.replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
// Reconcile from the embedded selection, never from a mutable draft. Write the
// actor marker and proficiency updates together so Erebor cannot stack on retry.
export async function applyBranch(actor, race) {
  const pick = race?.flags?.[scope]?.subculture;
  if (!pick) return;
  const row = { name: race.name, entry: race.flags.tomeshare?.entryId };
  const rule = branch(row, pick);
  if (!rule || !validBranch(row, pick))
    throw Error("Invalid embedded subculture.");
  const prior = actor.flags?.[scope]?.subculture;
  if (prior?.id === rule.id && prior.source === row.entry) return;
  const patch = {
    ["flags." + scope + ".subculture"]: {
      ...pick,
      name: rule.name,
      source: row.entry,
    },
  };
  const standard = { high: "Prosperous", wood: "Frugal", lindon: "Frugal" }[
    rule.id
  ];
  if (standard && !actor.flags?.[scope]?.livingStandard)
    patch["flags." + scope + ".livingStandard"] = standard;
  if (rule.tool) {
    const key = pick.tool;
    const old = actor.system.tools?.[key];
    const value = rule.id === "erebor" && old?.value >= 1 ? 2 : 1;
    if (!(old?.value >= value)) patch[`system.tools.${key}.value`] = value;
    if (!old?.ability)
      patch[`system.tools.${key}.ability`] =
        globalThis.CONFIG?.DND5E?.tools?.[key]?.ability ?? "int";
  }
  const skill = rule.fixed ?? (rule.skill && pick.skill);
  if (skill) {
    const skills = globalThis.CONFIG?.DND5E?.skills;
    const key =
      skills && !skills[skill]
        ? ({ lor: "his", tra: "sur", med: "mdc" }[skill] ?? skill)
        : skill;
    if (!(actor.system.skills?.[key]?.value >= 1))
      patch[`system.skills.${key}.value`] = 1;
  }
  if (rule.armor)
    patch["system.traits.armorProf.value"] = [
      ...new Set([
        ...(actor.system.traits?.armorProf?.value ?? []),
        "lgt",
        "med",
        "hvy",
        "shl",
      ]),
    ];
  const feats = rule.features
    .filter(
      (name) => !actor.items.some((i) => i.type === "feat" && i.name === name),
    )
    .map((name) => ({
      name,
      type: "feat",
      system: {
        type: { value: "race" },
        description: {
          value: `<p>${featureText(race.system.description?.value, name)}</p>`,
        },
        source: { custom: race.system.source?.custom ?? "" },
      },
      flags: { [scope]: { subcultureFeature: rule.id } },
    }));
  if (feats.length) {
    const made = await actor.createEmbeddedDocuments("Item", feats);
    if (made.length !== feats.length)
      throw Error("Incomplete subculture grants. Retry Apply.");
  }
  await actor.update(patch);
}
