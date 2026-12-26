import { BOOKS, SERIES } from "./books.js";
import { membership as membershipApi } from "./membership.js";
import { showMembership } from "./membership-ui.js";
import { privateOwnership } from "./references.js";
import { streamImport } from "./stream.js";
import { localInput, openInput } from "./input.js";
import { withWriter } from "./checkpoint.js";
import { escapeHtml, mapEntries } from "@tomeshare/foundry-adapter";
const BUNDLE_DIR = "modules/tomeshare-import/bundles";

const notify = (message, type = "info") => {
  if (ui.notifications?.[type]) return ui.notifications[type](message);
  if (typeof Notifications === "function" && Notifications[type])
    return Notifications[type](message);
  console[type === "warn" ? "warn" : "error"](message);
};

import { readLibrary } from "./library.js";
import { MAPPER_VERSION } from "@tomeshare/foundry-adapter";
function bookOptions() {
  const selected = game.settings?.get?.("tomeshare-import", "defaultBook");
  return BOOKS.map(
    ({ id, label, title }) =>
      `<option value="${escapeHtml(id)}"${id === selected ? " selected" : ""}>${escapeHtml(label ?? title)}</option>`,
  ).join("");
}
async function readLibrarySafe() {
  return readLibrary(
    Array.from(game.packs.values()),
    game.settings.get("tomeshare-import", "bundles") ?? {},
    MAPPER_VERSION,
  );
}
function libraryPanel({ books, failed }) {
  const warning = failed.length
    ? `<p role="alert">Partial results. Could not read: ${escapeHtml(failed.join(", "))}</p>`
    : "";
  const list = books
    .map(
      (book) => `<h3>${escapeHtml(book.title)} · ${book.count} documents</h3>
 <p>Source ID: ${escapeHtml(book.key)}</p>
 <table><thead><tr><th>Pack</th><th>Entries</th><th>Visibility</th><th>Mapper status</th></tr></thead><tbody>${book.packs.map((pack) => `<tr><td style="overflow-wrap:anywhere;width:42%">${escapeHtml(pack.id)}</td><td>${pack.count}</td><td>${escapeHtml(pack.access)}</td><td>${pack.stale ? `${pack.stale} outdated or unknown` : "Current"}</td></tr>`).join("")}</tbody></table>
 ${book.stale ? "<p>Preview a reimport with the original PDF and destination. Review changes before applying.</p>" : ""}`,
    )
    .join("");
  return `<section class="ts-library" style="max-height:56vh;overflow:auto"><p>Local world · Mapper ${escapeHtml(String(MAPPER_VERSION))}. Status compares imported records, not PDF editions.</p>${warning}${books.length || failed.length ? list : "<p>No imported books found. Choose Import, select the matching book and browse for your PDF.</p>"}</section>`;
}
import { registerStyles, stylesStep } from "./creator-styles.js";
registerStyles();
Hooks.on("updateActor", (actor) => stylesStep(actor));
// Native level changes may update embedded items only, with no sheet open.
Hooks.on("dnd5e.advancementManagerComplete", ({ actor }) => {
  if (actor?.items?.some((i) => i.type === "class" && i.system.levels > 1))
    void stylesStep(actor, true);
});
Hooks.on("renderCharacterActorSheet", (sheet) => stylesStep(sheet.actor));
Hooks.on("renderActorSheetV2", (sheet) => stylesStep(sheet.actor));
// v14 manifests reject a "settings" key; registration is runtime-only.
function ensureSettings() {
  const s = globalThis.game?.settings;
  if (!s) return;
  if (!s.settings?.has("tomeshare-import.defaultBook"))
    s.register("tomeshare-import", "defaultBook", {
      scope: "WORLD",
      type: String,
      config: true,
      name: "Default book for PDF imports",
      hint: "Initial selection only. This does not change existing packs or permissions.",
      choices: Object.fromEntries(BOOKS.map((b) => [b.id, b.label ?? b.title])),
      default: BOOKS[0].id,
    });
  for (const key of ["lastBundle", "lastDestination"]) {
    if (s.settings?.has(`tomeshare-import.${key}`)) continue;
    s.register("tomeshare-import", key, {
      scope: "WORLD",
      config: false,
      type: String,
      default: "",
    });
  }
  if (!s.settings?.has("tomeshare-import.bundles")) {
    s.register("tomeshare-import", "bundles", {
      scope: "WORLD",
      config: false,
      type: Object,
      default: {},
    });
  }
}
// bundleId -> human book title, for source labels in the Creator. Imports
// record it here; a title that was never recorded renders as nothing.
export async function recordBundleTitle(result) {
  const s = globalThis.game?.settings;
  if (!s || !result?.libraryKey || !result.title) return;
  const id = String(result.libraryKey);
  const title = String(result.title);
  if (title === id) return; // a title that fell back to the id proves nothing
  try {
    const map = { ...(s.get("tomeshare-import", "bundles") || {}) };
    if (map[result.libraryKey] === result.title) return;
    map[result.libraryKey] = String(result.title);
    await s.set("tomeshare-import", "bundles", map);
  } catch {
    /* a failed title note must never fail an import */
  }
}
if (typeof globalThis.Hooks?.once === "function")
  globalThis.Hooks.once("init", ensureSettings);
