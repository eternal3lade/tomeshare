// The same feature name describes different pools. Follow the actual grant,
// never a global name lookup or a list of classes.
const known = new Set([
  "archery",
  "defence",
  "duelling",
  "great weapon fighting",
  "protection",
  "two-weapon fighting",
]);
function optionsFrom(text) {
  const headings = [...text.matchAll(/(?:^|\s)([A-Z][A-Z -]+):\s*/g)];
  const options = headings.map((m, i) => ({
    key: m[1].toLowerCase(),
    text: text.slice(m.index + m[0].length, headings[i + 1]?.index).trim(),
  }));
  return validOptions(options) ? options : [];
}
function validOptions(options) {
  return (
    Array.isArray(options) &&
    options.length > 0 &&
    options.every(
      (o) => known.has(o?.key) && typeof o.text === "string" && o.text.trim(),
    ) &&
    new Set(options.map((o) => o.key)).size === options.length
  );
}
export function enrichStyles(entries) {
  const all = Array.from(entries),
    out = new Map();
  const feats = new Map(
    all
      .filter(
        (e) =>
          e.kind === "feature" && e.name?.toLowerCase() === "fighting style",
      )
      .map((e) => [e.id, e]),
  );
  for (const e of all) {
    if (!["class", "subclass"].includes(e.kind)) continue;
    for (const { role, target, note } of e.links ?? []) {
      const feat = feats.get(target),
        level = Number(note);
      if (
        !feat ||
        role !== "grants-feature" ||
        !Number.isInteger(level) ||
        level < 1 ||
        level > 20
      )
        continue;
      const options = optionsFrom(
        (feat.body ?? []).map((b) => b.text).join(" "),
      );
      if (options.length)
        out.set(e.id, {
          level,
          feature: target,
          parent: e.kind === "subclass" ? e.classRef : null,
          options,
        });
    }
  }
  return out;
}
const styleOf = (item) => {
  if (!item || item.type !== "feat") return;
  const style = item.flags?.tomeshare?.style;
  if (
    !style ||
    typeof style.key !== "string" ||
    !Number.isInteger(style.level) ||
    !style.source
  )
    return;
  return style;
};
const actorStyle = (actor, feat) => {
  if (!actor || !actor.items) return;
  for (const item of actor.items) {
    const style = styleOf(item);
    if (!style || (feat && item !== feat)) continue;
    const calling = actor.items.find(
      (i) =>
        ["class", "subclass"].includes(i.type) &&
        i._stats?.compendiumSource === style.source &&
        i.system?.identifier &&
        i.flags?.tomeshare?.schemaVersion === 1 &&
        i.flags.tomeshare.entryId === `${i.system.identifier}:native`,
    );
    if (
      !calling ||
      !Number.isInteger(calling.system?.levels) ||
      calling.system.levels < style.level
    )
      continue;
    return style;
  }
};
export function registerStyles() {
  Hooks.on("dnd5e.postBuildDamageRollConfig", (process, config) => {
    const subject = process.subject,
      item = subject?.item,
      actor = subject?.actor;
    if (!item || item.type !== "weapon" || !actor || config.base === false)
      return;
    const style = actorStyle(actor);
    if (!style) return;
    const mode = process.attackMode,
      props = item.system.properties,
      cat = subject.attack?.type?.classification;
    if (
      style.key === "duelling" &&
      mode === "oneHanded" &&
      !actor.items.some(
        (i) =>
          i.type === "weapon" &&
          i.system.equipped &&
          i !== item &&
          !i.system.properties?.has("amm"),
      )
    ) {
      config.parts = [...(config.parts ?? []), "2"];
    }
    if (style.key === "two-weapon fighting" && mode === "offhand") {
      // Add the ability modifier only when missing from the offhand roll.
      if (
        !config.parts?.includes("@mod") &&
        !config.parts?.some((p) => typeof p === "number" && p > 0)
      )
        config.parts = [...(config.parts ?? []), "@mod"];
    }
    if (
      style.key === "great weapon fighting" &&
      (mode === "twoHanded" || item.system.isVersatile) &&
      (props?.has("two") || props?.has("ver")) &&
      cat === "weapon"
    ) {
      // dnd5e supports minimum on dice or parts; we can tag parts or modify roll formulas
      config.parts = (config.parts ?? []).map((p) =>
        typeof p === "string" && /d\d+/.test(p) ? p + "min5" : p,
      );
    }
  });
  Hooks.on("dnd5e.postBuildAttackRollConfig", (process, config) => {
    const subject = process.subject,
      item = subject?.item,
      actor = subject?.actor;
    if (!item || item.type !== "weapon" || !actor) return;
    const style = actorStyle(actor);
    if (!style) return;
    const cat = subject.attack?.type?.classification;
    if (
      style.key === "archery" &&
      (cat === "ranged" || item.system.type?.value?.endsWith("R"))
    ) {
      config.parts = [...(config.parts ?? []), "2"];
    }
  });
}

