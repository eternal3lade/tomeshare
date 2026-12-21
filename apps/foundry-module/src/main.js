import { privateOwnership } from "./references.js";
import { streamImport } from "./stream.js";
import { openInput } from "./input.js";
import { withWriter } from "./checkpoint.js";
import { escapeHtml, mapEntries } from "@tomeshare/foundry-adapter";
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
  globalThis.__tomeshareProgress = importWithProgress;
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

import { bundleLabel, bundleListing, selectDefaultBundle } from "./bundles.js";

async function lastUsed() {
  try {
    return {
      bundle: String(
        (await game.settings.get("tomeshare-import", "lastBundle")) || "",
      ),
      destination: String(
        (await game.settings.get("tomeshare-import", "lastDestination")) || "",
      ),
    };
  } catch {
    return { bundle: "", destination: "" };
  }
}

async function remember(file, destination) {
  try {
    await game.settings.set("tomeshare-import", "lastBundle", file);
    if (destination)
      await game.settings.set(
        "tomeshare-import",
        "lastDestination",
        destination,
      );
  } catch {
    /* preference persistence is best-effort */
  }
}

export function openDialog() {
  return bundleListing()
    .then(async (bundles) => {
      const last = await lastUsed();
      const selected = selectDefaultBundle(bundles, last.bundle);
      const options = bundles.length
        ? bundles
            .map(
              (b) =>
                `<option value="${escapeHtml(b.path).replaceAll('"', "&quot;")}"${b.path === selected ? " selected" : ""}>${escapeHtml(bundleLabel(b))}</option>`,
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
            <input type="text" name="pack" placeholder="derived from bundle id" value="${escapeHtml(last.destination)}"/>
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
              await importWithProgress(file, packId);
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

// Keep the meter outside the sidebar: Foundry can redraw settings during pack creation.
export async function importWithProgress(file, packId) {
  const ctl = new AbortController();
  const panel = document.createElement("section");
  panel.className = "tomeshare-progress";
  panel.style.cssText =
    "position:fixed;bottom:4rem;left:50%;transform:translateX(-50%);width:min(26rem,90vw);z-index:100000;pointer-events:auto;padding:1rem;background:#181c26;color:#fff;border:1px solid #ad935d;border-radius:8px;box-shadow:0 6px 24px #0008";
  const status = document.createElement("strong");
  status.setAttribute("role", "status");
  status.textContent = "TomeShare · Opening file · 0%";
  const meter = document.createElement("progress");
  meter.max = 100;
  meter.value = 0;
  meter.setAttribute("aria-label", "TomeShare import progress");
  meter.style.cssText = "width:100%;accent-color:#71dab8;margin:8px 0";
  const pause = document.createElement("button");
  pause.type = "button";
  pause.textContent = "Pause import";
  pause.style.color = "white";
  pause.onclick = () => {
    pause.disabled = true;
    pause.textContent = "Pausing after current operation…";
    ctl.abort();
  };
  panel.append(status, meter, pause);
  document.body.append(panel);
  const labels = {
    validate: "Validating",
    features: "Importing features",
    write: "Writing documents",
    link: "Linking journals",
    verify: "Verifying",
    done: "Finished",
  };
  try {
    const result = await runImport(file, packId, {
      signal: ctl.signal,
      onProgress: ({ phase, percent }) => {
        meter.value = percent;
        const label = `TomeShare · ${labels[phase]} · ${percent}%`;
        if (label !== status.textContent) status.textContent = label;
        if (percent === 100) pause.disabled = true;
      },
    });
    if (result?.ok) {
      if (!result.dryRun) await remember(file, packId);
      pause.remove();
      setTimeout(() => panel.remove(), 1200);
      if (!result.dryRun) openCompletionBox(result);
    } else panel.remove();
    return result;
  } catch (error) {
    panel.remove();
    throw error;
  }
}

let importing = false;

// The success box: what the user asked for — after the import finishes, say
// plainly which compendiums now hold the book's content.
export function openCompletionBox(result) {
  const label = (packId) => {
    const tail = String(packId).replace(/^world\./, "");
    if (tail === result.slug) return "Items";
    const rest = tail.startsWith(`${result.slug}-`)
      ? tail.slice(result.slug.length + 1)
      : null;
    if (rest !== null) {
      const bare = rest
        .replace(/-?entries?$/, "")
        .replace(/^(rolltable)s$/, "$1");
      if (bare === "journal" || bare === "rolltable")
        return bare === "journal" ? "Journal" : "Roll Tables";
      if (!bare) return "Items";
      return bare.charAt(0).toUpperCase() + bare.slice(1);
    }
    return tail;
  };
  const packs = (result.targets || []).map(label);
  new Dialog({
    title: "TomeShare — Import complete",
    content: `<p><strong>${escapeHtml(result.title || result.libraryKey || "")}</strong> imported.</p>
      <p>The ${escapeHtml(result.title || result.libraryKey || "imported")} items are available in the Compendium sidebar${packs.length ? ` — <strong>${packs.map(escapeHtml).join(", ")}</strong>` : ""}.</p>
      <p>Created ${result.actions?.create ?? 0} · Updated ${result.actions?.update ?? 0} · Skipped ${result.actions?.unchanged ?? 0} (protected ${result.actions?.protected ?? 0})${result.actions?.removed ? ` · Removed ${result.actions.removed} stale` : ""}</p>`,
    buttons: {
      compendium: {
        label: "Open Compendium",
        icon: '<i class="fas fa-boxes-stacked"></i>',
        callback: () => {
          const sidebar = ui.sidebar;
          if (!sidebar) return;
          // v14: activateTab is deprecated and forwards the label straight
          // into the [data-tab] lookup ("Compendium" never matches — the
          // element id is lowercase). changeTab takes the lowercase tab id.
          if (sidebar.changeTab) sidebar.changeTab("compendium", "primary");
          else sidebar.activateTab?.("Compendium");
        },
      },
      close: { label: "Close" },
    },
    default: "compendium",
  }).render(true);
}

// Resolve printed skill names to live CONFIG.DND5E.skills keys, including the
// labels active modules register (e.g. the LOTR module's "Old Lore" → "lor").
// Keys, fullKey, abbreviation, and both raw and localized labels all resolve;
// the adapter emits a proficiency choice only when EVERY printed name resolves.
function collectSkillKeys() {
  const out = {};
  const norm = (s) =>
    String(s || "")
      .toLowerCase()
      .replace(/[.,;:]/g, "")
      .replace(/^(?:the|a|an)\s+/, "")
      .replace(/\s+/g, " ")
      .trim();
  const loc = (s) => {
    try {
      return game.i18n?.localize ? game.i18n.localize(s) : s;
    } catch {
      return s;
    }
  };
  for (const [key, skill] of Object.entries(CONFIG?.DND5E?.skills ?? {})) {
    for (const label of [
      key,
      skill?.abbreviation,
      skill?.fullKey,
      skill?.label,
      skill?.label ? loc(skill.label) : "",
    ]) {
      const n = norm(label);
      if (n) out[n] ??= key;
    }
  }
  return out;
}

async function runImport(file, packId, opts = {}) {
  const dryRun = Boolean(opts.dryRun);
  if (importing) return notify("TomeShare: import already running", "warn");
  importing = true;
  const t0 = performance.now();
  try {
    if (!game.user?.isGM) throw new Error("GM only");
    const input = await openInput(file, opts.signal);

    const slug = packId || `tomeshare-${input.libraryKey.slice(0, 8)}`;
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(slug))
      throw new Error(
        "use a lowercase pack id with letters, numbers, hyphens or underscores",
      );
    const options = { ...opts, mapOptions: { skillKeys: collectSkillKeys() } };
    const execute = () =>
      streamImport(input, slug, options, {
        notify,
        getDocumentClass,
        createPack,
      });
    const result = dryRun
      ? await execute()
      : await withWriter(game.world?.id ?? "test", execute);
    return { ...result, slug, elapsedMs: Math.round(performance.now() - t0) };
  } catch (e) {
    if (opts.signal?.aborted && e === opts.signal.reason) {
      notify(
        "TomeShare paused. Import the same file and destination to resume.",
        "warn",
      );
      return { ok: false, cancelled: true };
    }
    if (e.message?.includes("verification mismatch"))
      notify("TomeShare: verification mismatch", "warn");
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

async function createPack(slug, documentName, restricted) {
  const title = `TomeShare (${slug})`;
  await CompendiumCollection.createCompendium({
    type: documentName,
    label: title,
    name: slug,
    path: `world/${slug}`,
    ownership: restricted ? privateOwnership : { PLAYER: "OBSERVER" },
    config: { scope: "world" },
  });
  game.packs.get(`world.${slug}`)?.load?.();
  return game.packs.get(`world.${slug}`);
}

// Test-visible surface: used by in-client verification probes; no runtime effect.
export { runImport, mapEntries };