if (globalThis.game?.settings) ensureSettings();

globalThis.TomeShare = {
  ...(globalThis.TomeShare ?? {}),
  membership: membershipApi,
  membershipMessage: () => membershipApi.message(),
};
Hooks.on("ready", () => {
  if (!game.user.isGM) return;
  membershipApi.initialize();
  globalThis.__tomeshareImport = runImport; // debug/test entry point
  globalThis.__tomeshareProgress = importWithProgress;
  globalThis.__tomeshareLibrary = readLibrarySafe;
  globalThis.__tomeshareHelp = openHelp;
  mountImporter(ui.settings?.element ?? document.querySelector("#settings"));
});

Hooks.on("renderSettings", (_app, element) => mountImporter(element));

function info(title, content) {
  new Dialog({
    title: `TomeShare — ${title}`,
    content,
    buttons: { close: { label: "Close" } },
  }).render(true);
}
function openHelp() {
  info(
    "Help",
    `<section class="ts-help"><h3>Import a book</h3><p>Choose the profile matching your PDF. Extraction runs locally. Check the preview before writing records to this world.</p><h3>Share with players</h3><p>Check each pack in Compendium Packs → Configure Ownership. The Library shows the Player role, not individual overrides. Keep GM material private.</p><h3>Update a book</h3><p>Use the same PDF and destination ID. Review the proposed updates before applying them. A new destination can create duplicate records.</p></section>`,
  );
}
function membership() {
  showMembership(membershipApi);
}
function settingsPanel() {
  return {
    title: "TomeShare — World settings",
    content: `<label>Default book for PDF imports<select name="defaultBook">${bookOptions()}</select></label><p>Sets the initial selection for all GMs in this world. Existing records and visibility are unchanged.</p>`,
    buttons: {
      save: {
        label: "Save",
        callback: async (html) => {
          const id = html.find("[name=defaultBook]").val();
          if (game.user.isGM && BOOKS.some((b) => b.id === id))
            try {
              await game.settings.set("tomeshare-import", "defaultBook", id);
              notify("Default book saved for future imports.", "info");
            } catch {
              notify("Could not save the default book.", "error");
            }
        },
      },
      help: { label: "Help", callback: openHelp },
      membership: { label: "Membership", callback: membership },
    },
  };
}