const flags = (i) => i?.flags?.tomeshare;
const origin = (i) => i?._stats?.compendiumSource;
const parse = (uuid) =>
  /^Compendium\.(world\.[a-z0-9][a-z0-9_-]*)\.Item\.([a-zA-Z0-9]{16})$/.exec(
    uuid,
  );
const owns = (a) =>
  game.system.id === "dnd5e" &&
  a?.isOwner === true &&
  !a.pack &&
  a.type === "character";
function accessible(pack) {
  return (
    pack?.metadata?.packageType === "world" &&
    pack.documentName === "Item" &&
    game.packs.get(pack.collection) === pack &&
    pack.visible &&
    pack.testUserPermission(game.user, "OBSERVER")
  );
}
async function source(uuid, book, type, entry) {
  const match = parse(uuid);
  if (!match || !book || !entry) return;
  const pack = game.packs.get(match[1]);
  if (!accessible(pack)) return;
  const doc = await pack.getDocument(match[2]);
  if (
    accessible(pack) &&
    doc?.visible &&
    doc.pack === pack.collection &&
    doc.uuid === uuid &&
    doc.type === type &&
    flags(doc)?.schemaVersion === 1 &&
    flags(doc).bundleId === book &&
    flags(doc).entryId === entry
  )
    return doc;
}
const native = (i) =>
  ["class", "subclass"].includes(i.type) &&
  flags(i)?.schemaVersion === 1 &&
  i.system.identifier &&
  flags(i).entryId === `${i.system.identifier}:native` &&
  parse(origin(i));
