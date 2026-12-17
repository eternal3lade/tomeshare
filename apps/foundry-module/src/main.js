/**
 * TomeShare Import — minimal Phase 0 module UI.
 * Sidebar button → form dialog (bundle file picker + pack id) → duplicate-safe
 * import into a world compendium → verified summary notification.
 *
 * All mapping/planning logic is bundled from @tomeshare/foundry-adapter
 * (build.mjs); this file only wires Foundry UI + document calls.
 */
import { bindChildren, digest, snapshot, stamp } from "./revisions.js";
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

let importing = false;
async function runImport(file, packId) {
  if (importing) return notify("TomeShare: import already running", "warn");
  importing = true;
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
      const hashes = new Map(
        await Promise.all(entries.map(async (e) => [e.id, await digest(e)])),
      );
      const prior = await Promise.all(
        existing
          .filter((d) => hashes.has(d.flags?.[FLAG_KEY]?.entryId))
          .map(async (d) => ({
            _id: d.id,
            flags: d.flags,
            liveHash: await snapshot(d),
          })),
      );
      const plan = planImport(
        { bundleId: bundle.bundleId, entries, hashes },
        prior,
      );
      const DocumentClass = await getDocumentClass(type);
      jobs.push({
        name,
        type,
        collection,
        pack,
        hashes,
        plan,
        byId: new Map(existing.map((d) => [d.id, d])),
        create: plan.create.map((p) => new DocumentClass(p.data)),
      });
    }
    for (const job of jobs) {
      const { name, type, collection, hashes, plan, byId, create } = job;
      const pack = job.pack ?? (await createPack(name, type));
      const protectedIds = new Set();
      function protect(entryId, reason) {
        protectedIds.add(entryId);
        notify(
          `TomeShare: ${collection} preserved ${entryId} (${reason})`,
          "warn",
        );
      }
      for (const { entryId, reason } of plan.skip)
        if (reason !== "unchanged") protect(entryId, reason);
      for (const doc of create) {
        const saved = await pack.importDocument(doc);
        if (saved?.flags?.[FLAG_KEY]?.entryId !== doc.flags[FLAG_KEY].entryId) {
          notify(`TomeShare: verification mismatch in ${collection}`, "warn");
          return;
        }
        await stamp(saved, doc.flags[FLAG_KEY]);
      }
      let updated = 0;
      for (const update of plan.update) {
        const doc = byId.get(update._id);
        const expected = update.data.flags[FLAG_KEY];
        if ((await snapshot(doc)) !== doc.flags[FLAG_KEY].baselineHash) {
          protect(expected.entryId, "local_edit");
          continue;
        }
        if (!bindChildren(doc, update.data)) {
          protect(expected.entryId, "embedded_change");
          continue;
        }
        const saved = await doc.update(stripId(update.data));
        await stamp(saved, expected);
        updated++;
      }
      const after = await pack.getDocuments();
      const verified = new Set();
      let mismatch = false;
      for (const doc of after) {
        const f = doc.flags?.[FLAG_KEY];
        if (!f || protectedIds.has(f.entryId) || !hashes.has(f.entryId))
          continue;
        if (
          verified.has(f.entryId) ||
          f.contentHash !== hashes.get(f.entryId) ||
          f.baselineHash !== (await snapshot(doc))
        )
          mismatch = true;
        else verified.add(f.entryId);
      }
      if (mismatch || verified.size + protectedIds.size !== hashes.size)
        notify(`TomeShare: verification mismatch in ${collection}`, "warn");
      else
        notify(
          `TomeShare: ${collection} → created ${create.length}, updated ${updated}, skipped ${hashes.size - create.length - updated} (verified ${verified.size}, protected ${protectedIds.size})`,
          "info",
        );
    }
  } catch (e) {
    console.error("TomeShare import failed", e);
    notify(`TomeShare import failed: ${escapeHtml(e.message)}`, "error");
  } finally {
    importing = false;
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
