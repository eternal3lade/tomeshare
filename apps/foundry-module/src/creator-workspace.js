// P22.2 — persistent guided Character Creator workspace (premium feature).
import { applyChoice, catalog } from "./creator.js";
import { backgroundRows } from "./creator-background.js";
import { featureRows } from "./creator-features.js";
import { applyGear, gearModel } from "./creator-gear.js";
import {
  applyScores,
  changeScores,
  initialScores,
  scoreModel,
  syncVitals,
} from "./creator-stats.js";
import {
  chooseImage,
  identityHtml,
  identityPatch,
} from "./creator-identity.js";
import { reviewHtml } from "./creator-review.js";
import { stylesStep } from "./creator-styles.js";
import { choose, startDraft } from "./creator-draft.js";
import { theme } from "./creator-theme.js";

const esc = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const steps = [
  ["calling", "Calling", "class"],
  ["abilities", "Ability Scores", null],
  ["culture", "Heroic Culture", "race"],
  ["background", "Background", "background"],
  ["features", "Features", "feat"],
  ["equipment", "Starting Equipment", null],
  ["identity", "Identity", null],
  ["review", "Review", null],
];

const states = new WeakMap();
const apps = new WeakMap();

export function workspaceState(actor) {
  return states.get(actor);
}

// Built lazily: unit tests import this module without a Foundry global.
export let CreatorWorkspace;

