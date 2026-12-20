import { prepareGrants } from "./advancement-links.js";
/**
 * TomeShare Import — minimal Phase 0 module UI.
 * Sidebar button → form dialog (bundle file picker + pack id) → duplicate-safe
 * import into a world compendium → verified summary notification.
 *
 * All mapping/planning logic is bundled from @tomeshare/foundry-adapter
 * (build.mjs); this file only wires Foundry UI + document calls.
 */
import { bindChildren, digest, snapshot, stamp } from "./revisions.js";
import { validateBundle, validateManifest } from "@tomeshare/schema";
import {
  escapeHtml,
  FLAG_KEY,
  mapEntries,
  planImport,
} from "@tomeshare/foundry-adapter";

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
  mountImporter(ui.settings?.element ?? document.querySelector("#settings"));
});

Hooks.on("renderSettings", (_app, element) => mountImporter(element));

function mountImporter(root) {
  if (!game.user?.isGM) return;
  const mount = root?.querySelector("section.settings");
  if (!mount || mount.querySelector(".tomeshare-import")) return;
  const btn = document.createElement("button");
  btn.className = "tomeshare-import";
  btn.type = "button";
  btn.style.margin = "0.5em 0 0 0";
  btn.innerHTML = '<i class="fas fa-file-import"></i> TomeShare Import';
  btn.addEventListener("click", openDialog);
  mount.appendChild(btn);
}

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

export function openDialog() {
  return bundleListing()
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
            <label>Content bundle or manifest</label>
            <select name="file">${options}</select>
          </div>
          <div class="form-group">
            <label>Target world compendium</label>
            <input type="text" name="pack" placeholder="derived from bundle id"/>
          </div>
        </form>`,
        buttons: {
          preview: {
            label: "Preview (dry run)",
            icon: '<i class="fas fa-eye"></i>',
            callback: async (html) => {
              const file = html.find('[name="file"]').val();
              const packId = (html.find('[name="pack"]').val() || "").trim();
              if (!file)
                return notify("TomeShare: choose a bundle file first.", "warn");
              const r = await runImport(file, packId, {
                dryRun: true,
                showError: true,
              });
              if (!r?.ok) return;
              const { create, update, unchanged } = r.actions;
              new Dialog({
                title: "TomeShare — Dry run",
                content: `<p><strong>No changes made.</strong> ${r.entries} entries checked.</p>
                <p>Create: ${create} · Update: ${update}<br>Unchanged: ${unchanged} · Protected: ${r.actions.protected}</p>
                <h3>Content</h3><ul>${Object.entries(r.byKind)
                  .map(([kind, n]) => `<li>${escapeHtml(kind)}: ${n}</li>`)
                  .join("")}</ul>
                <h3>Target compendiums</h3><ul>${r.targets.map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ul>`,
                buttons: { close: { label: "Close" } },
                default: "close",
              }).render(true);
            },
          },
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
        default: "preview",
      }).render(true);
    })
    .catch((e) => {
      console.error("TomeShare bundle listing failed", e);
      notify(`TomeShare: could not list bundles (${e.message})`, "error");
    });
}

let importing = false;

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(buf)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Resolve a bundle file OR a transport manifest (P10). For manifests every
 * chunk is fetched, digest-checked, size-checked and schema-validated HERE —
 * a bad final chunk therefore aborts before a single document is written.
 */
async function resolveInput(file) {
  // no-store: bundles/manifests are regenerated on disk between imports
  const raw = await fetch(`/${file}`, { cache: "no-store" }).then((r) =>
    r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`)),
  );
  const doc = JSON.parse(raw);
  if (doc?.manifestVersion === 1) {
    const mv = validateManifest(doc);
    if (!mv.ok) throw new Error(`invalid manifest at ${mv.errors[0]?.path}`);
    const m = mv.data;
    const dir = file.replace(/[^/]*$/, "");
    const seen = new Set();
    const entries = [];
    for (const c of m.chunks) {
      const path = `${dir}chunks/chunk-${c.chunkId}.json`;
      const text = await fetch(`/${path}`, { cache: "no-store" }).then((r) =>
        r.ok ? r.text() : Promise.reject(new Error(`chunk missing: ${path}`)),
      );
      if (new TextEncoder().encode(text).length !== c.bytes)
        throw new Error(`chunk ${c.chunkId}: size mismatch`);
      if ((await sha256Hex(text)) !== c.digest)
        throw new Error(`chunk ${c.chunkId}: digest mismatch`);
      const bv = validateBundle(JSON.parse(text));
      if (!bv.ok)
        throw new Error(`chunk ${c.chunkId} invalid at ${bv.errors[0]?.path}`);
      if (
        ["fingerprint", "title", "edition"].some(
          (key) => bv.data.book[key] !== m.book[key],
        )
      )
        throw new Error(`chunk ${c.chunkId}: book mismatch`);
      if (bv.data.bundleId !== c.chunkId)
        throw new Error(`chunk ${c.chunkId}: internal bundleId differs`);
      const ids = bv.data.entries.map((e) => e.id);
      if (
        ids.length !== c.entries.length ||
        !c.entries.every((id) => ids.includes(id))
      )
        throw new Error(`chunk ${c.chunkId}: contents differ from manifest`);
      for (const id of ids) {
        if (seen.has(id)) throw new Error(`entry ${id} in more than one chunk`);
        seen.add(id);
      }
      entries.push(...bv.data.entries);
    }
    if (seen.size !== m.counts.entries)
      throw new Error("chunk entry totals differ from manifest counts");
    return {
      kind: "manifest",
      chunks: m.chunks.length,
      bundle: {
        schemaVersion: 1,
        bundleId: m.libraryKey,
        generatedAt: m.generatedAt,
        book: m.book,
        entries,
      },
    };
  }
  const result = validateBundle(doc);
  if (!result.ok) throw new Error(`invalid bundle at ${result.errors[0].path}`);
  return { kind: "bundle", chunks: 1, bundle: result.data };
}