function parent(actor, item) {
  if (item.type === "class") return item;
  return actor.items.find(
    (i) =>
      i.type === "class" &&
      native(i) &&
      i.system.identifier === item.system.classIdentifier &&
      flags(i).bundleId === flags(item).bundleId &&
      parse(origin(i))[1] === parse(origin(item))[1],
  );
}
const label = (key) => key.replace(/\b[a-z]/g, (c) => c.toUpperCase());
const escape = (text) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
async function pending(actor, item) {
  if (!owns(actor) || !actor.items.some((i) => i === item) || !native(item))
    return;
  const { bundleId: book, entryId } = flags(item),
    base = await source(origin(item), book, item.type, entryId);
  const pool = flags(base)?.creatorStyles;
  if (
    !pool ||
    !validOptions(pool.options) ||
    !Number.isInteger(pool.level) ||
    pool.level < 1 ||
    base.system.identifier !== item.system.identifier
  )
    return;
  const pc = parent(actor, item);
  if (
    !pc ||
    !Number.isInteger(pc.system.levels) ||
    pc.system.levels < pool.level
  )
    return;
  if (
    pc !== item &&
    (!pool.parent ||
      pool.parent !== pc.system.identifier ||
      base.system.classIdentifier !== pool.parent ||
      !(await source(origin(pc), book, "class", flags(pc).entryId)))
  )
    return;
  const adv = base.toObject?.().system.advancement ?? base.system.advancement;
  for (const node of Object.values(adv ?? {})) {
    if (node.type !== "ItemGrant" || node.level !== pool.level) continue;
    for (const link of node.configuration.items) {
      const uuid = link.uuid;
      if (link.optional || parse(uuid)?.[1] !== base.pack) continue;
      const feat = await source(uuid, book, "feat", pool.feature);
      if (!feat || feat.name.toLowerCase() !== "fighting style") continue;
      const matches = actor.items.filter(
        (i) => origin(i) === uuid || flags(i)?.entryId === pool.feature,
      );
      const grant = matches[0];
      if (
        matches.length > 1 ||
        (grant &&
          (grant.type !== "feat" ||
            origin(grant) !== uuid ||
            flags(grant)?.schemaVersion !== 1 ||
            flags(grant).bundleId !== book ||
            flags(grant).entryId !== pool.feature ||
            flags(grant).style ||
            grant.name !== feat.name))
      )
        return;
      const options = pool.options.filter(
        (o) =>
          !actor.items.some(
            (i) =>
              flags(i)?.style?.key === o.key ||
              i.name?.toLowerCase() === `fighting style: ${o.key}`,
          ),
      );
      if (
        options.length &&
        owns(actor) &&
        accessible(game.packs.get(base.pack))
      )
        return {
          grant,
          feat,
          options,
          name: base.name,
          level: pool.level,
          uuid,
          pick: flags(item).creatorStylePick ?? flags(base).creatorStylePick,
        };
    }
  }
}
function choose({ name, options }) {
  return foundry.applications.api.DialogV2.wait({
    window: { title: "Fighting Style" },
    position: { width: 540 },
    rejectClose: false,
    content:
      `<h3>${escape(name)} — choose one fighting style</h3>` +
      options
        .map(
          ({ key, text }) =>
            `<p><label><input required type="radio" name="style" value="${key}"> <strong>${label(key)}</strong> — ${escape(text)}</label></p>`,
        )
        .join(""),
    buttons: [
      {
        action: "apply",
        label: "Choose",
        callback: (_, button) =>
          button.form.querySelector("input[name=style]:checked")?.value ??
          false,
      },
    ],
  });
}
const running = new WeakMap();
export function stylesStep(actor, afterAdvancement = false) {
  if (!owns(actor)) return Promise.resolve();
  const active = running.get(actor);
  if (active) {
    if (afterAdvancement) active.refresh = true;
    return active.promise;
  }
  // updateActor can precede the embedded class level change. Recheck a
  // stale read once, but never repeat a prompt the user already saw.
  const job = { refresh: false, prompted: false };
  job.promise = repair(actor, job)
    .then(() => {
      if (job.refresh && !job.prompted) return repair(actor, job);
    })
    .finally(() => running.delete(actor));
  running.set(actor, job);
  return job.promise;
}
async function repair(actor, job) {
  for (const item of Array.from(actor.items)) {
    const first = await pending(actor, item);
    if (!first) continue;
    const snapshot = JSON.stringify([first.uuid, first.level, first.options]);
    job.prompted = true;
    const inline = first.pick;
    const key =
      inline && first.options.some((option) => option.key === inline)
        ? inline
        : await choose(first);
    if (!key) return;
    const current = await pending(actor, item);
    if (
      !current ||
      current.grant !== first.grant ||
      snapshot !==
        JSON.stringify([current.uuid, current.level, current.options])
    )
      return;
    const option = current.options.find((o) => o.key === key);
    if (!option) return;
    const name = `Fighting Style: ${label(key)}`,
      style = { key, level: current.level, source: origin(item) };
    const updates = {
      name,
      "flags.tomeshare.style": style,
      "system.description.value": `<p>${escape(option.text)}</p>`,
    };
    if (key === "defence")
      updates.effects = [
        ...(current.grant?.toObject?.().effects ?? []),
        {
          name,
          transfer: true,
          system: {
            changes: [
              {
                type: "add",
                key: "system.attributes.ac.bonus",
                value: "min(1,@attributes.ac.equippedArmor.system.armor.value)",
              },
            ],
          },
        },
      ];
    if (key === "protection")
      updates["system.activities.tsStyleProtect01"] = {
        _id: "tsStyleProtect01",
        type: "utility",
        name,
        activation: { type: "reaction", value: 1 },
        roll: { formula: "@prof", name: "AC for this attack" },
      };
    if (current.grant) await current.grant.update(updates);
    else {
      // A direct level edit may never have run the grant. Only reconstruct the
      // selected passive feature; never execute arbitrary source advancements.
      const { bundleId, entryId, schemaVersion } = flags(current.feat);
      await actor.createEmbeddedDocuments("Item", [
        foundry.utils.expandObject({
          ...updates,
          type: "feat",
          img: current.feat.img,
          _stats: { compendiumSource: current.uuid },
          "flags.tomeshare.bundleId": bundleId,
          "flags.tomeshare.entryId": entryId,
          "flags.tomeshare.schemaVersion": schemaVersion,
        }),
      ]);
    }
  }
}