async function libraryView() {
  return { content: libraryPanel(await readLibrarySafe()), buttons: {} };
}
function mountImporter(root) {
  if (!game.user?.isGM) return;
  const mount = root?.querySelector("section.settings");
  if (!mount || mount.querySelector(".tomeshare")) return;
  const btn = document.createElement("button");
  btn.className = "tomeshare";
  btn.type = "button";
  btn.style.margin = "0.5em 0 0 0";
  btn.innerHTML = '<i class="fas fa-book"></i> TomeShare';
  btn.addEventListener("click", openWorkspace);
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
    if (file) await game.settings.set("tomeshare-import", "lastBundle", file);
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

function pdfPanel() {
  return {
    title: "TomeShare — Import a book",
    content: `<form>
  <label><strong>1 · Choose a supported book</strong>
  <select name="book" style="width:100%;margin:6px 0 14px">${bookOptions()}</select></label>
  <label><strong>2 · Browse this computer</strong>
  <input type="file" name="pdf" accept=".pdf,application/pdf" style="display:block;width:100%;margin:8px 0"></label>
  <p>The PDF stays on this computer. Review the results before sending any extracted records to your world.</p>
  <details><summary>Destination (optional)</summary><input type="text" name="pack" placeholder="Automatic by book · use the same ID for upgrades"></details></form>`,
    buttons: {
      preview: {
        label: "Import PDF",
        icon: '<i class="fas fa-file-import"></i>',
        callback: previewPdf,
      },
      close: { label: "Cancel" },
    },
    default: "preview",
  };
}
export function openDialog() {
  if (game.user?.isGM) new Dialog(pdfPanel(), { width: 480 }).render(true);
}

let reading = false;
async function previewPdf(html) {
  if (!game.user?.isGM || reading) return;
  const pdf = html.find('[name="pdf"]')[0]?.files?.[0];
  if (!pdf) {
    notify("Choose a local PDF first.", "warn");
    if (!html[0]?.dataset?.tsPanel) return openDialog();
    return;
  }
  const book = html.find('[name="book"]').val();
  const packId = html.find('[name="pack"]').val().trim();
  const status = document.createElement("aside");
  status.setAttribute("role", "status");
  status.style.cssText =
    "position:fixed;bottom:4rem;left:50%;transform:translateX(-50%);padding:1rem;background:#181c26;color:white;border:1px solid #ad935d;border-radius:8px;z-index:100000";
  const progress = (message) => {
    status.textContent = `TomeShare · ${message}`;
  };
  progress("Opening PDF…");
  document.body.append(status);
  reading = true;
  try {
    const { extractPdf } = await import("./pdf.js");
    const input = await localInput(await extractPdf(pdf, progress, book));
    progress("Checking destinations…");
    const result = await runImport(input, packId, {
      dryRun: true,
      showError: true,
    });
    if (result?.ok)
      showPreview(result, () => importWithProgress(input, packId));
  } catch (error) {
    new Dialog({
      title: "TomeShare — Cannot read PDF",
      content: `<p>No changes made. Choose an unlocked PDF matching the selected book.</p><p>${escapeHtml(String(error.message))}</p>`,
      buttons: {
        retry: { label: "Choose again", callback: () => openDialog() },
        close: { label: "Close" },
      },
    }).render(true);
  } finally {
    reading = false;
    status.remove();
  }
}
function showPreview(r, confirm) {
  const { create, update, unchanged } = r.actions;
  new Dialog({
    title: "TomeShare — Dry run",
    content: `<p><strong>${escapeHtml(r.title || r.libraryKey)}</strong></p><p>No changes made. ${r.entries} entries checked.</p>
                <p>Create: ${create} · Update: ${update}<br>Unchanged: ${unchanged} · Protected: ${r.actions.protected}<br>Remove: ${r.actions.removed ?? 0}</p>
                ${r.actions.stale ? `<p><strong>${r.actions.stale}</strong> protected document(s) are on an older mapper version and will not be refreshed by this import.</p>` : ""}
                <h3>Content</h3><ul>${Object.entries(r.byKind)
                  .map(([kind, n]) => `<li>${escapeHtml(kind)}: ${n}</li>`)
                  .join("")}</ul>
                <h3>Target compendiums</h3><ul>${r.targets.map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ul>`,
    buttons: {
      ...(confirm
        ? { import: { label: "Import into world", callback: confirm } }
        : {}),
      close: { label: "Close" },
    },
    default: "close",
  }).render(true);
}
function bundlePanel() {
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
        : `<option value="">(no bundles found in ${escapeHtml(BUNDLE_DIR)})</option>`;
      return {
        title: "TomeShare Import",
        content: `
        <form>
          <div class="form-group">
            <label>Content bundle or manifest</label>
            <select name="file">${options}</select>
          </div>
          <div class="form-group">
            <label>Target world compendium</label>
            <input type="text" name="pack" placeholder="derived from bundle id" value="${escapeHtml(last.destination).replaceAll('"', "&quot;")}"/>
          </div>
        </form>`,
        buttons: {
          preview: {
            label: "Preview (dry run)",
            icon: '<i class="fas fa-eye"></i>',
            callback: async (html) => {
              const file = html.find('[name="file"]').val();
              const packId = (html.find('[name="pack"]').val() || "").trim();
              if (!file) {
                // An empty bundle list means the legacy path is dead here.
                try {
                  await game.settings.set("tomeshare-import", "lastBundle", "");
                } catch {
                  /* best effort */
                }
                return notify(
                  "TomeShare: no server bundle available. Use Import PDF instead.",
                  "warn",
                );
              }
              const r = await runImport(file, packId, {
                dryRun: true,
                showError: true,
              });
              if (!r?.ok) return;
              showPreview(r);
            },
          },
          import: {
            label: "Import",
            icon: '<i class="fas fa-file-import"></i>',
            callback: async (html) => {
              const file = html.find('[name="file"]').val();
              const packId = (html.find('[name="pack"]').val() || "").trim();
              if (!file) {
                // An empty bundle list means the legacy path is dead here.
                try {
                  await game.settings.set("tomeshare-import", "lastBundle", "");
                } catch {
                  /* best effort */
                }
                return notify(
                  "TomeShare: no server bundle available. Use Import PDF instead.",
                  "warn",
                );
              }
              await importWithProgress(file, packId);
            },
          },
        },
        default: "preview",
      };
    })
    .catch(async (e) => {
      console.error("TomeShare bundle listing failed", e);
      if (/does not exist/i.test(String(e?.message ?? ""))) {
        // The legacy bundles directory is gone: retire the menu entry.
        try {
          await game.settings.set("tomeshare-import", "lastBundle", "");
        } catch {
          /* best effort */
        }
        notify(
          "TomeShare: no server bundles available. Use Import PDF instead.",
          "warn",
        );
      } else
        notify(`TomeShare: could not list bundles (${e.message})`, "error");
      return null;
    });
}