function workspaceClass() {
  if (CreatorWorkspace) return CreatorWorkspace;

  class CreatorWorkspaceApp extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS = {
      id: "tomeshare-creator-workspace",
      classes: ["tomeshare"],
      window: {
        title: "TomeShare Character Creator",
        icon: "fa-solid fa-book-open",
        resizable: true,
        minimizable: false,
      },
      position: { width: 1200, height: 790 },
      actions: {
        step: CreatorWorkspaceApp.#onStep,
        next: CreatorWorkspaceApp.#onStep,
        select: CreatorWorkspaceApp.#onSelect,
        reviewDoc: CreatorWorkspaceApp.#onReviewDoc,
        commit: CreatorWorkspaceApp.#onCommit,
        addFeat: CreatorWorkspaceApp.#onAddFeat,
        skipIdentity: CreatorWorkspaceApp.#onSkip,
        finish: CreatorWorkspaceApp.#onFinish,
      },
    };

    #saveTimer;

    constructor(actor) {
      super({});
      this.actor = actor;
    }

    get state() {
      return states.get(this.actor);
    }

    set state(value) {
      states.set(this.actor, value);
    }

    static #scope() {
      return { world: game.world.id, user: game.user.id };
    }

    /* ---------------------------------------------------------- lifecycle */

    static async open(actor) {
      const existing = apps.get(actor);
      if (existing?.rendered) {
        existing.bringToFront();
        return existing;
      }
      const rows = await catalog(actor);
      if (!states.has(actor))
        states.set(actor, {
          rows,
          step: "calling",
          draft: startDraft(actor, CreatorWorkspaceApp.#scope()),
          selected: {},
          docs: {},
          scores: null,
          committed: false,
          feats: [],
          gearSel: {},
          gearSummary: "",
          identity: {},
          skipped: new Set(["identity"]),
          error: "",
        });
      else {
        const state = states.get(actor);
        state.rows = rows;
        state.snapshot = undefined;
      }
      const app = new CreatorWorkspaceApp(actor);
      apps.set(actor, app);
      await app.render(true);
      return app;
    }

    _renderHTML() {
      if (!document.getElementById("tomeshare-creator-theme")) {
        const style = document.createElement("style");
        style.id = "tomeshare-creator-theme";
        style.textContent = theme;
        document.head.appendChild(style);
      }
      const root = document.createElement("div");
      root.className = "ts22";
      root.innerHTML = this.#frame();
      return root;
    }

    _replaceHTML(result, content) {
      content.replaceChildren(result);
    }

    async _onRender() {
      const el = this.element;
      el.querySelectorAll("input[type=search]").forEach((input) => {
        input.addEventListener(
          "input",
          this.#debounce(() => {
            const term = input.value.trim().toLowerCase();
            const step = this.state.step;
            el.querySelectorAll(`[data-card="${step}"]`).forEach((card) => {
              card.hidden =
                term && !card.dataset.name.toLowerCase().includes(term);
            });
          }, 120),
        );
      });
      el.querySelectorAll(
        "input[data-identity], textarea[data-identity]",
      ).forEach((input) => {
        input.addEventListener("input", () => {
          const key = input.dataset.identity;
          this.state.identity = { ...this.state.identity, [key]: input.value };
          this.#save();
          if (key === "name") {
            const name = el.querySelector(".aside .name");
            if (name) name.textContent = input.value || this.actor.name;
          }
        });
      });
      el.querySelectorAll("select[data-gear]").forEach((select) => {
        select.addEventListener("change", () => {
          this.state.gearSel = {
            ...this.state.gearSel,
            [select.dataset.gear]: select.value,
          };
          this.#save();
        });
      });
      el.querySelectorAll("[data-score]").forEach((node) => {
        const fire = () => {
          const action = node.dataset.score;
          let value = node.dataset.value;
          if (action === "assign")
            value = { index: Number(node.dataset.index), value: node.value };
          this.#score(action, value);
        };
        if (node.matches("select")) node.addEventListener("change", fire);
        else node.addEventListener("click", fire);
      });
      el.querySelectorAll("[data-image]").forEach((button) =>
        button.addEventListener("click", () =>
          this.#image(button.dataset.image),
        ),
      );
      for (const [key, value] of Object.entries(this.state.docs)) {
        if (value !== true) continue;
        const slot = el.querySelector(`[data-doc="${key}"] .doc-body`);
        if (slot) await this.#loadDoc(key, slot);
      }
      const focus = this.state.focus;
      if (focus) {
        this.state.focus = "";
        const target = el.querySelector(`[data-focus="${focus}"]`);
        target?.focus();
      }
    }

    #debounce(fn, ms) {
      let timer;
      return (...args) => {
        clearTimeout(timer);
        timer = setTimeout(() => fn(...args), ms);
      };
    }

    /* ---------------------------------------------------------- chrome */

    #frame() {
      return `${this.#nav()}<main>${this.#stepHtml()}</main><aside class="aside">${this.#summary()}</aside>${this.#footer()}`;
    }

    #nav() {
      const s = this.state;
      const buttons = steps
        .map(([id, label], i) => {
          const done =
            s.committed ||
            s.selected[id] ||
            (id === "abilities" && s.scores && s.scoresApplied) ||
            (id === "equipment" && Object.keys(s.gearSel).length) ||
            (id === "identity" && Object.keys(s.identity).length) ||
            s.steps?.[id];
          return `<button type="button" data-action="step" data-value="${id}" ${id === s.step ? 'aria-current="true"' : ""}>${done && id !== s.step ? '<i class="ok">✓</i>' : `<i>${i + 1}</i>`}<span>${esc(label)}</span>${id === "identity" && s.skipped.has(id) ? '<small class="grow"></small><small>skipped</small>' : ""}</button>`;
        })
        .join("");
      return `<nav><p class="caps">Character Creator</p>${buttons}<small class="grow"></small><small>Choices apply to ${esc(this.actor.name)} in this world. Nothing is deleted.</small></nav>`;
    }

    #footer() {
      const s = this.state;
      const index = steps.findIndex(([id]) => id === s.step);
      const next = steps[index + 1];
      const back = steps[index - 1];
      const primary =
        s.step === "review"
          ? `<button type="button" class="primary" data-action="finish"><i class="fa-solid fa-check"></i> Finish</button>`
          : s.step === "identity"
            ? `<button type="button" class="primary" data-action="step" data-value="review">Review</button>`
            : next
              ? `<button type="button" class="primary" data-action="next">Continue</button>`
              : "";
      return `<footer style="position:sticky;bottom:0;background:#151c1e;border-top:1px solid #39423f;padding:10px 18px;display:flex;gap:10px;grid-column:1/-1">${s.error ? `<p class="error grow">${esc(s.error)}</p>` : '<span class="grow"></span>'}${back ? `<button type="button" data-action="step" data-value="${back[0]}">Back</button>` : ""}${s.step === "identity" ? `<button type="button" data-action="skipIdentity">Skip for now</button>` : ""}${primary}</footer>`;
    }

    /* ---------------------------------------------------------- steps */

    #stepHtml() {
      try {
        switch (this.state.step) {
          case "calling":
            return this.#browse(
              "calling",
              "class",
              "Choose your level 1 calling.",
            );
          case "abilities":
            return this.#abilities();
          case "culture":
            return this.#browse(
              "culture",
              "race",
              "Your heritage determines which backgrounds are available.",
            );
          case "background": {
            const s = this.state;
            if (s.bgRows === undefined) {
              this.#prepareBackground().then(() => this.render());
              return `<div><p class="caps">Step 4 of 8</p><h1>Background</h1><p class="hint">Checking which backgrounds your culture allows…</p></div>`;
            }
            if (!s.selected.culture)
              return `<div><p class="caps">Step 4 of 8</p><h1>Background</h1><p class="error">Choose a heroic culture first.</p></div>`;
            return this.#browse(
              "background",
              "background",
              "Choose a background from your heroic culture.",
              s.bgRows,
            );
          }
          case "features":
            return this.#features();
          case "equipment":
            return this.#equipment();
          case "identity":
            return this.#identity();
          default:
            return this.#review();
        }
      } catch (e) {
        return `<div><h2>Problem</h2><p class="error">${esc(e.message)}</p></div>`;
      }
    }

    #browse(step, type, hint, provided) {
      const s = this.state;
      const taken = (row) =>
        this.actor.items.some(
          (i) =>
            i.flags?.tomeshare?.entryId === row.entry ||
            i._stats?.compendiumSource === row.uuid ||
            (i.type === row.type &&
              (i.name?.trim().toLowerCase() === row.name.trim().toLowerCase() ||
                ["class", "race", "background"].includes(row.type))),
        );
      const rows =
        provided ?? s.rows.filter((r) => r.type === type && !taken(r));
      const cards = rows
        .map(
          (r) =>
            `<article class="card${s.selected[step]?.uuid === r.uuid ? " picked" : ""}" data-card="${step}" data-name="${esc(r.name)}"><header class="row"><b>${esc(r.name)}</b><span class="grow"></span><small>${esc(r.book)}</small><button type="button" class="choice" data-action="select" data-step="${step}" data-uuid="${esc(r.uuid)}">${s.selected[step]?.uuid === r.uuid ? "Selected" : "Choose"}</button></header><details data-doc="${step}" ${s.docs[step] ? "open" : ""}><summary>Full entry</summary><div class="doc-body">${s.docs[step] && typeof s.docs[step] === "string" ? s.docs[step] : '<p class="hint">Loading…</p>'}</div></details></article>`,
        )
        .join("");
      return `<div><p class="caps">Step ${steps.findIndex((x) => x[0] === step) + 1} of 8</p><h1>${esc(steps.find((x) => x[0] === step)[1])}</h1><p>${esc(hint)} ${s.committed ? '<b class="error">Already applied to the sheet.</b>' : ""}</p><input type="search" placeholder="Filter…" aria-label="Filter ${esc(step)}"><div data-focus="${step}"></div>${cards || `<p class="hint">No imported ${type} options are available. Ask your GM to share the Items compendium.</p>`}</div>`;
    }

    async #prepareBackground() {
      const s = this.state;
      const culture = s.selected.culture;
      if (!culture) {
        s.bgRows = [];
        return;
      }
      const pack = game.packs.get(culture.collection);
      const doc = await pack?.getDocument(culture.id);
      s.bgRows = doc ? await backgroundRows(s.rows, doc) : [];
    }

    async #loadDoc(key, slot) {
      const s = this.state;
      const row = s.selected[key];
      if (!row) return;
      const pack = game.packs.get(row.collection);
      const doc = await pack?.getDocument(row.id);
      const html = doc ? await reviewHtml(doc) : "<p>Unavailable.</p>";
      s.docs[key] = html;
      slot.innerHTML = html;
    }

    #abilities() {
      const s = this.state;
      if (!s.scores) s.scores = initialScores(this.actor);
      const model = scoreModel(this.actor, s.scores);
      const lock =
        s.scoresApplied || s.committed
          ? '<p class="error">Ability scores were applied to the sheet and cannot change here.</p>'
          : "";
      return `<div><p class="caps">Step 2 of 8</p><h1>Ability Scores</h1><p>Standard scores, then swap to move them. Scores are confirmed with your culture and calling.</p>${lock}${model.html}</div>`;
    }

    #features() {
      const s = this.state;
      if (!s.committed)
        return `<div><p class="caps">Step 5 of 8</p><h1>Features</h1><p>Your calling, ability scores, culture, and background are ready to be written to the sheet. Applying them opens any remaining advancement prompts once each.</p>${this.#planList()}<button type="button" class="primary" data-action="commit"><i class="fa-solid fa-feather"></i> Apply to sheet</button></div>`;
      const rows = s.feats.map(
        (r) =>
          `<article class="card" data-card="features" data-name="${esc(r.name)}"><header class="row"><b>${esc(r.name)}</b><span class="grow"></span><small>${esc(r.book)}</small><button type="button" class="choice" data-action="addFeat" data-uuid="${esc(r.uuid)}">Add to sheet</button></header></article>`,
      );
      return `<div><p class="caps">Step 5 of 8</p><h1>Features</h1><p>Only outstanding starting choices are shown. Each is added directly to the sheet.</p><input type="search" placeholder="Filter…" aria-label="Filter features">${rows.join("") || '<p class="hint">No additional level-one feature choices remain.</p>'}</div>`;
    }

    #planList() {
      const s = this.state;
      const line = (label, value) =>
        `<div class="line"><label>${label}</label><span>${esc(value ?? "—")}</span></div>`;
      return `<section class="card">${line("Calling", s.selected.calling?.name)}${line("Ability method", s.scores?.method)}${line("Heroic Culture", s.selected.culture?.name)}${line("Background", s.selected.background?.name)}</section>`;
    }

    #equipment() {
      const s = this.state;
      if (!s.gearHtml)
        return `<div><p class="caps">Step 6 of 8</p><h1>Starting Equipment</h1><p class="hint">Loading…</p></div>`;
      return `<div><p class="caps">Step 6 of 8</p><h1>Starting Equipment</h1><p>Adjust any choices marked with a selector. Equipment is added when you finish.</p>${s.gearHtml}</div>`;
    }

    #identity() {
      const s = this.state;
      return `<div><p class="caps">Step 7 of 8 (optional)</p><h1>Identity</h1><p>Name, portraits, and notes. Everything here is optional and can be edited later from the sheet.</p><div class="pair">${identityHtml(this.actor, s.identity)}</div></div>`;
    }

    #summary() {
      const s = this.state;
      const ab = this.actor.system?.abilities ?? {};
      const cells = ["str", "dex", "con", "int", "wis", "cha"]
        .map(
          (k) =>
            `<div><small>${k.toUpperCase()}</small><b>${esc(ab[k]?.value ?? "—")}</b><span>${ab[k]?.value ? (String(Math.floor((ab[k].value - 10) / 2)).padStart(2, "0") >= "0" ? "+" + Math.floor((ab[k].value - 10) / 2) : String(Math.floor((ab[k].value - 10) / 2))) : ""}</span></div>`,
        )
        .join("");
      const item = (type, label) => {
        const doc = this.actor.items.find((i) => i.type === type);
        return `<div class="line"><label>${label}</label><span>${doc ? esc(doc.name) : "pending"}</span></div>`;
      };
      const feats = this.actor.items
        .filter((i) => i.type === "feat")
        .map(
          (i) =>
            `<div class="line"><label>Feature</label><span>${esc(i.name)}</span></div>`,
        )
        .join("");
      const hp = this.actor.system?.attributes?.hp;
      const pending = !s.committed
        ? `<div class="line"><label>Apply</label><span>after feature step</span></div>`
        : "";
      return `<div class="land"><svg viewBox="0 0 80 30" preserveAspectRatio="none" aria-hidden="true"><path d="M0 22 L14 12 L24 18 L38 6 L52 16 L64 9 L80 20 V30 H0 Z" fill="#1c3931"/><path d="M0 26 L20 18 L36 24 L54 15 L80 25 V30 H0 Z" fill="#101516"/></svg></div><img class="token" src="${esc(this.actor.img)}" alt=""><h2 class="name">${esc(this.actor.name)}</h2><div class="stats">${cells}</div><div class="vitals"><div><small>HP</small><b>${hp?.value ?? "—"} / ${hp?.max ?? "—"}</b></div><div><small>AC</small><b>${esc(this.actor.system?.attributes?.ac?.value ?? "—")}</b></div></div>${item("class", "Calling")}${item("race", "Culture")}${item("background", "Background")}${feats}${s.gearSummary ? `<div class="line"><label>Gear (at finish)</label><span>${esc(s.gearSummary)}</span></div>` : ""}${pending}<div class="line"><label>Draft</label><span>${Object.keys(s.selected).length ? "saved locally" : "empty"}</span></div>`;
    }

    #review() {
      const s = this.state;
      const line = (label, value) =>
        `<div class="line"><label>${label}</label><span>${esc(value)}</span></div>`;
      const added = [...this.actor.items]
        .filter(
          (i) => i.flags?.tomeshare?.entryId || i._stats?.compendiumSource,
        )
        .map((i) => line(i.type, i.name))
        .join("");
      return `<div><p class="caps">Step 8 of 8</p><h1>Review</h1><section class="card"><h3>On the sheet</h3>${added || line("Items", "none yet")}</section><section class="card"><h3>Awaiting Finish</h3>${line("Equipment", s.gearSummary || "none staged")}${line("Identity", Object.keys(s.identity).length ? "staged edits" : "no changes")}</section><p>Finishing applies the staged equipment and identity only. Choices already on the sheet are never rewritten.</p></div>`;
    }

    /* ---------------------------------------------------------- actions */

    static async #onStep(event, target) {
      this.state.error = "";
      this.state.focus = "";
      if (target.dataset.action === "next") {
        const index = steps.findIndex(([id]) => id === this.state.step);
        const next = steps[index + 1];
        if (!next) return;
        this.state.step = next[0];
        if (next[0] === "equipment") await this.#prepareGear();
        if (this.state.skipped.has(next[0])) this.state.skipped.delete(next[0]);
      } else this.state.step = target.dataset.value;
      this.#save();
      await this.render();
    }

    async #prepareGear() {
      const s = this.state;
      if (!s.committed) {
        s.error =
          "Apply your culture, calling, and background at the Features step before equipment.";
        s.step = "features";
        return;
      }
      const context = this.#sourceDocs();
      if (!context) {
        s.gearHtml =
          '<p class="hint">No starting-gear source items found on the sheet.</p>';
        s.gearSummary = "";
        return;
      }
      const model = await gearModel(this.actor, s.rows, context);
      s.gearHtml = model.html;
      s.gearSummary = model.summary;
    }

    #core() {
      const o = this.actor.toObject();
      if (o.flags) delete o.flags.tomeshare;
      return JSON.stringify(o);
    }

    #sourceDocs() {
      const find = (type) =>
        this.actor.items.find(
          (i) => i.type === type && i.flags?.tomeshare?.entryId,
        );
      return {
        calling: find("class"),
        culture: find("race"),
        background: find("background"),
      };
    }

    static async #onSelect(event, target) {
      const step = target.dataset.step;
      const row = this.state.rows.find((r) => r.uuid === target.dataset.uuid);
      if (!row) return;
      this.state.selected = { ...this.state.selected, [step]: row };
      try {
        this.state.draft = choose(this.state.draft, step, row.uuid);
      } catch {
        /* draft tracking only; plan() re-validates at commit */
      }
      this.state.docs = { ...this.state.docs, [step]: true };
      if (step === "features") {
        await this.#addFeat(row);
        return;
      }
      if (step === "culture") {
        this.state.bgRows = undefined;
        this.state.selected.background = undefined;
      }
      this.#save();
      await this.render();
    }

    static async #onSkip() {
      this.state.skipped.add("identity");
      this.state.step = "review";
      await this.render();
    }

    static async #onReviewDoc(event, target) {
      const key = target.dataset.doc;
      this.state.docs = { ...this.state.docs, [key]: true };
      await this.render();
    }

    async #score(action, value) {
      const s = this.state;
      if (s.scoresApplied) return;
      try {
        s.scores = await changeScores(this.actor, s.scores, action, value);
        s.error = "";
      } catch (e) {
        s.error = e.message;
      }
      await this.render();
    }

    static async #onCommit(event, target) {
      const s = this.state;
      const actor = this.actor;
      s.error = "";
      target.disabled = true;
      try {
        if (s.snapshot && s.snapshot !== this.#core())
          throw Error(
            "The sheet changed outside the Creator. Close and reopen it.",
          );
        s.snapshot = this.#core();
        const need = ["calling", "culture", "background"].filter(
          (k) => !s.selected[k],
        );
        if (need.length) throw Error(`Still needed: ${need.join(", ")}.`);
        const order = ["calling", "abilities", "culture", "background"];
        for (const step of order) {
          if (step === "abilities") {
            if (!s.scoresApplied) {
              await applyScores(actor, s.scores ?? initialScores(actor));
              s.scoresApplied = true;
              s.snapshot = this.#core();
            }
            continue;
          }
          if (s.applied?.has(step)) continue;
          const row = s.selected[step];
          const ok = await applyChoice(actor, row);
          if (!ok)
            throw Error(
              `The ${step} advancement was left open. Complete it, then apply again.`,
            );
          s.applied = new Set([...(s.applied ?? []), step]);
          s.draft = startDraft(actor, CreatorWorkspaceApp.#scope());
          s.snapshot = this.#core();
          s.draft = Object.entries(s.selected).reduce(
            (d, [k, v]) => choose(d, k, v.uuid),
            s.draft,
          );
        }
        s.committed = true;
        const calling = actor.items.find((i) => i.type === "class");
        await syncVitals(actor, calling);
        await stylesStep(actor);
        await this.#refreshFeatures();
      } catch (e) {
        s.error = e.message;
      }
      await this.render();
    }

    async #refreshFeatures() {
      const s = this.state;
      try {
        s.feats = await featureRows(s.rows, this.#sourceDocs());
      } catch {
        s.feats = [];
      }
    }

    static async #onAddFeat(event, target) {
      const row = this.state.rows.find((r) => r.uuid === target.dataset.uuid);
      if (!row) return;
      await this.#addFeat(row);
    }

    async #addFeat(row) {
      const s = this.state;
      try {
        if (await applyChoice(this.actor, row)) {
          await stylesStep(this.actor);
          await this.#refreshFeatures();
          s.error = "";
        }
      } catch (e) {
        s.error = e.message;
      }
      await this.render();
    }

    async #image(key) {
      const path = await chooseImage(key, this.state.identity[key]);
      if (path != null) {
        this.state.identity = { ...this.state.identity, [key]: path };
        await this.render();
      }
    }

    static async #onFinish(event, target) {
      const s = this.state;
      const actor = this.actor;
      s.error = "";
      target.disabled = true;
      try {
        if (!s.committed) throw Error("Apply your core choices first.");
        const context = this.#sourceDocs();
        if (context.culture || context.background)
          await applyGear(actor, s.rows, context, s.gearSel);
        const patch = identityPatch(actor, s.identity);
        if (Object.keys(patch).length) await actor.update(patch);
        await stylesStep(actor);
        ui.notifications.info(`${actor.name} is ready.`);
        states.delete(actor);
        apps.delete(actor);
        await this.close();
      } catch (e) {
        s.error = e.message;
        target.disabled = false;
        await this.render();
      }
    }

    #save() {
      const s = this.state;
      const payload = {
        step: s.step,
        selected: Object.fromEntries(
          Object.entries(s.selected).map(([k, v]) => [k, v?.uuid]),
        ),
        scores: s.scores,
        gearSel: s.gearSel,
        identity: s.identity,
      };
      clearTimeout(this.#saveTimer);
      this.#saveTimer = setTimeout(() => {
        this.actor
          .update({ "flags.tomeshare.creatorDraft": payload })
          .catch(() => {});
      }, 800);
    }
  }

  CreatorWorkspace = CreatorWorkspaceApp;
  return CreatorWorkspace;
}

export async function openCreatorWorkspace(actor) {
  return workspaceClass().open(actor);
}
