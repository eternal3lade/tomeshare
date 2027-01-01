import { BOOKS } from "./books.js";
import { reconcileWeaponType } from "./creator-weapons.js";
import { norm } from "./enrich-gear.js";

const types = new Set([
  "equipment",
  "weapon",
  "tool",
  "loot",
  "container",
  "consumable",
]);
const escape = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
const flag = (i) => i?.flags?.tomeshare;
function requireSource(ok) {
  if (!ok)
    throw Error(
      "Starting gear source changed or is unavailable. Reopen the creator.",
    );
}
function accessible(pack) {
  return (
    pack?.metadata?.packageType === "world" &&
    /^world\.[a-z0-9][a-z0-9_-]*$/.test(pack.collection) &&
    game.packs.get(pack.collection) === pack &&
    pack.documentName === "Item" &&
    pack.visible &&
    pack.testUserPermission(game.user, "OBSERVER")
  );
}
function duplicate(item, row) {
  return (
    flag(item)?.entryId === row.entry ||
    item._stats?.compendiumSource === row.uuid ||
    item.flags?.dnd5e?.sourceId === row.uuid ||
    (item.type === row.type && norm(item.name) === norm(row.name))
  );
}
function sourceData({ row, quantity, pack, doc }) {
  const data = doc?.toObject(),
    f = flag(data);
  requireSource(
    accessible(pack) &&
      doc?.visible &&
      doc.pack === row.collection &&
      doc.uuid === row.uuid &&
      row.uuid === `Compendium.${pack.collection}.Item.${row.id}` &&
      data?._id === row.id &&
      data.type === row.type &&
      data.name === row.name &&
      f?.schemaVersion === 1 &&
      f.entryId === row.entry &&
      f.bundleId === row.book &&
      !Object.keys(data.system.advancement ?? {}).length,
  );
  for (const key of ["_id", "folder", "ownership", "sort"]) delete data[key];
  data._stats = { compendiumSource: doc.uuid };
  data.flags.dnd5e = { ...data.flags.dnd5e, sourceId: doc.uuid };
  data.system.quantity = quantity;
  reconcileWeaponType(data);
  // Mundane supplies also map to equipment, but should stay in the pack.
  if (["weapon", "equipment", "tool"].includes(row.type))
    data.system.equipped =
      row.type === "weapon" ||
      ["light", "medium", "heavy", "shield", "natural"].includes(
        data.system.type?.value,
      ) ||
      !!f.structured?.acPrinted;
  return data;
}
function select(name, labels) {
  return `<select data-gear="${name}" name="${name}" style="width:100%">${labels.map((l, i) => `<option value="${i}">${escape(l)}</option>`).join("")}</select>`;
}
function pick(form, name, options) {
  if (options.length === 1) return options[0];
  const value = form.querySelector(`[name="${name}"]`)?.value;
  requireSource(/^\d+$/.test(value) && options[Number(value)]);
  return options[Number(value)];
}
function requireChoice(ok) {
  if (!ok)
    throw Error(
      "Your saved gear selection is no longer valid. Reopen the equipment step and choose again.",
    );
}
function display(s) {
  return (
    (s.quantity > 1 ? `${s.quantity} × ` : "") +
    (s.choice ? s.label : s.options[0].name)
  );
}
function groupHtml(group, i) {
  const label = (alt) => alt.map(display).join(" + ");
  const heading =
    group.length > 1
      ? select(`group${i}`, group.map(label))
      : `<p>${escape(label(group[0]))}</p>`;
  return `<section>${heading}${group
    .map(
      (alt, j) =>
        `<div data-option="${j}" ${j ? "hidden" : ""}>${alt
          .map((s) =>
            s.options.length > 1
              ? `<label>${escape(s.label)}${select(
                  s.key,
                  s.options.map((r) => r.name),
                )}</label>`
              : "",
          )
          .join("")}</div>`,
    )
    .join("")}</section>`;
}
function chooser(name, label, options, value) {
  return `<label>${escape(label)}<select data-gear="${name}" name="${name}" style="width:100%" required><option value="">Choose…</option>${options.map(([id, text]) => `<option value="${escape(id).replaceAll('"', "&quot;")}"${value === id ? " selected" : ""}>${escape(text)}</option>`).join("")}</select></label>`;
}
// Rebuild from the imported plan, never from submitted keys. Only the active
// branch can contribute to the draft, review text or eventual grant.
function resolveGroup(group, i, input, state) {
  const name = `group${i}`;
  let html = "";
  let alt = group[0];
  if (group.length > 1) {
    const options = group.map((slots, j) => [
      String(j),
      `${String.fromCharCode(65 + j)}. ${slots.map(display).join(" + ")}`,
    ]);
    const value = input[name];
    html = chooser(name, `Equipment choice ${i + 1}`, options, value);
    alt = group[options.findIndex(([id]) => id === value)];
    if (alt) state.selection[name] = value;
    else state.complete = false;
  }
  for (const slot of alt ?? []) {
    const { key, options, label, quantity } = slot;
    let row = options[0];
    if (slot.choice) {
      const value = input[key];
      row =
        options.find((r) => r.entry === value) ??
        options.find((r) => r.id === value || r.name === value) ??
        (/^(0|[1-9]\d*)$/.test(value) ? options[Number(value)] : undefined);
      const siblings = alt.filter((s) => s.label === label);
      const title =
        siblings.length > 1
          ? `${label} (${siblings.indexOf(slot) + 1} of ${siblings.length})`
          : label;
      html += chooser(
        key,
        title,
        options.map((r) => [r.entry, r.name]),
        row?.entry,
      );
      if (row) state.selection[key] = row.entry;
      else state.complete = false;
    } else html += `<p>${escape(display(slot))}</p>`;
    if (row) state.selected.push({ row, quantity });
  }
  return `<section>${html}</section>`;
}
const busy = new WeakSet();
const receiptPath = "flags.tomeshare-import.startingGear";
const receipt = (actor) => actor.flags?.["tomeshare-import"]?.startingGear;
function settled(actor) {
  if (receipt(actor) === "done") return true;
  if (receipt(actor) != null)
    throw Error(
      "Starting gear was interrupted. Ask the GM to check inventory and currency before retrying.",
    );
  return false;
}
function computeGearContext(
  actor,
  rows,
  { calling, culture, background },
  input = {},
  dialog = false,
) {
  const state = { selection: {}, complete: true, selected: [] };
  const sources = [calling, culture, background].filter(Boolean);
  const embedded = sources.map((d) =>
    actor.items.find(
      (i) =>
        i === d ||
        (d.id &&
          i.id === d.id &&
          i.type === d.type &&
          flag(i)?.entryId === flag(d)?.entryId &&
          flag(i)?.bundleId === flag(d)?.bundleId),
    ),
  );
  const snapshot = () => JSON.stringify([...sources, ...embedded].map(flag));
  const initial = snapshot();
  function check() {
    requireSource(
      game.system.id === "dnd5e" &&
        actor.type === "character" &&
        actor.isOwner === true &&
        !actor.pack &&
        embedded.every((d) => d && actor.items.some((i) => i === d)) &&
        initial === snapshot(),
    );
  }
  check();
  if (settled(actor)) return { settled: true, check };
  const sp = flag(culture)?.creatorGear?.currency?.sp ?? 0;
  requireSource(Number.isSafeInteger(sp) && sp >= 0 && sp <= 999);
  const emptySilver = () => actor.system?.currency?.sp === 0;
  const grant = sp > 0 && emptySilver();
  const groups = [],
    missing = new Set();
  let content = "";
  for (const d of sources) {
    const f = flag(d),
      plan = f?.creatorGear;
    if (!plan) {
      // This supplement supplies neither calling kits nor a living table.
      const supplemental = BOOKS.some(
        (b) =>
          b.id === "keepers-elven-rings" &&
          b.title === f?.provenance?.book?.title,
      );
      if (d !== background && !supplemental) missing.add(d.name);
      continue;
    }
    requireSource(f.schemaVersion === 1 && f.bundleId && f.entryId);
    const available = new Map();
    for (const row of rows)
      if (
        types.has(row.type) &&
        row.book === f.bundleId &&
        !available.has(row.entry)
      )
        available.set(row.entry, row);
    content += `<h3>${escape(d.name)}</h3>`;
    for (const alternatives of plan.groups) {
      const group = alternatives
        .map((alt, j) =>
          alt.map(({ label, ids, quantity }, k) => {
            requireSource(
              Number.isSafeInteger(quantity) && quantity > 0 && quantity <= 999,
            );
            const options = ids
              .map((id) => available.get(id))
              .filter(Boolean)
              .sort((a, b) => a.name.localeCompare(b.name));
            if (!options.length) missing.add(label);
            return {
              options,
              choice: ids.length > 1,
              label,
              quantity,
              key: `slot${groups.length}_${j}_${k}`,
            };
          }),
        )
        .filter((alt) => alt.length && alt.every((s) => s.options.length));
      if (group.length) {
        content += dialog
          ? groupHtml(group, groups.length)
          : resolveGroup(group, groups.length, input, state);
        groups.push(group);
      }
    }
  }
  if (missing.size)
    throw Error(
      `Starting gear unavailable. Reimport before claiming: ${[...missing].map(escape).join(", ")}`,
    );
  let summary = "";
  if (sp)
    summary = `Starting money: ${sp} sp. ${grant ? "Only added to an empty silver balance." : "Silver balance already set or unavailable; no change."}`;
  content += sp ? `<p>${summary}</p>` : "";
  content += groups.length
    ? "<p>Already owned items are skipped. Weapons, armour and shields will be equipped. Starting benefits can be claimed only once.</p>"
    : "<p>No automatic starting gear available.</p>";
  return {
    ...state,
    settled: false,
    check,
    groups,
    sp,
    grant,
    emptySilver,
    content,
    summary,
  };
}

