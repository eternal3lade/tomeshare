import { BOOKS, SERIES, SYSTEMS, systemById, booksForSystem } from "./books.js";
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
// System-then-book (user request 2026-12-27): the book list is always
// scoped to the selected system; an unscoped list shows only a placeholder.
export function bookOptions(selectedTitle, systemId = "") {
  const selected = BOOKS.find((b) => b.title === selectedTitle)?.id ?? "";
  const placeholder = systemId
    ? ""
    : `<option value="">— choose a system first —</option>`;
  return (
    placeholder +
    booksForSystem(systemId)
      .map(
        ({ id, label, title }) =>
          `<option value="${escapeHtml(id)}"${id === selected ? " selected" : ""}>${escapeHtml(label ?? title)}</option>`,
      )
      .join("")
  );
}
export function systemOptions(selectedId) {
  const placeholder = `<option value=""${selectedId ? "" : " selected"}>— select a system —</option>`;
  return (
    placeholder +
    SYSTEMS.map(
      ({ id, name }) =>
        `<option value="${escapeHtml(id)}"${id === selectedId ? " selected" : ""}>${escapeHtml(name)}</option>`,
    ).join("")
  );
}
// Switching the system re-filters the book select in place. Delegated so it
// works for the workspace panel and the standalone dialog alike; exported for
// tests (operates on any element with name/value/closest — no DOM needed).
export function onSystemSelectChange(target) {
  if (!target || target.name !== "ts-system") return false;
  const form = target.closest?.("form");
  const field = form?.querySelector?.("[data-ts-book-field]");
  const bookSel = form?.querySelector?.('select[name="book"]');
  if (!bookSel) return false;
  const systemId = String(target.value || "");
  if (field) field.hidden = !systemId;
  bookSel.innerHTML = bookOptions("", systemId);
  return true;
}
if (typeof globalThis.document?.addEventListener === "function")
  globalThis.document.addEventListener("change", (event) =>
    onSystemSelectChange(event.target),
  );
