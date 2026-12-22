// Compile the bundle, not rendered HTML: tables and proficiency columns do
// not all survive the trip to an embedded Item. Only store local entry IDs.
const norm = (s) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[-,]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const words = (s) => norm(s).split(" ").sort().join(" ");
const blocks = (e) => (Array.isArray(e.body) ? e.body : []);
function compiler(entries) {
  // Tool lists can span multiple extracted tables on one page. Restrict
  // candidates to the equipment rows on pages headed by the tools list.
  const pages = new Set(
    entries
      .filter(
        (e) =>
          e.kind === "journal" &&
          (norm(blocks(e)[0]?.text) === "tools" ||
            /^tools \(p\./i.test(e.name)),
      )
      .flatMap((e) => e.provenance?.pages?.map((p) => p.start) ?? []),
  );
  const items = entries
    .filter((e) => e.kind === "equipment")
    .map((e) => ({
      id: e.id,
      name: norm(e.name.split("(")[0]),
      units: Number(
        e.name.match(
          /\((?:bundle of |set of )?(\d+)(?: feet| days?)?\)/i,
        )?.[1] ?? 1,
      ),
      tool:
        e.category === "tool" ||
        (e.category === "gear" &&
          e.provenance?.pages?.some((p) => pages.has(p.start))),
      proficiency: e.category === "weapon" ? norm(e.columns?.proficiency) : "",
    }));
  function slot(label) {
    let phrase = norm(label).replace(/^(?:any |an? )/, "");
    const count = phrase.match(/^(one|two|three|\d+) /)?.[1];
    const n = count
      ? ({ one: 1, two: 2, three: 3 }[count] ?? Number(count))
      : 1;
    phrase = phrase
      .replace(/^(one|two|three|\d+) /, "")
      .replace(/^(?:days?|feet|flasks?) of /, "");
    const pool = phrase.match(
      /^(?:(simple|martial)(?: (melee|ranged))? weapons?|tools?)$/,
    );
    if (pool && n <= 10) {
      const ids = items
        .filter((i) =>
          pool[1]
            ? i.proficiency.split(" ")[0] === pool[1] &&
              (!pool[2] || i.proficiency.split(" ")[1] === pool[2])
            : i.tool,
        )
        .map((i) => i.id);
      return Array.from({ length: n }, () => ({
        label: phrase,
        ids,
        quantity: 1,
      }));
    }
    // Match inverted table names, optional descriptors and printed pack sizes.
    const matches =
      [
        phrase,
        phrase.replace(/^belt | armou?r$/g, ""),
        phrase.replace(/s$/, ""),
      ]
        .map((s) => items.filter((i) => words(i.name) === words(s)))
        .find((a) => a.length) ??
      items.filter((i) => i.name.startsWith(phrase + " "));
    const item = matches?.length === 1 ? matches[0] : undefined;
    return [
      {
        label,
        ids: item ? [item.id] : [],
        quantity: item && count ? Math.ceil(n / item.units) : n,
      },
    ];
  }
  return (text) =>
    text
      .replace(
        /\b\d+(?:d\d+\s*\(or \d+\))?\s*\+\s*your\s+constitu(?:tion modifier|-)/gi,
        "",
      )
      .replace(/^choose 1 of:\s*/i, "")
      .replace(/\s+containing\b.*$/i, "")
      .replace(/\s+of\s+(?=\d+\s)/gi, ", ")
      .split(/\s*•\s*|\s+or\s+\([a-z]\)\s+/i)
      .map((option) =>
        option
          .split(/,\s*(?:and\s+)?|\s+(?:and|with)\s+/i)
          .map((s) => s.trim().replace(/\.$/, ""))
          .filter(Boolean)
          .flatMap(slot),
      );
}

// Each group selects one alternative; all slots in it are granted together.
export function enrichGear(entries) {
  const all = Array.from(entries instanceof Map ? entries.values() : entries),
    compile = compiler(all),
    result = new Map(),
    living = new Map();
  for (const e of all)
    for (const b of blocks(e)) {
      if (b.type !== "table") continue;
      const col = b.header?.findIndex((h) => norm(h) === "starting gear");
      if (col > 0)
        for (const row of b.rows ?? []) {
          const key = norm(row[0]?.text).split(" ")[0];
          if (key && row[col]?.text) living.set(key, row[col].text);
        }
    }
  for (const e of all) {
    if (!["class", "background", "culture"].includes(e.kind)) continue;
    const groups = [];
    let currency;
    for (const b of blocks(e)) {
      if (b.type !== "definition" || !b.text) continue;
      if (/^starting (equipment|gear)\b/i.test(b.term))
        groups.push(compile(b.text));
      if (norm(b.term) === "standard of living") {
        const text = living.get(norm(b.text.split(".")[0]));
        if (text) {
          groups.push(compile(text));
          // The final parenthesis is total weight, not another grant.
          const silver = text.match(
            /\bcontaining\s+(\d+)\s*s(?:p)?(?:\s*\(total [^()]+\))?\.?\s*$/i,
          );
          if (silver) currency = { sp: Number(silver[1]) };
        }
      }
    }
    if (groups.length)
      result.set(e.id, currency ? { groups, currency } : { groups });
  }
  return result;
}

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
  return `<select name="${name}" style="width:100%">${labels.map((l, i) => `<option value="${i}">${escape(l)}</option>`).join("")}</select>`;
}
function pick(form, name, options) {
  if (options.length === 1) return options[0];
  const value = form.querySelector(`[name="${name}"]`)?.value;
  requireSource(/^\d+$/.test(value) && options[Number(value)]);
  return options[Number(value)];
}
function display(s) {
  return (
    (s.quantity > 1 ? `${s.quantity} × ` : "") +
    (s.options.length === 1 ? s.options[0].name : s.label)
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
export async function gearStep(actor, rows, { calling, culture, background }) {
  const sources = [calling, culture, background].filter(Boolean);
  // Hydration may proxy the embedded Item, not replace its identity.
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
  if (settled(actor)) return true;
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
      if (d !== background) missing.add(d.name);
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
              label,
              quantity,
              key: `slot${groups.length}_${j}_${k}`,
            };
          }),
        )
        .filter((alt) => alt.length && alt.every((s) => s.options.length));
      if (group.length) {
        content += groupHtml(group, groups.length);
        groups.push(group);
      }
    }
  }
  if (missing.size)
    throw Error(
      `Starting gear unavailable. Reimport before claiming: ${[...missing].map(escape).join(", ")}`,
    );
  if (sp)
    content += `<p>Starting money: ${sp} sp. ${grant ? "Only added to an empty silver balance." : "Silver balance already set or unavailable; no change."}</p>`;
  content += groups.length
    ? "<p>Already owned items are skipped. Weapons, armour and shields will be equipped. Starting benefits can be claimed only once.</p>"
    : "<p>No automatic starting gear available.</p>";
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
  check();
  if (busy.has(actor)) throw Error("Finish the current gear choice first.");
  busy.add(actor);
  try {
    const pending = new Map();
    for (const { row, quantity } of selected) {
      if (actor.items.some((i) => duplicate(i, row))) continue;
      const key = JSON.stringify([row.type, norm(row.name)]);
      const prior = pending.get(key);
      if (prior) prior.quantity += quantity;
      else pending.set(key, { row, quantity });
    }
    const loaded = await Promise.all(
      [...pending.values()].map(async (item) => {
        const { row } = item,
          pack = game.packs.get(row.collection);
        requireSource(accessible(pack) && /^[a-zA-Z0-9]{16}$/.test(row.id));
        return { ...item, pack, doc: await pack.getDocument(row.id) };
      }),
    );
    check();
    if (settled(actor)) return true;
    if (!selected.length) return true;
    // Foundry creates embedded Items separately. Reserve before that write:
    // a partial create or lost acknowledgement must never reopen the chooser.
    const prepare = () =>
      loaded
        .filter(({ row }) => !actor.items.some((i) => duplicate(i, row)))
        .map(sourceData);
    prepare();
    await actor.update({ [receiptPath]: "pending" });
    check();
    requireSource(receipt(actor) === "pending");
    const data = prepare();
    if (data.length) {
      const created = await actor.createEmbeddedDocuments("Item", data);
      if (created.length !== data.length)
        throw Error("Some starting gear was not added. Review inventory.");
    }
    check();
    requireSource(receipt(actor) === "pending");
    // Never infer eligibility from the balance alone: spending down to
    // zero must not reset the claim. Commit silver and completion together.
    const update = { [receiptPath]: "done" };
    if (grant && emptySilver()) update["system.currency.sp"] = sp;
    await actor.update(update);
    requireSource(receipt(actor) === "done");
    return true;
  } finally {
    busy.delete(actor);
  }
}