function stack(selected) {
  const pending = new Map();
  for (const { row, quantity } of selected) {
    const key = JSON.stringify([row.type, norm(row.name)]);
    const prior = pending.get(key);
    if (prior) prior.quantity += quantity;
    else pending.set(key, { row, quantity });
  }
  return [...pending.values()];
}
export async function gearModel(actor, rows, context, selection = {}) {
  const ctx = computeGearContext(actor, rows, context, selection);
  if (ctx.settled)
    return {
      html: "<p>Already claimed.</p>",
      valid: true,
      summary: "Already claimed.",
      complete: true,
      selection: {},
    };
  return {
    html: `<div style="max-height:65vh;overflow:auto">${ctx.content}</div>`,
    valid: true,
    complete: ctx.complete,
    selection: ctx.selection,
    summary:
      [
        ...stack(ctx.selected).map(({ row, quantity }) =>
          quantity > 1 ? `${quantity} × ${row.name}` : row.name,
        ),
        ctx.complete ? "" : "Choose remaining equipment",
        ctx.summary,
      ]
        .filter(Boolean)
        .join(", ") || "No monetary grant.",
  };
}

export async function applyGear(actor, rows, context, selection = {}) {
  const ctx = computeGearContext(actor, rows, context, selection);
  if (ctx.settled) return true;
  requireChoice(
    ctx.complete &&
      ctx.groups.every(
        (group, i) =>
          group.length > 1 || [undefined, "0"].includes(selection[`group${i}`]),
      ),
  );
  return claim(actor, ctx, ctx.selected);
}
async function claim(actor, ctx, selected) {
  ctx.check();
  if (busy.has(actor)) throw Error("Finish the current gear choice first.");
  busy.add(actor);
  try {
    const loaded = await Promise.all(
      stack(selected)
        .filter(({ row }) => !actor.items.some((i) => duplicate(i, row)))
        .map(async (item) => {
          const { row } = item,
            pack = game.packs.get(row.collection);
          requireSource(accessible(pack) && /^[a-zA-Z0-9]{16}$/.test(row.id));
          return { ...item, pack, doc: await pack.getDocument(row.id) };
        }),
    );
    ctx.check();
    if (settled(actor)) return true;
    // Even when every gear row is already owned the model has promised
    // "Starting money: … added": run the receipt + currency writes anyway;
    // the create step below is already guarded by data.length.
    const prepare = () =>
      loaded
        .filter(({ row }) => !actor.items.some((i) => duplicate(i, row)))
        .map(sourceData);
    prepare();
    await actor.update({ [receiptPath]: "pending" });
    ctx.check();
    requireSource(receipt(actor) === "pending");
    const data = prepare();
    if (data.length) {
      const created = await actor.createEmbeddedDocuments("Item", data);
      if (created.length !== data.length)
        throw Error("Some starting gear was not added. Review inventory.");
    }
    ctx.check();
    requireSource(receipt(actor) === "pending");
    const update = { [receiptPath]: "done" };
    if (ctx.grant && ctx.emptySilver()) update["system.currency.sp"] = ctx.sp;
    await actor.update(update);
    requireSource(receipt(actor) === "done");
    return true;
  } finally {
    busy.delete(actor);
  }
}

