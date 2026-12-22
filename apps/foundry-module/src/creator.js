import { reviewHtml } from "./creator-review.js";
import { backgroundRows } from "./creator-background.js";
import { featureRows } from "./creator-features.js";
import { gearStep } from "./creator-gear.js";
import { stylesStep } from "./creator-styles.js";
import { statsStep, syncVitals } from "./creator-stats.js";
const stages = [
  [
    "Callings",
    ["class"],
    "Choose your level 1 calling. Review its progression before adding it.",
  ],
  ["Ability Scores", []],
  [
    "Heroic Culture",
    ["race"],
    "Choose your heritage. This determines which backgrounds are available.",
  ],
  [
    "Background",
    ["background"],
    "Choose a background from your heroic culture.",
  ],
  ["Features", ["feat"], "Only outstanding starting choices are shown."],
  [
    "Starting Equipment",
    ["weapon", "equipment", "tool", "consumable", "loot", "container"],
  ],
];
function owner(actor) {
  return (
    game.system.id === "dnd5e" &&
    actor?.type === "character" &&
    actor.isOwner === true &&
    !actor.pack
  );
}
function requireOwner(actor) {
  if (!owner(actor)) throw Error("Character ownership required.");
}
function accessible(pack) {
  return (
    pack?.metadata.packageType === "world" &&
    /^world\.[a-z0-9][a-z0-9_-]*$/.test(pack.collection) &&
    game.packs.get(pack.collection) === pack &&
    pack.documentName === "Item" &&
    pack.visible &&
    pack.testUserPermission(game.user, "OBSERVER")
  );
}
function describe(pack, item) {
  const id = item?._id,
    flags = item?.flags?.tomeshare;
  if (
    !/^[a-zA-Z0-9]{16}$/.test(id) ||
    flags?.schemaVersion !== 1 ||
    ![flags.entryId, flags.bundleId, item.name].every(
      (v) => typeof v === "string" && v.trim(),
    ) ||
    !stages.some(([, types]) => types.includes(item.type))
  )
    return;
  return {
    collection: pack.collection,
    id,
    name: item.name,
    type: item.type,
    entry: flags.entryId,
    book: flags.bundleId,
    label: pack.metadata.label,
    uuid: `Compendium.${pack.collection}.Item.${id}`,
  };
}
export async function catalog(actor) {
  requireOwner(actor);
  const rows = [];
  for (const pack of game.packs.values()) {
    if (!accessible(pack)) continue;
    const index = await pack.getIndex({
      fields: [
        "flags.tomeshare.entryId",
        "flags.tomeshare.bundleId",
        "flags.tomeshare.schemaVersion",
      ],
    });
    if (!accessible(pack)) continue;
    for (const item of index.values()) {
      const row = describe(pack, item);
      if (row) rows.push(row);
    }
  }
  requireOwner(actor);
  return rows.sort((a, b) => a.name.localeCompare(b.name));
}