async function runImport(file, packId, opts = {}) {
  const dryRun = Boolean(opts.dryRun);
  if (importing) return notify("TomeShare: import already running", "warn");
  importing = true;
  const t0 = performance.now();
  try {
    const input = await resolveInput(file);
    const bundle = input.bundle;
    const slug = packId || `tomeshare-${bundle.bundleId.slice(0, 8)}`;
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(slug))
      throw new Error(
        "use a lowercase pack id with letters, numbers, hyphens or underscores",
      );
    const totals = { create: 0, update: 0, unchanged: 0, protected: 0 };
    const groups = new Map();
    const ids = new Set();
    for (const entry of bundle.entries) {
      if (ids.has(entry.id)) throw new Error("duplicate entry id");
      ids.add(entry.id);
      const types = [
        ...new Set(mapEntries(entry, "").map((p) => p.documentType)),
      ];
      if (!types.length) throw new Error("unsupported entry kind");
      for (const type of types) {
        if (!groups.has(type)) groups.set(type, []);
        groups.get(type).push(entry);
      }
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
        await Promise.all(
          entries.map(async (e) => [
            e.id,
            await digest(
              e.kind === "equipment" && type === "Item"
                ? { equipmentMapping: 2, entry: e }
                : e,
            ),
          ]),
        ),
      );
      const prior = await Promise.all(
        existing
          .filter((d) =>
            hashes.has((d.flags?.[FLAG_KEY]?.entryId ?? "").split(":")[0]),
          )
          .map(async (d) => ({
            _id: d.id,
            flags: d.flags,
            liveHash: await snapshot(d),
          })),
      );
      const plan = planImport(
        { bundleId: bundle.bundleId, entries, hashes },
        prior,
        { documentType: type },
      );
      const DocumentClass = await getDocumentClass(type);
      const grants = prepareGrants(plan, existing, collection);
      jobs.push({
        grants,
        DocumentClass,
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
    if (dryRun) {
      const byKind = {};
      let create = 0;
      let update = 0;
      let unchanged = 0;
      for (const job of jobs) {
        create += job.plan.create.length;
        update += job.plan.update.filter((p) =>
          bindChildren(job.byId.get(p._id), p.data),
        ).length;
        unchanged += job.plan.skip.filter(
          (s) => s.reason === "unchanged",
        ).length;
      }
      for (const entry of bundle.entries)
        byKind[entry.kind] = (byKind[entry.kind] ?? 0) + 1;
      return {
        ok: true,
        dryRun: true,
        source: input.kind,
        chunks: input.chunks,
        libraryKey: bundle.bundleId,
        entries: bundle.entries.length,
        byKind,
        targets: jobs.map((j) => j.collection),
        actions: {
          create,
          update,
          unchanged,
          protected:
            jobs.reduce(
              (n, j) =>
                n +
                j.plan.create.length +
                j.plan.update.length +
                j.plan.skip.length,
              0,
            ) -
            create -
            update -
            unchanged,
        },
        elapsedMs: Math.round(performance.now() - t0),
      };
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
      for (const [index, preview] of create.entries()) {
        const payload = plan.create[index].data;
        job.grants.bind(payload);
        const doc = payload.system?.advancement
          ? new job.DocumentClass(payload)
          : preview;
        const saved = await pack.importDocument(doc);
        if (saved?.flags?.[FLAG_KEY]?.entryId !== doc.flags[FLAG_KEY].entryId) {
          notify(`TomeShare: verification mismatch in ${collection}`, "warn");
          return;
        }
        await stamp(saved, doc.flags[FLAG_KEY]);
        job.grants.remember(saved);
      }
      totals.create += create.length;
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
        job.grants.bind(update.data);
        const saved = await doc.update(stripId(update.data));
        await stamp(saved, expected);
        updated++;
      }
      totals.update += updated;
      totals.protected += protectedIds.size;
      totals.unchanged += plan.skip.filter(
        (s) => s.reason === "unchanged",
      ).length;
      const after = await pack.getDocuments();
      const verified = new Set();
      let mismatch = false;
      for (const doc of after) {
        const f = doc.flags?.[FLAG_KEY];
        const base = (f?.entryId ?? "").split(":")[0];
        if (!f || protectedIds.has(f.entryId) || !hashes.has(base)) continue;
        if (
          verified.has(f.entryId) ||
          f.contentHash !== hashes.get(base) ||
          f.baselineHash !== (await snapshot(doc))
        )
          mismatch = true;
        else verified.add(f.entryId);
      }
      if (mismatch || verified.size + protectedIds.size !== hashes.size) {
        notify(`TomeShare: verification mismatch in ${collection}`, "warn");
        return;
      }
      notify(
        `TomeShare: ${collection} → created ${create.length}, updated ${updated}, skipped ${hashes.size - create.length - updated} (verified ${verified.size}, protected ${protectedIds.size})`,
        "info",
      );
    }
    return {
      ok: true,
      source: input.kind,
      chunks: input.chunks,
      libraryKey: bundle.bundleId,
      entries: bundle.entries.length,
      actions: totals,
      elapsedMs: Math.round(performance.now() - t0),
    };
  } catch (e) {
    console.error("TomeShare import failed", e);
    if (dryRun && opts.showError)
      new Dialog({
        title: "TomeShare — Preview failed",
        content: `<p>No changes made.</p><p>${escapeHtml(String(e.message))}</p>`,
        buttons: { close: { label: "Close" } },
        default: "close",
      }).render(true);
    else notify(`TomeShare import failed: ${escapeHtml(e.message)}`, "error");
  } finally {
    importing = false;
  }
}

function stripId(data) {
  const { _id, ...rest } = data;
  void _id;
  return rest;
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

// Test-visible surface: used by in-client verification probes; no runtime effect.
export { runImport, mapEntries };