export async function gearStep(actor, rows, context) {
  const ctx = computeGearContext(actor, rows, context, {}, true);
  if (ctx.settled) return true;
  const { content, groups } = ctx;
  const selected = await foundry.applications.api.DialogV2.wait({
    window: { title: "TomeShare · Starting gear" },
    position: { width: 580 },
    rejectClose: false,
    content: `<div style="max-height:65vh;overflow:auto">${content}</div>`,
    render: (_event, app) => {
      for (const field of app.element.querySelectorAll('select[name^="group"]'))
        field.addEventListener("change", () => {
          for (const div of field.parentElement.querySelectorAll(
            "[data-option]",
          ))
            div.hidden = div.dataset.option !== field.value;
        });
    },
    buttons: [
      { action: "cancel", label: "Cancel", callback: () => false },
      {
        action: "apply",
        label: groups.length ? "Add starting gear" : "Continue",
        callback: (_event, { form }) => {
          // DialogV2 disables the buttons before invoking us. Let it settle
          // wait() and close normally even for a tampered selection.
          try {
            const chosen = groups.map((g, i) => pick(form, `group${i}`, g));
            return chosen.flat().map((s) => ({
              row: pick(form, s.key, s.options),
              quantity: s.quantity,
            }));
          } catch (error) {
            return error;
          }
        },
      },
    ],
  });
  if (selected instanceof Error) throw selected;
  if (!Array.isArray(selected)) return false;
  return claim(actor, ctx, selected);
}
