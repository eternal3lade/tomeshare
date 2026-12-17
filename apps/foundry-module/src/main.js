/**
 * TomeShare Import — minimal Phase 0 module UI.
 * Sidebar button → form dialog (bundle file picker + pack id) → duplicate-safe
 * import into a world compendium → verified summary notification.
 *
 * All mapping/planning logic is bundled from @tomeshare/foundry-adapter
 * (build.mjs); this file only wires Foundry UI + document calls.
 */
import { validateBundle } from "@tomeshare/schema";
import { escapeHtml, FLAG_KEY, planImport } from "@tomeshare/foundry-adapter";

const BUNDLE_DIR = "modules/tomeshare-import/bundles";

const notify = (message, type = "info") => {
  if (ui.notifications?.[type]) return ui.notifications[type](message);
  if (typeof Notifications === "function" && Notifications[type])
    return Notifications[type](message);
  console[type === "warn" ? "warn" : "error"](message);
};

Hooks.on("ready", () => {
  if (!game.user.isGM) return;
  globalThis.__tomeshareImport = runImport; // debug/test entry point
  const mount = document.querySelector("#settings");
  if (!mount || document.querySelector(".tomeshare-import")) return;
  const btn = document.createElement("button");
  btn.className = "tomeshare-import";
  btn.type = "button";
  btn.style.margin = "0.5em 0 0 0";
  btn.innerHTML = '<i class="fas fa-file-import"></i> TomeShare Import';
  btn.addEventListener("click", openDialog);
  mount.appendChild(btn);
});

async function bundleListing() {
  const browsed = await FilePicker.browse("data", BUNDLE_DIR, {
    extensions: [".json"],
    wildcard: false,
  });
  return (browsed.files || []).map((f) => ({
    path: typeof f === "string" ? f : f.path,
    size: f.size ?? 0,
  }));
}

function openDialog() {
  bundleListing()
    .then((bundles) => {
      const options = bundles.length
        ? bundles
            .map(
              (b) =>
                `<option value="${escapeHtml(b.path).replaceAll('"', "&quot;")}">${escapeHtml(b.path)} (${Math.round(b.size / 1024)} KB)</option>`,
            )
            .join("")
        : `<option value="">(no bundles found in ${BUNDLE_DIR})</option>`;
      new Dialog({
        title: "TomeShare Import",
        content: `
        <form>
          <div class="form-group">
            <label>Content bundle</label>
            <select name="file">${options}</select>
          </div>
          <div class="form-group">
            <label>Target world compendium</label>
            <input type="text" name="pack" placeholder="derived from bundle id"/>
          </div>
        </form>`,
        buttons: {
          import: {
            label: "Import",
            icon: '<i class="fas fa-file-import"></i>',
            callback: async (html) => {
              const file = html.find('[name="file"]').val();
              const packId = (html.find('[name="pack"]').val() || "").trim();
              if (!file)
                return notify("TomeShare: choose a bundle file first.", "warn");
              await runImport(file, packId);
            },
          },
        },
        default: "import",
      }).render(true);
    })
    .catch((e) => {
      console.error("TomeShare bundle listing failed", e);
      notify(`TomeShare: could not list bundles (${e.message})`, "error");
    });
}