export async function openBundles() {
  const data = await bundlePanel();
  if (data) new Dialog(data).render(true);
}

export const workspacePanels = {
  import: pdfPanel,
  bundles: bundlePanel,
  library: libraryView,
  settings: settingsPanel,
};
function openWorkspace() {
  if (!game.user?.isGM) return;
  const names = {
    import: "Import",
    bundles: "Bundles",
    library: "Library",
    settings: "Settings",
  };
  const keys = Object.keys(names);
  const content = `<nav aria-label="TomeShare" style="display:flex;gap:6px;margin-bottom:1em">${keys.map((key) => `<button type="button" data-ts-tab="${key}">${names[key]}</button>`).join("")}</nav>
 ${keys.map((key) => `<section data-ts-panel="${key}" hidden></section>`).join("")}`;
  const dialog = new Dialog(
    {
      title: "TomeShare",
      content,
      buttons: { close: { label: "Close" } },
      render(html) {
        const root = html[0];
        const tabs = root.querySelectorAll("[data-ts-tab]");
        function resize() {
          dialog.setPosition({ height: "auto" });
        }
        async function activate(key) {
          for (const tab of tabs) {
            const selected = tab.dataset.tsTab === key;
            tab.setAttribute("aria-pressed", String(selected));
            tab.style.borderBottom = selected
              ? "3px solid var(--color-border-highlight, #ad935d)"
              : "";
          }
          for (const node of root.querySelectorAll("[data-ts-panel]"))
            node.hidden = node.dataset.tsPanel !== key;
          // Keep each form mounted so switching tabs preserves the local file and destinations.
          const panel = html.find(`[data-ts-panel="${key}"]`);
          const node = panel[0];
          resize();
          if (
            node.dataset.loading ||
            (node.childElementCount && key !== "library")
          )
            return;
          node.dataset.loading = "true";
          node.textContent = "Loading…";
          try {
            const data = await workspacePanels[key]();
            if (!data) {
              node.textContent =
                "Bundles unavailable. Reopen this tab to retry, or use Import for a local PDF.";
              return;
            }
            node.innerHTML = data.content;
            const actions = document.createElement("div");
            actions.style.cssText = "display:flex;gap:6px;margin:12px 0";
            for (const [id, action] of Object.entries(data.buttons)) {
              if (id === "close") continue;
              const button = document.createElement("button");
              button.type = "button";
              button.textContent = action.label;
              button.addEventListener("click", async () => {
                if (!game.user?.isGM || button.disabled) return;
                button.disabled = true;
                try {
                  await action.callback(panel);
                } catch {
                  notify("TomeShare action failed.", "error");
                } finally {
                  button.disabled = false;
                }
              });
              actions.append(button);
            }
            node.append(actions);
            node
              .querySelector("form")
              ?.addEventListener("submit", (e) => e.preventDefault());
            node.querySelector("details")?.addEventListener("toggle", resize);
          } catch {
            node.textContent = `Could not load ${names[key]}. Select the tab to retry.`;
          } finally {
            delete node.dataset.loading;
            if (node.isConnected && !node.hidden) resize();
          }
        }
        // Re-rendering regenerates the dialog content HTML, so old tab listeners are
        // discarded with the old nodes; re-registering here is correct, not a leak.
        for (const tab of tabs)
          tab.addEventListener("click", () => activate(tab.dataset.tsTab));
        void activate("import");
      },
    },
    { width: 760 },
  );
  dialog.render(true);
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
      if (!result.dryRun && typeof file === "string")
        await remember(file, packId);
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
  recordBundleTitle(result);
  new Dialog({
    title: "TomeShare — Import complete",
    content: `<p><strong>${escapeHtml(result.title || result.libraryKey || "")}</strong> imported.</p>
      <p>The ${escapeHtml(result.title || result.libraryKey || "imported")} items are available in the Compendium sidebar${packs.length ? ` — <strong>${packs.map(escapeHtml).join(", ")}</strong>` : ""}.</p>
      <p>Created ${result.actions?.create ?? 0} · Updated ${result.actions?.update ?? 0} · Skipped ${result.actions?.unchanged ?? 0} (protected ${result.actions?.protected ?? 0})${result.actions?.removed ? ` · Removed ${result.actions.removed} stale` : ""}${result.actions?.stale ? ` · <strong>${result.actions.stale}</strong> protected on an older mapper version` : ""}</p>`,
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

import { collectSkillKeys } from "./creator-skills.js";

/** Book-derived pack id: lowercase, word-safe, length-capped. */
export function bookSlug(input) {
  const registered = BOOKS.find((b) => b.title === input.title);
  if (registered && registered.id !== "core")
    return `tomeshare-${registered.id}`;
  const words = String(input.title || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  while (words[0] === "the") words.shift();
  let kept = words;
  while (kept.length && kept.join("-").length > 48) kept.pop();
  const base = kept.join("-") || String(input.libraryKey).slice(0, 12);
  return `tomeshare-${base}`;
}

function worldPacks() {
  return [...(globalThis.game?.packs ?? [])].filter(
    (p) => p.metadata?.packageType === "world",
  );
}
function findWorldPack(name) {
  return worldPacks().find((p) => p.collection === `world.${name}`);
}

async function resolveSlug(input) {
  const slug = bookSlug(input);
  const pack = findWorldPack(slug);
  if (!pack) return slug;
  try {
    const index = await pack.getIndex({ fields: ["flags"] });
    const foreign = [...index.values()].some(
      (m) =>
        m.flags?.tomeshare?.bundleId &&
        m.flags.tomeshare.bundleId !== input.libraryKey,
    );
    if (!foreign) return slug;
  } catch {
    /* unreadable index: treat as occupied */
  }
  return `${slug}-${String(input.libraryKey).slice(0, 4)}`;
}

/** Delete hash-named packs from earlier builds once the book pack exists. */
/** Put this run's packs into a per-book sidebar folder, unless the GM
 * already organized a pack by hand (Foundry convention: defaults apply only
 * to unfiled packs). */
const BOOK_FOLDER_COLOR = "#1b5e20"; // deep green, per Spenser

async function organizePacks(collections, bookTitle, slug) {
  const folderName =
    BOOKS.find((b) => b.title === bookTitle)?.folderName ||
    BOOKS.find((b) => b.title === bookTitle)?.series ||
    String(bookTitle || "").trim() ||
    slug;
  if (typeof globalThis.Folder?.create !== "function") return [];
  let folder =
    globalThis.game?.folders?.find?.(
      (f) => f.name === folderName && f.type === "Compendium",
    ) ?? null;
  if (!folder) {
    try {
      // v14 sidebar folders are typed by document name; the compendium
      // directory's own "create folder" button uses exactly this.
      folder = await globalThis.Folder.create({
        name: folderName,
        type: "Compendium",
        folder: null,
        color: BOOK_FOLDER_COLOR,
      });
    } catch {
      return [];
    }
  } else if (folder && !folder.color && typeof folder.update === "function") {
    try {
      await folder.update({ color: BOOK_FOLDER_COLOR });
    } catch {
      /* coloring is cosmetic */
    }
  }
  const filed = [];
  for (const collection of new Set(collections)) {
    const pack =
      globalThis.game?.packs?.get?.(collection) ??
      findWorldPack(String(collection).replace(/^world\./, ""));
    if (!pack || pack.folder) continue;
    const fileInto =
      typeof pack.update === "function"
        ? pack.update
        : typeof pack.configure === "function"
          ? pack.configure
          : null;
    if (!fileInto) continue;
    try {
      // update() persists the folder field; configure() only mutates metadata.
      await fileInto.call(pack, { folder: folder.id ?? folder });
      filed.push(collection);
    } catch {
      /* organization is cosmetic; never fail an import over it */
    }
  }
  return filed;
}

async function retireLegacyPacks(libraryKey, slug) {
  const retired = [];
  for (const pack of worldPacks()) {
    const name = String(pack.collection).replace(/^world\./, "");
    if (
      !name.startsWith("tomeshare-") ||
      name === slug ||
      name.startsWith(`${slug}-`)
    )
      continue;
    // CompendiumCollection owns deleteCompendium(); the inherited
    // DirectoryCollection#delete(id) is a keyed no-op without an id.
    if (typeof pack.deleteCompendium !== "function") continue;
    try {
      const index = await pack.getIndex({ fields: ["flags"] });
      const foreign = [...index.values()].some(
        (m) => m.flags?.tomeshare?.bundleId !== libraryKey,
      );
      if (foreign) continue;
      await pack.deleteCompendium();
      retired.push(pack.collection);
    } catch {
      /* leave an unreadable pack untouched */
    }
  }
  return retired;
}

async function runImport(file, packId, opts = {}) {
  const dryRun = Boolean(opts.dryRun);
  if (importing) return notify("TomeShare: import already running", "warn");
  importing = true;
  const t0 = performance.now();
  try {
    if (!game.user?.isGM) throw new Error("GM only");
    const input =
      typeof file === "string" ? await openInput(file, opts.signal) : file;

    const slug = packId || (await resolveSlug(input));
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
    // Source labels come from the import itself, not the completion dialog:
    // programmatic imports (tests, scripts) must record the title too.
    if (!dryRun && result?.ok) await recordBundleTitle(result);
    if (!dryRun && result?.ok) {
      result.filedPacks = await organizePacks(
        result.targets ?? [],
        input.title,
        slug,
      );
      result.retiredPacks = await retireLegacyPacks(input.libraryKey, slug);
      if (result.retiredPacks.length) await remember(undefined, slug);
    }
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

const PACK_KIND_LABEL = {
  Item: "Items",
  Actor: "Adversaries",
  JournalEntry: "Journals",
  RollTable: "Roll Tables",
};
// Compendium pack labels are book-short-name + " - " + content kind
// (GM request 2026-12-26): "Core - Journals", never "TomeShare — …".
// Registered books declare packName in books.js; anything else keeps its
// own title minus a leading series name.
export function packLabelFor(bookTitle, documentName) {
  const book = BOOKS.find((b) => b.title === bookTitle);
  const base =
    book?.packName ||
    String(bookTitle || "")
      .replace(new RegExp(`^${SERIES}\\s*[-—]?\\s*`), "")
      .trim();
  const kind = PACK_KIND_LABEL[documentName] ?? documentName;
  return documentName === "Item" || !kind ? base : `${base} - ${kind}`;
}
async function createPack(slug, documentName, restricted, bookTitle) {
  const label = bookTitle
    ? packLabelFor(bookTitle, documentName)
    : `TomeShare (${slug})`;
  await CompendiumCollection.createCompendium({
    type: documentName,
    label,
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
