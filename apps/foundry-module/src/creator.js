import {
  reconcileLanguages,
  collectLanguageKeys,
  normalizeLanguage,
} from "./lotr-compat.js";
import { prepareBranch, applyBranch } from "./creator-subculture.js";
import { ensureCultureGrants } from "./creator-culture-grants.js";
import { nativeLotrActive } from "./lotr-mode.js";
import { classify, version, elvenCulture, isElfLord } from "./creator-books.js";
import { isEntitled } from "./creator-access.js";
import { guardCreatorAdvancement } from "./creator-advancement-guard.js";
import { creatorItemManager } from "./creator-feature-advance.js";
import { silentAdvance } from "./creator-silent.js";
import { openCreatorWorkspace } from "./creator-workspace.js";
import { reconcileSkills } from "./creator-skills.js";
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
    item.visible === false ||
    flags?.schemaVersion !== 1 ||
    flags.creatorAllowed === false ||
    (flags.gmOnly === true && !game.user.isGM) ||
    (flags.requiresBooks != null &&
      (!Array.isArray(flags.requiresBooks) ||
        !flags.requiresBooks.every((x) => typeof x === "string" && x))) ||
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
    comparisonHash: flags.comparisonHash,
    hash: flags.contentHash,
    mapper: flags.mapperVersion,
    patron: flags.patron === true,
    requires: flags.requiresBooks ?? [],
    label: pack.metadata.label,
    uuid: `Compendium.${pack.collection}.Item.${id}`,
  };
}
export async function catalog(actor) {
  requireOwner(actor);
  const rows = [];
  const titles = new Map();
  for (const pack of game.packs.values()) {
    if (!accessible(pack)) continue;
    const index = await pack.getIndex({
      fields: [
        "flags.tomeshare.entryId",
        "flags.tomeshare.bundleId",
        "flags.tomeshare.provenance.book.title",
        "flags.tomeshare.schemaVersion",
        ...[
          "comparisonHash",
          "contentHash",
          "mapperVersion",
          "creatorAllowed",
          "gmOnly",
          "patron",
          "requiresBooks",
        ].map((k) => "flags.tomeshare." + k),
      ],
    });
    if (!accessible(pack)) continue;
    for (const item of index.values()) {
      const row = describe(pack, item);
      if (!row) continue;
      rows.push(row);
      const title = item.flags.tomeshare.provenance?.book?.title;
      if (
        typeof title === "string" &&
        title.trim() &&
        title.trim() !== row.book
      )
        titles.set(row.book, title.trim());
    }
  }
  requireOwner(actor);
  for (const row of rows)
    if (titles.has(row.book)) row.bookTitle = titles.get(row.book);
  return classify(rows, elvenCulture(actor));
}

