/**
 * TomeShare Import — minimal Phase 0 module UI.
 * Sidebar button → form dialog (bundle file picker + pack id) → duplicate-safe
 * import into a world compendium → verified summary notification.
 *
 * All mapping/planning logic is bundled from @tomeshare/foundry-adapter
 * (build.mjs); this file only wires Foundry UI + document calls.
 */
import { FLAG_KEY, planImport } from "@tomeshare/foundry-adapter";

const BUNDLE_DIR = "modules/tomeshare-import/bundles";

const notify = (message, type = "info") => {
  if (ui.notifications?.[type]) return ui.notifications[type](message);
  if (typeof Notifications === "function" && Notifications[type])
    return Notifications[type](message);
  console[type === "warn" ? "warn" : "error"](message);
};

Hooks.on("ready", () => {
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
                `<option value="${b.path}">${b.path} (${Math.round(b.size / 1024)} KB)</option>`,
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
    const bundle = JSON.parse(raw);
    if (!bundle.entries || !bundle.bundleId)
      throw new Error("not a TomeShare bundle");

    const slug =
      packId ||
      bundle.pack ||
      `tomeshare-${String(bundle.bundleId).slice(0, 8)}`;
    const collection = `world.${slug}`;

    // v14: metadata.scope is gone; world packs are metadata.packageType === "world"
    const packs = game.packs.filter((p) => p.metadata.packageType === "world");
    const byDocType = new Map();
    for (const e of bundle.entries) {
      const t = kindToDocType(e.kind);
      if (t) (byDocType.get(t) ?? byDocType.set(t, []).get(t)).push(e);
    }
    if (!byDocType.size)
      return notify("TomeShare: no importable entries.", "warn");

    const totals = { created: 0, updated: 0, skipped: 0 };
    for (const [docName, entries] of byDocType) {
      // Pack names are globally unique per world: only the primary (Item)
      // pack keeps the bare slug; other document types get suffixed packs.
      const suffix = docName === "Item" ? "" : `-${docName.toLowerCase()}`;
      const packSlug = `${slug}${suffix}`;
      const packCollection = `world.${packSlug}`;
      const pack =
        packs.find(
          (p) => p.collection === packCollection && p.documentName === docName,
        ) ?? (await createPack(packSlug, docName));

      const existing = await pack.getDocuments();
      const existingView = existing.map((d) => ({ _id: d.id, flags: d.flags }));
      const plan = planImport(
        { bundleId: bundle.bundleId, entries },
        existingView,
      );

      // the system-specialized class (Item5e etc.) resolved from package config
      const DocumentClass = await getDocumentClass(docName);

      for (const p of plan.create) {
        const doc = new DocumentClass(p.data);
        await pack.importDocument(doc);
        totals.created++;
      }
      const byId = new Map(existing.map((d) => [d.id, d]));
      for (const u of plan.update) {
        const doc = byId.get(u._id);
        if (doc) {
          await doc.update(stripId(u.data));
          totals.updated++;
        } else {
          const fresh = new DocumentClass(u.data);
          await pack.importDocument(fresh);
          totals.created++;
        }
      }
      totals.skipped += plan.skip.length;

      // verify against the live pack contents (authoritative, PoC scale)
      const after = await pack.getDocuments();
      const owned = after.filter(
        (d) => d.flags?.[FLAG_KEY]?.bundleId === bundle.bundleId,
      ).length;
      const expected =
        countUnchanged(existingView, bundle) +
        plan.create.length +
        plan.update.length;
      if (owned !== expected) {
        notify(
          `TomeShare: verification mismatch in ${collection} (${owned}/${expected})`,
          "warn",
        );
      } else {
        notify(
          `TomeShare: ${collection} → created ${totals.created}, updated ${totals.updated}, skipped ${totals.skipped} (verified ${owned})`,
          "info",
        );
      }
    }
  } catch (e) {
    console.error("TomeShare import failed", e);
    notify(`TomeShare import failed: ${e.message}`, "error");
  }
}

function countUnchanged(existing, bundle) {
  return existing.filter(
    (d) =>
      d.flags?.[FLAG_KEY]?.entryId &&
      d.flags[FLAG_KEY].bundleId === bundle.bundleId,
  ).length;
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
  const title = `TomeShare (${slug}, "error")`;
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