async function lastBookTitle() {
  try {
    return String(
      (await globalThis.game?.settings?.get?.(
        "tomeshare-import",
        "lastBook",
      )) || "",
    );
  } catch {
    return "";
  }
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
 ${book.stale ? "<p>Import the updated PDF to preview and apply the changes.</p>" : ""}`,
    )
    .join("");
  return `<section class="ts-library"><p>Local world · Mapper ${escapeHtml(String(MAPPER_VERSION))}. Status compares imported records, not PDF editions.</p>${warning}${books.length || failed.length ? list : "<p>No imported books found. Choose Import, select the matching book and browse for your PDF.</p>"}</section>`;
}
import { registerStyles, stylesStep } from "./creator-styles.js";
registerStyles();
// v14 validates flag scopes against a backend-computed list (core, world,
// system id, active package ids). Our data has used the `tomeshare` scope
// since v12, which never matched the module id; wrap the client backend's
// scope getter once so getFlag/setFlag accept it. v14 exposes no global
// `ClientDatabase` — the class is foundry.data.ClientDatabaseBackend and the
// active backend is its instance. The scope list is cached in a private
// field after the first call, so the wrap must attach to the class that
// OWNS getFlagScopes (walk past subclasses that only inherit it). The
// wrapper appends per call, so double-registration cannot duplicate it.
import { nativeLotrActive } from "./lotr-mode.js";
import { installLotrConfig } from "./lotr-config.js";
import { registerLotrSheets } from "./lotr-sheets.js";
function registerNativeLotrSetting() {
  // Register once during init, before reading the world preference.
  if (game.settings.settings?.has("tomeshare-import.nativeLotr")) return;
  game.settings.register("tomeshare-import", "nativeLotr", {
    name: "Native LOTR5e rules",
    hint: "Use Middle-earth skills, languages and sheet controls in this world. Importing a Lord of the Rings 5e book turns these on automatically. Disable the separate lotr5e module first; it takes priority while active.",
    scope: "world",
    config: true,
    type: Boolean,
    default: false,
    requiresReload: true,
  });
}
function registerFlagScope() {
  const candidates = [
    globalThis.ClientDatabase,
    globalThis.ClientDatabaseBackend,
    globalThis.game?.data?.constructor,
    globalThis.foundry?.data?.ClientDatabaseBackend,
  ];
  let proto;
  for (const c of candidates) {
    if (typeof c !== "function") continue;
    let owner = c;
    while (owner && !owner.prototype?.hasOwnProperty?.("getFlagScopes"))
      owner = Object.getPrototypeOf(owner);
    if (owner?.prototype) {
      proto = owner.prototype;
      break;
    }
  }
  const original = proto?.getFlagScopes;
  if (typeof original !== "function") return;
  if (String(original).includes("tomeshareFlagScope")) return;
  function getFlagScopes() {
    const scopes = original.call(this); // tomeshareFlagScope
    return scopes.includes("tomeshare") ? scopes : [...scopes, "tomeshare"];
  }
  proto.getFlagScopes = getFlagScopes;
}
registerFlagScope();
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
  if (!s.settings?.has("tomeshare-import.lastBook"))
    s.register("tomeshare-import", "lastBook", {
      scope: "WORLD",
      config: false,
      type: String,
      default: "",
    });
  // The game system the world's books were imported for. Stamped by
  // enableSystemRules on the first import; read by lotr-mode at init.
  if (!s.settings?.has("tomeshare-import.system"))
    s.register("tomeshare-import", "system", {
      scope: "WORLD",
      config: false,
      type: String,
      default: "",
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
  globalThis.Hooks.once("init", () => {
    ensureSettings();
    registerNativeLotrSetting();
    if (nativeLotrActive() && installLotrConfig()) {
      registerLotrSheets();
    }
  });
if (globalThis.game?.settings) ensureSettings();

globalThis.TomeShare = {
  ...(globalThis.TomeShare ?? {}),
  membership: membershipApi,
  membershipMessage: () => membershipApi.message(),
};
Hooks.on("ready", () => {
  membershipApi.initialize();
  if (!game.user.isGM) return;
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
    `<section class="ts-help"><h3>Import a book</h3><p>Choose the profile matching your PDF. Extraction runs locally. Check the preview before writing records to this world.</p><h3>Share with players</h3><p>Check each pack in Compendium Packs → Configure Ownership. The Library shows the Player role, not individual overrides. Keep GM material private.</p><h3>Update a book</h3><p>Import the new PDF. TomeShare finds the pack that already holds this book's entries and updates only what changed — no destination ID needed.</p></section>`,
  );
}
function membership() {
  showMembership(membershipApi);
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

// The default selection is whatever this world imported last; there is no
// separate default-book world setting (GM request 2026-12-26). The dialog
// leads with the game system and only lists that system's books (2026-12-27);
// with a single supported system it comes preselected, and once books exist
// for more than one system the world's last imported system wins.
async function pdfPanel() {
  const lastTitle = await lastBookTitle();
  const lastSystem =
    BOOKS.find((b) => b.title === lastTitle)?.system ??
    (SYSTEMS.length === 1 ? SYSTEMS[0].id : "");
  return {
    title: "TomeShare — Import a book",
    content: `<form>
  <label><strong>1 · Choose a game system</strong>
  <select name="ts-system" style="width:100%;margin:6px 0 14px">${systemOptions(lastSystem)}</select></label>
  <label data-ts-book-field${lastSystem ? "" : " hidden"}><strong>2 · Choose a book</strong>
  <select name="book" style="width:100%;margin:6px 0 14px">${bookOptions(lastTitle, lastSystem)}</select></label>
  <label><strong>3 · Browse this computer</strong>
  <input type="file" name="pdf" accept=".pdf,application/pdf" style="display:block;width:100%;margin:8px 0"></label>
  <p>The PDF stays on this computer. Review the results before sending any extracted records to your world. Re-importing the same book updates the existing entries instead of duplicating them. The first successful import of a book also turns on that system's character-sheet rules (Shadow, Scars, Middle-earth skills, and the rest) for this world.</p></form>`,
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
export async function openDialog() {
  if (game.user?.isGM)
    new Dialog(await pdfPanel(), { width: 480 }).render(true);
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
  if (!book) {
    notify("Choose the game system and book first.", "warn");
    if (!html[0]?.dataset?.tsPanel) return openDialog();
    return;
  }
  // Destination is automatic: runImport discovers and updates the book's
  // existing compendium on its own.
  const packId = "";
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

// The workspace has two panels only. Bundles stay available via
// console.tomeshareImport / window.openBundles for power users, and there is
// no Settings tab: the sole import preference (the last book) persists
// automatically (GM request 2026-12-26).
export const workspacePanels = { import: pdfPanel, library: libraryView };
export function workspaceOptions() {
  // The old 760px dialog squished the Library table; size to the viewport,
  // then apply Spenser's trim: 25% narrower and 50% shorter than that.
  const vw = globalThis.innerWidth ?? 1280;
  const vh = globalThis.innerHeight ?? 800;
  return {
    width: Math.max(675, Math.min(885, Math.floor(vw * 0.645))),
    height: Math.max(320, Math.floor(vh * 0.46)),
  };
}
function openWorkspace() {
  if (!game.user?.isGM) return;
  const names = { import: "Import", library: "Library" };
  const keys = Object.keys(names);
  const content = `<nav aria-label="TomeShare" style="display:flex;gap:6px;align-items:center;margin-bottom:1em">${keys.map((key) => `<button type="button" data-ts-tab="${key}">${names[key]}</button>`).join("")}<span style="margin-left:auto;display:flex;gap:6px"><button type="button" data-ts-action="help">Help</button><button type="button" data-ts-action="membership">Membership</button></span></nav>
 ${keys.map((key) => `<section data-ts-panel="${key}" hidden></section>`).join("")}`;
  const dialog = new Dialog(
    {
      title: "TomeShare",
      content,
      buttons: { close: { label: "Close" } },
      render(html) {
        const root = html[0];
        const tabs = root.querySelectorAll("[data-ts-tab]");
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
          if (
            node.dataset.loading ||
            (node.childElementCount && key !== "library")
          )
            return;
          node.dataset.loading = "true";
          node.textContent = "Loading…";
          try {
            const data = await workspacePanels[key]();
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
          } catch {
            node.textContent = `Could not load ${names[key]}. Select the tab to retry.`;
          } finally {
            delete node.dataset.loading;
          }
        }
        // Re-rendering regenerates the dialog content HTML, so old tab listeners are
        // discarded with the old nodes; re-registering here is correct, not a leak.
        for (const tab of tabs)
          tab.addEventListener("click", () => activate(tab.dataset.tsTab));
        for (const action of root.querySelectorAll("[data-ts-action]"))
          action.addEventListener("click", () =>
            action.dataset.tsAction === "help" ? openHelp() : membership(),
          );
        void activate("import");
      },
    },
    workspaceOptions(),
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
    content: `<p role="alert" style="border-left:4px solid #ad935d;padding:0.6rem;background:#ad935d20"><strong>Press F5 to reload the world</strong> and apply system-specific settings to your character sheets.</p>
      <p><strong>${escapeHtml(result.title || result.libraryKey || "")}</strong> imported.</p>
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

import { collectSkillKeys, collectToolKeys } from "./creator-skills.js";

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

// A second copy of the same book used to appear when the destination slug
// differed (a different PDF file yields a different title/libraryKey). Entry
// ids are content-derived and stable, so before writing anywhere we look for
// an existing world pack that already holds most of this book's entries and
// update that pack instead of creating a duplicate set (GM request 2026-12-26).
export async function findExistingBookPack(input, slug) {
  try {
    const first = await input.read?.(0);
    const ids = new Set((first?.entries ?? []).map((e) => e.id));
    if (ids.size < 8) return null;
    const matches = new Map();
    for (const pack of worldPacks()) {
      const name = String(pack.collection).replace(/^world\./, "");
      const base = name.replace(/-(actor|journalentry|rolltable)$/, "");
      if (base === slug || base.startsWith(`${slug}-`)) continue;
      let index;
      try {
        index = await pack.getIndex({ fields: ["flags.tomeshare.entryId"] });
      } catch {
        continue;
      }
      // A book is installed as a sibling pack set, so count the union of
      // entry ids held anywhere under one base name.
      const held = matches.get(base) ?? new Set();
      for (const m of index.values())
        if (ids.has(m.flags?.tomeshare?.entryId))
          held.add(m.flags.tomeshare.entryId);
      matches.set(base, held);
    }
    let best = null;
    for (const [name, held] of matches)
      if (
        held.size >= 8 &&
        held.size / ids.size >= 0.5 &&
        (!best || held.size > best.hits)
      )
        best = { name, hits: held.size };
    return best;
  } catch {
    return null;
  }
}

// A changed system takes effect at init. Even an unchanged setting may
// still be pending a client reload, so always show the completion reminder.
async function enableSystemRules(systemId) {
  const s = globalThis.game?.settings;
  if (!s) return false;
  try {
    if (String(s.get("tomeshare-import", "system") || "") === systemId)
      return false;
    await s.set("tomeshare-import", "system", systemId);
    return true;
  } catch {
    /* sheet rules stay off; the manual world toggle still works */
    return false;
  }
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

    let slug = packId || (await resolveSlug(input));
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(slug))
      throw new Error(
        "use a lowercase pack id with letters, numbers, hyphens or underscores",
      );
    const existing = await findExistingBookPack(input, slug);
    if (existing) {
      notify(
        `TomeShare: world.${existing.name} already holds ${existing.hits} of these entries — updating that pack instead of creating world.${slug}.`,
        "info",
      );
      slug = existing.name;
    }
    const options = {
      ...opts,
      mapOptions: {
        skillKeys: collectSkillKeys(),
        toolKeys: collectToolKeys(),
      },
    };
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
    if (!dryRun && result?.ok && input.title)
      try {
        await game.settings.set(
          "tomeshare-import",
          "lastBook",
          String(input.title),
        );
      } catch {
        /* next-import default is best-effort */
      }
    // A successful import of a registered book selects that system's
    // character-sheet rules for this world (user request 2026-12-27).
    if (!dryRun && result?.ok && input.title) {
      const bookSystem = systemById(
        BOOKS.find((b) => b.title === String(input.title))?.system,
      );
      if (bookSystem?.sheetMode) {
        result.systemName = bookSystem.name;
        result.systemRulesChanged = await enableSystemRules(bookSystem.id);
      }
    }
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
    console.error("TomeShare import failed", e);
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