async function runImport(file, packId) {
  try {
    // data-directory paths are served at the app root (modules/, images/, …)
    const raw = await fetch(`/${file}`).then((r) =>
      r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`)),
    );
    const result = validateBundle(JSON.parse(raw));
    if (!result.ok)
      throw new Error(`invalid bundle at ${result.errors[0].path}`);
    const bundle = result.data;
    const slug = packId || `tomeshare-${bundle.bundleId.slice(0, 8)}`;
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(slug))
      throw new Error(
        "use a lowercase pack id with letters, numbers, hyphens or underscores",
      );
    const groups = new Map();
    const ids = new Set();
    for (const entry of bundle.entries) {
      if (ids.has(entry.id)) throw new Error("duplicate entry id");
      ids.add(entry.id);
      const type = kindToDocType(entry.kind);
      if (!type) throw new Error("unsupported entry kind");
      if (!groups.has(type)) groups.set(type, []);
      groups.get(type).push(entry);
    }
    // Resolve every destination before creating packs or writing documents.
    const packs = game.packs.filter((p) => p.metadata.packageType === "world");
    const jobs = [];
    for (const [type, entries] of groups) {
      const name = type === "Item" ? slug : `${slug}-${type.toLowerCase()}`;
      const collection = `world.${name}`;
      const pack = packs.find((p) => p.collection === collection);
      if (pack && (pack.documentName !== type || pack.locked))
        throw new Error(
          `${collection} is locked or has the wrong document type`,
        );
      const existing = pack ? await pack.getDocuments() : [];
      const plan = planImport(
        { bundleId: bundle.bundleId, entries },
        existing.map((d) => ({ _id: d.id, flags: d.flags })),
      );
      const DocumentClass = await getDocumentClass(type);
      jobs.push({
        name,
        type,
        collection,
        pack,
        entries,
        plan,
        byId: new Map(existing.map((d) => [d.id, d])),
        create: plan.create.map((p) => new DocumentClass(p.data)),
      });
    }
    for (const job of jobs) {
      const { name, type, collection, entries, plan, byId, create } = job;
      const pack = job.pack ?? (await createPack(name, type));
      for (const doc of create) await pack.importDocument(doc);
      for (const update of plan.update)
        await byId.get(update._id).update(stripId(update.data));
      const expected = new Set(entries.map((e) => e.id));
      const after = await pack.getDocuments();
      const owned = after
        .map((d) => d.flags?.[FLAG_KEY])
        .filter(
          (f) => f?.bundleId === bundle.bundleId && expected.has(f.entryId),
        );
      const verified = new Set(owned.map((f) => f.entryId)).size;
      if (verified !== expected.size || owned.length !== verified) {
        notify(
          `TomeShare: verification mismatch in ${collection} (${verified}/${expected.size} distinct, ${owned.length} matching documents)`,
          "warn",
        );
      } else {
        notify(
          `TomeShare: ${collection} → created ${create.length}, updated ${plan.update.length}, skipped ${plan.skip.length} (verified ${verified})`,
          "info",
        );
      }
    }
  } catch (e) {
    console.error("TomeShare import failed", e);
    notify(`TomeShare import failed: ${e.message}`, "error");
  }
}

function stripId(data) {
  const { _id, ...rest } = data;
  void _id;
  return rest;
}

function kindToDocType(kind) {
  switch (kind) {
    case "feature":
      return "Item";
    case "journal":
    case "species":
    case "class":
    case "subclass":
    case "background":
      return "JournalEntry";
    case "table":
      return "RollTable";
    case "adversary":
      return "Actor";
    default:
      return null;
  }
}

let _classCache = {};
async function getDocumentClass(docName) {
  if (_classCache[docName]) return _classCache[docName];
  let Cls =
    game.documentClasses?.[docName]?.system?.documentClass ??
    game.documentClasses?.[docName]?.defaultObject;
  if (!Cls) Cls = CONFIG[docName]?.documentClass;
  if (!Cls) {
    const pkg = game.system.id === "dnd5e" ? game.dnd5e : null;
    const map = {
      Item: "Item5e",
      Actor: "Actor5e",
      JournalEntry: "JournalEntry5e",
      RollTable: "RollTable5e",
    };
    Cls = pkg?.documents?.[map[docName]];
  }
  if (!Cls) throw new Error(`cannot resolve document class for ${docName}`);
  _classCache[docName] = Cls;
  return Cls;
}

async function createPack(slug, documentName) {
  const title = `TomeShare (${slug})`;
  await CompendiumCollection.createCompendium({
    type: documentName,
    label: title,
    name: slug,
    path: `world/${slug}`,
    ownership: { PLAYER: "OBSERVER" },
    config: { scope: "world" },
  });
  game.packs.get(`world.${slug}`)?.load?.();
  return game.packs.get(`world.${slug}`);
}