function duplicate(actor, row) {
  return actor.items.some(
    (i) =>
      i.flags?.tomeshare?.entryId === row.entry ||
      i._stats?.compendiumSource === row.uuid ||
      i.flags?.dnd5e?.sourceId === row.uuid ||
      (i.type === row.type &&
        ((!isElfLord(row) &&
          ["class", "race", "background"].includes(i.type)) ||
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
    row.id !== actual.id ||
    version(row) !== version(actual)
  )
    throw Error("Source changed or is unavailable. Reopen the creator.");
}
function printedLanguages(data) {
  const list = data?.flags?.tomeshare?.structured?.languages;
  return Array.isArray(list)
    ? list.filter((n) => typeof n === "string" && n.trim())
    : [];
}
export function mergedCustomLanguages(current, names) {
  const list = String(current ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const add = names
    .map((n) => n.trim())
    .filter((n) => !list.some((x) => x.toLowerCase() === n.toLowerCase()));
  if (!add.length) return null;
  return [...list, ...add].join(", ");
}
async function applyLanguages(actor, data) {
  let names = printedLanguages(data);
  if (names.length && nativeLotrActive()) {
    const known = collectLanguageKeys();
    const learned = actor.system?.traits?.languages?.value;
    names = names.filter((name) => {
      const path = known[normalizeLanguage(name)];
      return !path || !learned?.has?.(path.split(":").at(-1));
    });
  }
  if (!names.length) return;
  const next = mergedCustomLanguages(
    actor.system?.traits?.languages?.custom,
    names,
  );
  if (next !== null)
    await actor.update({ "system.traits.languages.custom": next });
}
export async function checkedSource(actor, row) {
  requireOwner(actor);
  const pack = game.packs.get(row.collection);
  if (!accessible(pack) || !/^[a-zA-Z0-9]{16}$/.test(row.id))
    throw Error("Unavailable source.");
  const doc = await pack.getDocument(row.id);
  if (row.requires?.length) {
    const current = (await catalog(actor)).find((r) => r.uuid === row.uuid);
    if (!current || current.blocked) throw Error("Missing required book.");
  }
  requireOwner(actor);
  validate(pack, doc, row);
  return doc;
}
const busy = new WeakSet();
export async function finishCulture(actor, race) {
  if (!race) throw Error("Culture did not appear on the sheet.");
  requireOwner(actor);
  await applyLanguages(actor, race);
  await applyBranch(actor, race);
  await ensureCultureGrants(actor, race);
}
export async function applyChoice(actor, row, subculture, answers) {
  requireOwner(actor);
  if (busy.has(actor)) throw Error("Finish the current choice first.");
  busy.add(actor);
  try {
    const pack = game.packs.get(row.collection);
    const doc = await checkedSource(actor, row);
    const [current] = classify([{ ...row, requires: [] }], elvenCulture(actor));
    if (current.blocked || current.patron)
      throw Error(current.blocked || "Patron entries are applied at Finish.");
    const copy = doc.toObject();
    if (row.type === "race") {
      copy.flags["tomeshare-import"] = {
        ...copy.flags["tomeshare-import"],
        creatorCulture: true,
      };
      prepareBranch(copy, { ...row, name: copy.name }, subculture);
    }
    const data = reconcileLanguages(copy);
    const step =
      row.type === "class"
        ? "calling"
        : row.type === "race"
          ? "culture"
          : row.type;
    const suppliedStyle =
      answers?.[step]?.creatorStylePick ?? answers?.creatorStylePick;
    const styleKey = Array.isArray(suppliedStyle)
      ? suppliedStyle[0]
      : suppliedStyle;
    if (
      typeof styleKey === "string" &&
      styleKey &&
      data.flags?.tomeshare?.creatorStyles
    ) {
      data.flags.tomeshare = {
        ...data.flags.tomeshare,
        creatorStylePick: styleKey,
      };
    }
    const finishGrants = async () => {
      if (typeof styleKey === "string" && styleKey) {
        const item = actor.items.find(
          (candidate) =>
            candidate.type === row.type &&
            (candidate.flags?.dnd5e?.sourceId === doc.uuid ||
              candidate.flags?.tomeshare?.entryId === row.entry),
        );
        if (item && item.flags?.tomeshare?.creatorStylePick !== styleKey)
          await item.update({ "flags.tomeshare.creatorStylePick": styleKey });
      }
      if (row.type !== "race") return applyLanguages(actor, data);
      if (row.type === "race")
        await finishCulture(
          actor,
          actor.items.find(
            (i) =>
              i.type === "race" && i.flags?.tomeshare?.entryId === row.entry,
          ),
        );
    };
    reconcileSkills(data);
    delete data._id;
    delete data.folder;
    delete data.ownership;
    delete data.sort;
    data._stats = { compendiumSource: doc.uuid };
    data.flags.dnd5e = { ...data.flags.dnd5e, sourceId: doc.uuid };
    requireOwner(actor);
    if (duplicate(actor, row)) throw Error("Already on this sheet.");
    if (Object.keys(data.system.advancement ?? {}).length) {
      const result = await advance(actor, pack, row, data, doc, answers);
      if (result === true) {
        await finishGrants();
        return true;
      }
      if (result !== null) return result;
      requireOwner(actor);
      validate(pack, doc, row);
      if (duplicate(actor, row)) throw Error("Already added.");
    }
    const created = await actor.createEmbeddedDocuments("Item", [data]);
    if (!created.length) throw Error("No item was created.");
    await finishGrants();
    return true;
  } finally {
    busy.delete(actor);
  }
}

// Finish grants the selected patron's printed entry (the Fellowship Bonus
// Advantage) exactly once (user decision 2026-12-26). Patron rows never go
// through applyChoice — they are blocked there by design — so this is the
// dedicated path: the same compendium-source copy a feature choice makes,
// minus reconciliation/advancement (patron entries carry prose only).
export async function applyPatronGrant(actor, row) {
  requireOwner(actor);
  const doc = await checkedSource(actor, row);
  validate(game.packs.get(row.collection), doc, row);
  if (duplicate(actor, row)) return false; // already on the sheet
  const data = doc.toObject();
  delete data._id;
  delete data.folder;
  delete data.ownership;
  delete data.sort;
  data._stats = { compendiumSource: doc.uuid };
  data.flags.dnd5e = { ...data.flags.dnd5e, sourceId: doc.uuid };
  requireOwner(actor);
  const created = await actor.createEmbeddedDocuments("Item", [data]);
  return created.length > 0;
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
async function advance(actor, pack, row, data, doc, answers) {
  const Manager =
    globalThis.dnd5e?.applications?.advancement?.AdvancementManager;
  if (!Manager || game.settings.get("dnd5e", "disableAdvancements"))
    throw Error("Enable dnd5e advancements before adding this item.");
  if (row.type === "class") data.system.levels = 1;
  const allowed = await permitted(pack, doc, row, data);
  recheck(actor, pack, allowed);
  if (duplicate(actor, row)) throw Error("Already added.");
  const manager = creatorItemManager(Manager, actor, data);
  if (!manager.steps.length) return null;
  const before = JSON.stringify(actor.toObject?.());
  // All Creator choices are planned inline, features included: the answers
  // arrive keyed by advancement id and the same silent completion applies
  // them without ever showing the native dialog (no sheet back-and-forth).
  const silent = answers !== undefined;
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
    if (!silent)
      watch("dnd5e.preAdvancementManagerRender", () =>
        guardCreatorAdvancement(manager),
      );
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
      .then(() =>
        silent ? silentAdvance(manager, answers) : manager.render(true),
      )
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
export async function guide(actor, sheet) {
  requireOwner(actor);
  if (sheet && (sheet.actor !== actor || sheet.isEditable === false)) return;
  const access = isEntitled(game.user);
  if (!access.allowed) {
    ui.notifications.warn(access.message);
    return;
  }
  return openCreatorWorkspace(actor);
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
  // ApplicationV2 otherwise captures the pointer for dragging on slight movement.
  button.className = "tomeshare-creator header-control";
  button.dataset.action = "tomeshareCreator";
  button.style.cssText =
    "width:auto;flex:0 0 auto;height:24px;padding:0 8px;pointer-events:auto;color:inherit";
  button.title = "Character Creator";
  button.textContent = "Character Creator";
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    return guide(actor, sheet).catch((e) =>
      ui.notifications.error(escape(e.message)),
    );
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
        guide(actor, sheet).catch((e) =>
          ui.notifications.error(escape(e.message)),
        ),
    });
  });
  Hooks.on("renderCharacterActorSheet", mountCreator);
  Hooks.on("renderActorSheetV2", mountCreator);
}