function duplicate(actor, row) {
  return actor.items.some(
    (i) =>
      i.flags?.tomeshare?.entryId === row.entry ||
      i._stats?.compendiumSource === row.uuid ||
      i.flags?.dnd5e?.sourceId === row.uuid ||
      (i.type === row.type &&
        (["class", "race", "background"].includes(i.type) ||
          i.name?.trim().toLowerCase() === row.name.trim().toLowerCase())),
  );
}
function validate(pack, doc, row) {
  const actual = describe(pack, doc?.toObject());
  if (
    !accessible(pack) ||
    !actual ||
    !doc.visible ||
    doc.pack !== pack.collection ||
    doc.uuid !== actual.uuid ||
    !["id", "entry", "book", "uuid", "type", "name"].every(
      (k) => row[k] === actual[k],
    )
  )
    throw Error("Source changed or is unavailable. Reopen the creator.");
}
function printedLanguages(data) {
  const list = data?.flags?.tomeshare?.structured?.languages;
  return Array.isArray(list) ? list.filter((n) => typeof n === "string" && n.trim()) : [];
}
export function mergedCustomLanguages(current, names) {
  const list = String(current ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const add = names.map((n) => n.trim()).filter((n) => !list.some((x) => x.toLowerCase() === n.toLowerCase()));
  if (!add.length) return null;
  return [...list, ...add].join(", ");
}
async function applyLanguages(actor, data) {
  const names = printedLanguages(data);
  if (!names.length) return;
  const next = mergedCustomLanguages(actor.system?.traits?.languages?.custom, names);
  if (next !== null) await actor.update({ "system.traits.languages.custom": next });
}
const busy = new WeakSet();
export async function applyChoice(actor, row) {
  requireOwner(actor);
  if (busy.has(actor)) throw Error("Finish the current choice first.");
  busy.add(actor);
  try {
    const pack = game.packs.get(row.collection);
    if (!accessible(pack) || !/^[a-zA-Z0-9]{16}$/.test(row.id))
      throw Error("Unavailable source.");
    const doc = await pack.getDocument(row.id);
    validate(pack, doc, row);
    const data = doc.toObject();
    delete data._id;
    delete data.folder;
    delete data.ownership;
    delete data.sort;
    data._stats = { compendiumSource: doc.uuid };
    data.flags.dnd5e = { ...data.flags.dnd5e, sourceId: doc.uuid };
    requireOwner(actor);
    if (duplicate(actor, row)) throw Error("Already on this sheet.");
    if (Object.keys(data.system.advancement ?? {}).length) {
      const result = await advance(actor, pack, row, data, doc);
      if (result === true) {
        await applyLanguages(actor, data);
        return true;
      }
      if (result !== null) return result;
      requireOwner(actor);
      validate(pack, doc, row);
      if (duplicate(actor, row)) throw Error("Already added.");
    }
    const created = await actor.createEmbeddedDocuments("Item", [data]);
    if (!created.length) throw Error("No item was created.");
    await applyLanguages(actor, data);
    return true;
  } finally {
    busy.delete(actor);
  }
}

// Only the adapter's closed feature pools may introduce other documents.
async function permitted(pack, doc, row, data) {
  const allowed = new Map();
  function remember(source, choice) {
    allowed.set(choice.uuid, {
      source,
      choice,
      snapshot: JSON.stringify(source.toObject()),
    });
  }
  remember(doc, row);
  for (const node of Object.values(data.system.advancement)) {
    const cfg = node.configuration ?? {};
    if (
      (node.value?.feat && Object.keys(node.value.feat).length) ||
      Object.keys(node.value?.added ?? {}).length ||
      cfg.recommendation
    )
      throw Error("Use an unused advancement source.");
    if (
      ["HitPoints", "Size", "Trait", "AbilityScoreImprovement"].includes(
        node.type,
      )
    )
      continue;
    // Keep future subclass progression, never open an unrestricted picker now.
    if (node.type === "Subclass" && row.type === "class" && node.level > 1)
      continue;
    const list =
      node.type === "ItemGrant"
        ? cfg.items
        : node.type === "ItemChoice" &&
            cfg.allowDrops === false &&
            cfg.type === "feat"
          ? cfg.pool
          : null;
    if (!Array.isArray(list) || !list.length)
      throw Error("Unsupported or open advancement.");
    for (const link of list) {
      const uuid = typeof link === "string" ? link : link?.uuid;
      const id = uuid?.split?.(".").at(-1);
      if (
        !/^[A-Za-z0-9]{16}$/.test(id) ||
        uuid !== `Compendium.${pack.collection}.Item.${id}` ||
        uuid === row.uuid
      )
        throw Error("Only imported features from the same pack are supported.");
      if (allowed.has(uuid)) continue;
      const source = await pack.getDocument(id);
      const feature = describe(pack, source?.toObject());
      if (
        feature?.type !== "feat" ||
        feature.uuid !== uuid ||
        feature.book !== row.book ||
        Object.keys(source.system.advancement ?? {}).length
      )
        throw Error("Missing or nested feature.");
      validate(pack, source, feature);
      remember(source, feature);
    }
  }
  return allowed;
}
function recheck(actor, pack, allowed) {
  requireOwner(actor);
  for (const { source, choice, snapshot } of allowed.values()) {
    validate(pack, source, choice);
    if (
      (pack.get && pack.get(choice.id) !== source) ||
      JSON.stringify(source.toObject()) !== snapshot
    )
      throw Error("The imported content changed.");
  }
}
async function advance(actor, pack, row, data, doc) {
  const Manager =
    globalThis.dnd5e?.applications?.advancement?.AdvancementManager;
  if (!Manager || game.settings.get("dnd5e", "disableAdvancements"))
    throw Error("Enable dnd5e advancements before adding this item.");
  if (row.type === "class") data.system.levels = 1;
  const allowed = await permitted(pack, doc, row, data);
  recheck(actor, pack, allowed);
  if (duplicate(actor, row)) throw Error("Already added.");
  const manager = Manager.forNewItem(actor, data);
  if (!manager.steps.length) return null;
  const before = JSON.stringify(actor.toObject?.());
  // The system's pre-completion hook is synchronous. Check its actual write set,
  // not just the original pool: native flows can also accept external drops.
  return new Promise((resolve, reject) => {
    const listeners = [];
    function finish(result, error) {
      for (const [key, id] of listeners) Hooks.off(key, id);
      if (error) reject(error);
      else resolve(result);
    }
    function watch(key, fn) {
      listeners.push([
        key,
        Hooks.on(key, (app, ...args) => {
          if (app === manager) return fn(...args);
        }),
      ]);
    }
    watch(
      "dnd5e.preAdvancementManagerComplete",
      (_changes, creates, _updates, deletes) => {
        try {
          recheck(actor, pack, allowed);
          if (deletes.length || JSON.stringify(actor.toObject?.()) !== before)
            throw Error("Sheet changed during advancement.");
          const seen = new Set();
          for (const item of creates) {
            const uuid = item.flags?.dnd5e?.sourceId;
            const choice = allowed.get(uuid)?.choice;
            if (
              !choice ||
              item.type !== choice.type ||
              item.name !== choice.name ||
              item._stats?.compendiumSource !== uuid ||
              item.flags?.tomeshare?.schemaVersion !== 1 ||
              item.flags?.tomeshare?.entryId !== choice.entry ||
              item.flags.tomeshare.bundleId !== choice.book ||
              duplicate(actor, choice) ||
              seen.has(choice.entry)
            )
              throw Error("Duplicate or unapproved advancement item.");
            seen.add(choice.entry);
          }
          if (!seen.has(row.entry)) throw Error("Missing selected item.");
        } catch (error) {
          finish(false, error);
          return false;
        }
      },
    );
    watch("dnd5e.advancementManagerComplete", () => finish(true));
    watch("closeAdvancementManager", () => finish(false));
    Promise.resolve()
      .then(() => manager.render(true))
      .catch((error) => finish(false, error));
  });
}

function escape(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
function dialog(content, buttons, render) {
  return foundry.applications.api.DialogV2.wait({
    window: {
      title: "Character Creator",
      icon: "fa-solid fa-book-open",
    },
    position: { width: 660 },
    content,
    buttons,
    render,
    rejectClose: false,
  });
}
const guides = new WeakSet();
async function guide(actor) {
  if (guides.has(actor)) return;
  guides.add(actor);
  try {
    await buildCharacter(actor);
  } finally {
    guides.delete(actor);
  }
}
function contextOf(actor) {
  const get = (type) => actor.items.find((i) => i.type === type);
  return {
    calling: get("class"),
    culture: get("race"),
    background: get("background"),
    actor,
  };
}
async function details(row) {
  const pack = game.packs.get(row.collection);
  if (!accessible(pack)) throw Error("This source is no longer accessible.");
  const doc = await pack.getDocument(row.id);
  validate(pack, doc, row);
  return doc;
}
function available(rows, actor, type) {
  const seen = new Set();
  return rows.filter((row) => {
    if (row.type !== type || duplicate(actor, row)) return false;
    const id = JSON.stringify([row.book, row.entry]);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}
async function eligible(rows, actor, type) {
  const context = contextOf(actor);
  if (type === "background") rows = await backgroundRows(rows, context.culture);
  if (type === "feat") rows = await featureRows(rows, context);
  return available(rows, actor, type);
}
async function buildCharacter(actor) {
  const initial = new Set(actor.items.map((i) => i.id));
  let step = 0;
  while (step < stages.length) {
    requireOwner(actor);
    const [title, types, hint] = stages[step];
    const { calling, culture, background } = contextOf(actor);
    const titleText = title === "CALLINGS" ? "Callings" : title;
    const header = `<small>${escape(actor.name)} · STEP ${step + 1} OF ${stages.length}</small><progress style="width:100%" value="${step + 1}" max="${stages.length}"></progress><h2>${titleText}</h2>`;
    const rows = await catalog(actor);
    if (step === 1) {
      if (!(await statsStep(actor))) return;
      await syncVitals(actor, calling);
      step++;
      continue;
    }
    if (step === 5) {
      if (!(await gearStep(actor, rows, contextOf(actor)))) return;
      break;
    }
    const current = { class: calling, race: culture, background }[types[0]];
    if (current) {
      const source = rows.find(
        (r) =>
          r.type === current.type &&
          r.entry === current.flags?.tomeshare?.entryId &&
          r.book === current.flags.tomeshare.bundleId,
      );
      if (!source)
        throw Error(
          `Cannot continue with ${current.name}. Ask the GM to share its original TomeShare import.`,
        );
      await details(source);
      step++;
      continue;
    }
    const choices = await eligible(rows, actor, types[0]);
    if (!choices.length && step !== 4) {
      await dialog(
        `${header}<p>No imported ${title.toLowerCase()} options${step === 3 ? " for " + escape(culture.name) : ""}. Ask your GM to update the import and share the Items compendium with you.</p>`,
        [{ action: "close", label: "Return to sheet" }],
      );
      return;
    }
    const list = choices.length
      ? `<input type="search" aria-label="Filter ${title}" placeholder="Filter ${title.toLowerCase()}…"><select aria-label="${title}" size="7" style="height:12em;width:100%">${choices.map((r, i) => `<option value="${i}">${escape(r.name)}</option>`).join("")}</select>`
      : "<p>No additional level-one feature choices remain.</p>";
    const buttons = [];
    if (step === 4)
      buttons.push({ action: "next", label: "Starting equipment" });
    if (choices.length)
      buttons.push({
        action: "review",
        label: "Review",
        icon: "fa-solid fa-eye",
        callback: (_event, button) =>
          Number(button.form.querySelector("select").value || "-1"),
      });
    const grants =
      step === 4
        ? actor.items
            .filter((i) => i.type === "feat" && i.flags?.tomeshare)
            .map((i) => escape(i.name))
        : [];
    const choice = await dialog(
      `${header}<p>${hint}</p>${grants.length ? `<p><b>On your sheet:</b> ${grants.join(", ")}</p>` : ""}${list}<p><small>Closing keeps confirmed changes.</small></p>`,
      buttons,
      (_event, app) => {
        const search = app.element.querySelector("input[type=search]");
        if (!search) return;
        const select = app.element.querySelector("select");
        select.selectedIndex = 0;
        search.addEventListener("input", () => {
          let first = -1;
          for (const opt of select.options) {
            opt.hidden = !opt.text
              .toLowerCase()
              .includes(search.value.trim().toLowerCase());
            if (!opt.hidden && first < 0) first = opt.index;
          }
          select.selectedIndex = first;
        });
      },
    );
    if (choice === "next" && step === 4) {
      step++;
      continue;
    }
    if (!Number.isInteger(choice)) return;
    const row = choices[choice];
    if (!row) continue;
    const doc = await details(row);
    const before = JSON.stringify(doc.toObject());
    const html = await reviewHtml(doc);
    const answer = await dialog(
      `${header}<h3>${escape(row.name)}</h3><section style="max-height:48vh;overflow:auto;padding-right:10px;overflow-wrap:anywhere">${html}</section><p>Complete any advancement prompts to save to ${escape(actor.name)}.</p>`,
      [
        { action: "back", label: "Change", type: "button" },
        { action: "apply", label: "Add to sheet", icon: "fa-solid fa-plus" },
      ],
    );
    if (answer === "back") continue;
    if (answer !== "apply") return;
    if (
      !(await eligible(await catalog(actor), actor, row.type)).some(
        (r) => r.uuid === row.uuid,
      ) ||
      before !== JSON.stringify((await details(row)).toObject())
    )
      throw Error("Choices changed. Reopen Character Creator.");
    if (await applyChoice(actor, row)) {
      if (step === 2) await syncVitals(actor, calling);
      await stylesStep(actor);
      if (step !== 4) step++;
    }
  }
  const added = actor.items.filter((i) => !initial.has(i.id));
  await dialog(
    `<h2>${escape(actor.name)}</h2><p>Added to your sheet this visit:</p><ul style="max-height:42vh;overflow:auto">${added.map((i) => `<li>${escape(i.name)}</li>`).join("")}</ul>`,
    [{ action: "done", label: "Return to sheet" }],
  );
}
function mountCreator(sheet, element) {
  const actor = sheet.actor;
  const header = element?.querySelector?.(".window-header");
  if (!header) return;
  const existing = header.querySelector(".tomeshare-creator");
  if (!owner(actor) || sheet.isEditable === false) {
    existing?.remove();
    return;
  }
  if (existing) return;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "tomeshare-creator";
  button.style.cssText =
    "width:auto;flex:0 0 auto;height:24px;padding:0 8px;pointer-events:auto;color:inherit";
  button.title = "Character Creator";
  button.textContent = "Character Creator";
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    guide(actor).catch((e) => ui.notifications.error(escape(e.message)));
  });
  header.insertBefore(
    button,
    header.querySelector("[data-action=toggleControls]"),
  );
}
export function registerCreator() {
  Hooks.on("getHeaderControlsActorSheetV2", (sheet, controls) => {
    const actor = sheet.actor;
    if (
      !owner(actor) ||
      sheet.isEditable === false ||
      controls.some((c) => c.action === "tomeshareCreator")
    )
      return;
    controls.push({
      action: "tomeshareCreator",
      label: "Character Creator",
      icon: "fa-solid fa-book-open",
      onClick: () =>
        guide(actor).catch((e) => ui.notifications.error(escape(e.message))),
    });
  });
  Hooks.on("renderCharacterActorSheet", mountCreator);
  Hooks.on("renderActorSheetV2", mountCreator);
}
