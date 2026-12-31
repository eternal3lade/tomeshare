// P22.2 — persistent guided Character Creator workspace (premium feature).
import {
  applyChoice,
  applyPatronGrant,
  catalog,
  finishCulture,
} from "./creator.js";
import {
  branch,
  branches,
  branchHtml,
  prepareBranch,
  validBranch,
} from "./creator-subculture.js";
import { branchLore } from "./creator-subculture-lore.js";
import { planBackground } from "./creator-background-choices.js";
import {
  autoAnswer,
  missingGroups,
  planChoices,
  validateChoices,
} from "./creator-choices.js";
import { reconcileSkills } from "./creator-skills.js";
import { backgroundRows } from "./creator-background.js";
import { patrons, isElfLord } from "./creator-books.js";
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
import { sheetDetailsPatch } from "./creator-sheet-details.js";
import { stylesStep } from "./creator-styles.js";
import {
  STEP_IDS,
  applyOrder,
  dependents,
  lostChoices,
  missingNotice,
  stepComplete,
  steps,
} from "./creator-flow.js";
import {
  clearDraft,
  draftScope,
  persistDraft,
  reconcileApplied,
  restoreDraft,
  serializeDraft,
} from "./creator-persistence.js";
import { theme } from "./creator-theme.js";

const esc = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

// The approved step order lives in creator-flow.js so the workspace, the
// persisted draft, and the prompts can never drift apart.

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
        addFeat: CreatorWorkspaceApp.#onAddFeat,
        addCalling: CreatorWorkspaceApp.#onAddCalling,
        skipIdentity: CreatorWorkspaceApp.#onSkip,
        dismissRecovery: CreatorWorkspaceApp.#onDismissRecovery,
        saveExit: CreatorWorkspaceApp.#onSaveExit,
        finish: CreatorWorkspaceApp.#onFinish,
      },
    };

    #saveTimer;
    #saving = Promise.resolve();

    constructor(actor) {
      super({
        position: {
          width: Math.min(1440, (globalThis.innerWidth || 1464) - 24),
          height: Math.min(940, (globalThis.innerHeight || 964) - 24),
        },
      });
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
        // Reopening re-snapshots so work done outside the Creator is seen.
        const current = states.get(actor);
        if (current) current.snapshot = undefined;
        existing.bringToFront();
        return existing;
      }
      const rows = await catalog(actor);
      const scope = CreatorWorkspaceApp.#scope();
      let restored = false;
      let droppedChoices = [];
      if (!states.has(actor)) {
        const state = {
          rows,
          step: STEP_IDS[0],
          selected: {},
          docs: {},
          openDocs: new Set(),
          scores: null,
          committed: false,
          feats: [],
          featurePicks: [],
          featureGroups: new Map(),
          gearSel: {},
          gearSummary: "",
          identity: {},
          skipped: new Set(["identity", "patron"]),
          error: "",
          applied: new Set(),
          answers: {},
          choiceGroups: {},
          scoresApplied: false,
        };
        const raw = actor.flags?.tomeshare?.creatorDraft;
        if (raw) {
          // Validate the saved record against the current catalog and scope;
          // sheet snapshots are never trusted, only source choices.
          const draft = restoreDraft(raw, {
            scope: draftScope(actor, scope),
            rows,
          });
          if (draft) {
            restored = true;
            state.step = draft.step;
            state.selected = draft.selected;
            state.subculture = draft.subculture;
            state.answers = draft.answers;
            state.featurePicks = draft.featurePicks;
            state.scores = draft.scores;
            state.scoresApplied = draft.scoresApplied;
            state.gearSel = draft.gearSel;
            state.identity = draft.identity;
            // P22.5: dropped choices and any grants already on the sheet are
            // reported by the recovery notice, not the footer error.
            droppedChoices = draft.dropped;
            // Patron moved from an Identity dropdown to its own step; a
            // legacy draft's saved choice migrates into the step's pick.
            if (typeof state.identity.patron === "string") {
              const legacy = state.identity.patron;
              delete state.identity.patron;
              if (legacy) {
                const row = rows.find(
                  (r) => r.patron === true && r.uuid === legacy,
                );
                if (row) state.selected.patron = row;
                else droppedChoices.push("patron");
              }
            }
          }
        }
        states.set(actor, state);
      } else {
        const state = states.get(actor);
        state.rows = rows;
        state.snapshot = undefined;
      }
      // The sheet is the authority on what already completed: applied items,
      // including batches whose acknowledgement was lost, are never re-applied.
      const state = states.get(actor);
      reconcileApplied(state, actor);
      if (restored) {
        // Name exactly what reconciliation already finished, so the user can
        // trust the notice: only steps that are truly applied are listed.
        const labels = [
          ["abilities", "Ability Scores"],
          ["culture", "Heroic Culture"],
          ["calling", "Calling"],
          ["background", "Background"],
        ];
        const applied = labels
          .filter(([step]) =>
            step === "abilities"
              ? state.scoresApplied
              : state.applied.has(step),
          )
          .map(([step, label]) => ({
            label,
            name: state.selected[step]?.name ?? "",
          }));
        if (applied.length || droppedChoices.length)
          state.recovery = { applied, dropped: droppedChoices };
      }
      if (restored)
        for (
          let i = STEP_IDS.indexOf(state.step);
          i < STEP_IDS.length - 1 && stepComplete(STEP_IDS[i], state);
        )
          state.step = STEP_IDS[++i];
      const app = new CreatorWorkspaceApp(actor);
      apps.set(actor, app);
      if (state.committed) await app.#refreshFeatures();
      if (!state.committed) state.featurePicks = [];
      if (state.featurePicks.length) state.step = "features";
      if (state.committed && state.step === "equipment")
        await app.#prepareGear();
      await app.render(true);
      return app;
    }

    async _onClose() {
      // Leaving by any path (X, Escape, code) flushes the draft first.
      const s = states.get(this.actor);
      if (s && !s.finished) await this.#flush();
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
      el.querySelectorAll("[data-subculture]").forEach((input) =>
        input.addEventListener("change", async () => {
          const s = this.state,
            key = input.dataset.subculture;
          if (
            s.busy ||
            s.applied.has("culture") ||
            !["tool", "skill"].includes(key) ||
            !branch(s.selected.culture, s.subculture)?.[key]
          )
            return;
          s.subculture = { ...s.subculture, [key]: input.value };
          s.error = "";
          this.#invalidateChoices("culture");
          await this.#prepareChoices("culture");
          this.#save();
          await this.render();
        }),
      );
      el.querySelectorAll("select[data-choice-step]").forEach((select) =>
        select.addEventListener("change", () => {
          const s = this.state,
            step = select.dataset.choiceStep,
            id = select.dataset.choiceId,
            index = Number(select.dataset.choiceIndex);
          if (s.busy || s.applied?.has(step)) return;
          const values = [...(s.answers?.[step]?.[id] ?? [])];
          while (values.length <= index) values.push("");
          values[index] = select.value;
          s.answers = {
            ...s.answers,
            [step]: { ...(s.answers?.[step] ?? {}), [id]: values },
          };
          s.error = "";
          this.#save();
          if (step === "calling") return this.render();
          this.#refreshChoiceValidation();
        }),
      );
      el.querySelectorAll("input[type=search]").forEach((input) => {
        const book = el.querySelector("[data-book-filter]");
        const filter = () => {
          const term = input.value.trim().toLowerCase();
          const step = this.state.step;
          el.querySelectorAll(`[data-card="${step}"]`).forEach((card) => {
            card.hidden =
              !card.dataset.name.toLowerCase().includes(term) ||
              (!!book?.value && card.dataset.book !== book.value);
          });
        };
        input.addEventListener("input", this.#debounce(filter, 120));
        book?.addEventListener("change", filter);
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
        select.addEventListener("change", async () => {
          if (this.state.busy) return;
          const key = select.dataset.gear;
          this.state.error = "";
          this.state.gearSel = {
            ...this.state.gearSel,
            [key]: select.value,
          };
          await this.#prepareGear();
          this.#save();
          await this.render();
          this.element.querySelector(`select[data-gear="${key}"]`)?.focus();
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
      const focus = this.state.focus;
      if (focus) {
        this.state.focus = "";
        const target = el.querySelector(`[data-focus="${focus}"]`);
        target?.focus();
      }
      this.#refreshChoiceValidation();
    }

    // Required-choice gating: every asked advancement group that still lacks
    // a full selection gets a red outline, and Continue stays disabled until
    // nothing is missing. The footer error text stays for legacy paths
    // (equipment, races) that have no grouped selects.
    #refreshChoiceValidation() {
      const s = this.state;
      const el = this.element;
      if (!el || !s) return;
      const asked = [];
      for (const [stepKey, groups] of Object.entries(s.choiceGroups ?? {})) {
        const onStep =
          stepKey === s.step ||
          (s.step === "features" && stepKey.startsWith("feature:"));
        if (!onStep || !Array.isArray(groups)) continue;
        asked.push(...groups.filter((group) => !autoAnswer(group)));
      }
      const missing = new Set(missingGroups(asked, s.answers));
      let incomplete = false;
      for (const field of el.querySelectorAll("[data-choice-group]")) {
        const done = !missing.has(field.dataset.choiceGroup);
        field.classList.toggle("missing-required", !done);
        if (!done) incomplete = true;
      }
      // The subculture skill/tool pickers and the starting-equipment
      // dropdowns are the same kind of required choice as an advancement
      // group: an unfilled select gets the red box and keeps Continue
      // disabled. (Found in the DOM rather than the planner because these
      // pickers are rendered outside the advancement-group pipeline.)
      for (const fields of el.querySelectorAll("[data-subculture-fields]")) {
        const unfilled = [
          ...fields.querySelectorAll("select[data-subculture]"),
        ].some((select) => !select.value);
        fields.classList.toggle("missing-required", unfilled);
        if (unfilled) incomplete = true;
      }
      for (const select of el.querySelectorAll("select[data-gear]")) {
        const unfilled = !select.value;
        select.closest("label")?.classList.toggle("missing-required", unfilled);
        if (unfilled) incomplete = true;
      }
      const next = el.querySelector('footer button[data-action="next"]');
      if (next) {
        next.disabled = incomplete;
        if (incomplete) next.title = "Make every highlighted choice first";
        else next.removeAttribute("title");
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

    // The recovery notice states, once per session, what reconciliation found:
    // grants already on the sheet (never re-applied) and saved choices that
    // can no longer be resolved. Built only when a draft was restored, so a
    // hand-added item can never fabricate a recovery message for a new user.
    #recoveryNotice() {
      const r = this.state.recovery;
      if (!r) return "";
      const applied = r.applied
        .map(
          (a) =>
            `<li><b>${esc(a.label)}</b>${a.name ? `: ${esc(a.name)}` : ""}</li>`,
        )
        .join("");
      const dropped = r.dropped.length
        ? `<p class="error">Saved choices are no longer available: ${esc(r.dropped.join(", "))}. Choose them again.</p>`
        : "";
      return `<section class="card" data-recovery><p class="caps">Continuing this creation</p><p>These are already applied to this character's sheet. The Creator will not apply them again.</p><ul>${applied}</ul>${dropped}<p><button type="button" data-action="dismissRecovery">Continue</button></p></section>`;
    }

    #frame() {
      return `${this.#nav()}<main>${this.#recoveryNotice()}${this.#stepHtml()}</main><aside class="aside">${this.#summary()}</aside>${this.#footer()}`;
    }

    #nav() {
      const s = this.state;
      // The step rail was removed on purpose: free navigation let users jump
      // ahead or re-enter settled steps mid-apply and wedge the flow. The
      // single current step is shown instead; movement is Continue/Back only.
      const index = steps.findIndex(([id]) => id === s.step);
      const label = steps[index]?.[1] ?? "";
      return `<nav><p class="caps">Character Creator</p><p class="current-step">Step ${index + 1} — ${esc(label)}</p><small class="grow"></small><small>Choices apply to ${esc(this.actor.name)} in this world. Nothing is deleted.</small></nav>`;
    }

    #footer() {
      const s = this.state;
      const index = steps.findIndex(([id]) => id === s.step);
      const next = steps[index + 1];
      const back =
        steps[
          index -
            (s.step === "calling" && !branches(s.selected.culture).length
              ? 2
              : 1)
        ];
      const primary =
        s.step === "review"
          ? `<button type="button" class="primary" data-action="finish"><i class="fa-solid fa-check"></i> Finish</button>`
          : next
            ? `<button type="button" class="primary" data-action="next">Continue</button>`
            : "";
      const saveExit =
        s.step === "review"
          ? ""
          : `<button type="button" data-action="saveExit">Save &amp; Exit</button>`;
      return `<footer style="position:sticky;bottom:0;background:#151c1e;border-top:1px solid #39423f;padding:10px 18px;display:flex;gap:10px;grid-column:1/-1">${s.error ? `<p class="error grow">${esc(s.error)}</p>` : '<span class="grow"></span>'}${saveExit}${back ? `<button type="button" data-action="step" data-value="${back[0]}">Back</button>` : ""}${primary}</footer>`;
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
          case "subculture": {
            const s = this.state;
            const parent = s.selected.culture;
            const options = branches(parent);
            if (s.applied.has("culture") || !options.length) {
              const saved = this.actor.flags?.["tomeshare-import"]?.subculture;
              return `<div>${this.#caps("subculture")}<h1>Subculture</h1><p>${saved ? esc(saved.name ?? saved) + " is already on the sheet." : parent || s.applied.has("culture") ? "No subculture choice is needed." : "Choose a heroic culture first."}</p></div>`;
            }
            return this.#browse(
              "subculture",
              "subculture",
              `Open a book to read each heritage’s benefits. Select one for ${parent.name}.`,
              options.map((rule) => ({
                ...parent,
                uuid: rule.id,
                name: rule.name,
                rule,
              })),
            );
          }
          case "culture":
            return this.#browse(
              "culture",
              "race",
              "Your heritage determines which backgrounds are available.",
            );
          case "background": {
            const s = this.state;
            if (s.applied?.has("background"))
              return this.#browse(
                "background",
                "background",
                "Choose a background from your heroic culture.",
              );
            if (s.bgRows === undefined) {
              this.#prepareBackground().then(() => this.render());
              return `<div>${this.#caps("background")}<h1>Background</h1><p class="hint">Checking which backgrounds your culture allows…</p></div>`;
            }
            if (!s.selected.culture)
              return `<div>${this.#caps("background")}<h1>Background</h1><p class="error">Choose a heroic culture first.</p></div>`;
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
          case "patron":
            return this.#patron();
          default:
            return this.#review();
        }
      } catch (e) {
        return `<div><h2>Problem</h2><p class="error">${esc(e.message)}</p></div>`;
      }
    }

    #caps(step, suffix = "") {
      return `<p class="caps">Step ${steps.findIndex((x) => x[0] === step) + 1} of ${steps.length}${suffix}</p>`;
    }

    #bookFilter(rows) {
      const books = new Map();
      for (const row of rows) {
        if (!books.has(row.book))
          books.set(row.book, {
            value: books.size + 1,
            title: this.#sourceLabel(row) || `Unknown source · ${row.name}`,
          });
      }
      const options = [...books.values()]
        .map(
          ({ value, title }) =>
            `<option value="${value}">${esc(title)}</option>`,
        )
        .join("");
      return {
        control:
          books.size < 2
            ? ""
            : `<select data-book-filter aria-label="Filter by book"><option value="">All books</option>${options}</select>`,
        value: (row) => books.get(row.book).value,
      };
    }

    #cardLabel(row) {
      return [
        this.#sourceLabel(row),
        row.duplicate && "Duplicate",
        row.revision && "Revision",
      ]
        .filter(Boolean)
        .join(" · ");
    }

    #invalidateChoices(step) {
      const s = this.state;
      for (const key of [step, ...(dependents[step] ?? [])]) {
        if (s.answers) delete s.answers[key];
        if (s.choiceGroups) delete s.choiceGroups[key];
      }
    }

    async #prepareChoices(step) {
      const s = this.state;
      if (!["culture", "calling", "background"].includes(step)) return [];
      let row = s.selected?.[step];
      if (!row || s.applied?.has(step)) {
        s.choiceGroups[step] = [];
        return [];
      }
      if (
        step === "culture" &&
        branches(row).length &&
        !validBranch(row, s.subculture)
      ) {
        s.choiceGroups[step] = [];
        return [];
      }
      try {
        const pack = game.packs.get(row.collection);
        const doc = await pack?.getDocument(row.id);
        if (!doc) throw Error(`Unable to load the ${step} source.`);
        const data = doc.toObject();
        if (step === "culture" && data.name) {
          row = { ...row, name: data.name };
          s.selected = { ...s.selected, culture: row };
        }
        if (step === "culture") {
          data.flags ??= {};
          data.flags["tomeshare-import"] = {
            ...data.flags["tomeshare-import"],
            creatorCulture: true,
          };
          prepareBranch(data, { ...row, name: data.name }, s.subculture);
        }
        // Older imported packs carry no class skill-selection node: the apply
        // path (applyChoice → reconcileSkills) synthesizes it at embed time.
        // Plan against the same reconciled data so the synthesized choice is
        // asked here and answered by the time the silent apply needs it;
        // demanding it silently failed the commit
        // ("Missing choices for tsCreatorSkills1: expected 2, received 0").
        reconcileSkills(data);
        const groups =
          step === "culture"
            ? await planChoices(this.actor, [{ step, row, data }])
            : (await planBackground(this.actor, row, data)).map((group) => ({
                ...group,
                step,
              }));
        s.choiceGroups[step] = groups;
        const ids = new Set(groups.map((group) => group.id));
        const current = { ...s.answers?.[step] };
        // Subculture-covered choices are answered from the subculture pick;
        // the native node still requires the answer at apply time.
        for (const group of groups) {
          const answer = autoAnswer(group);
          if (answer) current[group.id] = answer;
        }
        s.answers = {
          ...s.answers,
          [step]: Object.fromEntries(
            Object.entries(current).filter(([id]) => ids.has(id)),
          ),
        };
        return groups;
      } catch (error) {
        s.choiceGroups[step] = [];
        s.error = error.message;
        return [];
      }
    }

    #choiceHtml(step) {
      const s = this.state;
      // A Patron is a single flat feat: it has no advancement groups, so a
      // selected patron card must not even show the planning placeholder.
      if (step === "patron") return "";
      if (
        (!step.startsWith("feature:") && !s.selected?.[step]) ||
        s.applied?.has(step)
      )
        return "";
      const groups = s.choiceGroups?.[step];
      if (groups === null) return "";
      if (!groups)
        return `<section class="card"><p class="hint">Checking advancement choices…</p></section>`;
      const asked = groups.filter((group) => !autoAnswer(group));
      if (!asked.length) return "";
      const fields = asked
        .map((group) => {
          const chosen = s.answers?.[step]?.[group.id] ?? [];
          const controls = Array.from({ length: group.count }, (_, index) => {
            const value = chosen[index] ?? "";
            const options = (group.options ?? [])
              .filter(
                ({ value: candidate }) =>
                  group.__kind === "asi" ||
                  candidate === value ||
                  !chosen.includes(candidate),
              )
              .map(
                (option) =>
                  `<option value="${esc(option.value)}" ${value === option.value ? "selected" : ""}>${esc(option.label)}${option.text ? ` — ${esc(option.text)}` : ""}</option>`,
              )
              .join("");
            return `<label>${esc(group.label)}${group.count > 1 ? ` ${index + 1}` : ""}<select data-choice-step="${esc(step)}" data-choice-id="${esc(group.id)}" data-choice-index="${index}"><option value="">Choose…</option>${options}</select></label>`;
          }).join("");
          return `<div class="pair" data-choice-group="${esc(`${step}:${group.id}`)}">${controls}</div>`;
        })
        .join("");
      return `<section class="card choice-choices"><h3>Advancement choices</h3><p class="hint">These choices are applied automatically to the character sheet.</p>${fields}</section>`;
    }

    #browse(step, type, hint, provided) {
      const s = this.state;
      const label = steps.find((x) => x[0] === step)[1];
      // Applied choices are locked: the Creator never re-specces the sheet.
      if (s.applied?.has(step)) {
        const extra =
          step === "calling" && !this.actor.items.some(isElfLord)
            ? s.rows
                .filter((r) => isElfLord(r) && !r.blocked)
                .map(
                  (r) =>
                    `<button type="button" data-action="addCalling" data-uuid="${esc(r.uuid)}">Add ${esc(r.name)} · ${esc(this.#sourceLabel(r))}</button>`,
                )
                .join("")
            : "";
        return `<div>${this.#caps(step)}<h1>${esc(label)}</h1><p><b>${esc(s.selected[step]?.name ?? "Your " + label.toLowerCase())}</b> is already on the sheet and cannot be changed from the Creator. Edit it directly on the character sheet if it must change.</p>${extra}</div>`;
      }
      const taken = (row) =>
        this.actor.items.some(
          (i) =>
            i.flags?.tomeshare?.entryId === row.entry ||
            i._stats?.compendiumSource === row.uuid ||
            (i.type === row.type &&
              (i.name?.trim().toLowerCase() === row.name.trim().toLowerCase() ||
                (!isElfLord(row) &&
                  ["class", "race", "background"].includes(row.type)))),
        );
      const rows =
        provided ??
        s.rows.filter((r) => r.type === type && !r.blocked && !taken(r));
      const filter = this.#bookFilter(rows);
      const cards = rows
        .map((r) => {
          const dkey = r.rule
            ? `subculture:${r.rule.id}:${s.selected.culture.uuid}`
            : `${step}:${r.uuid}`;
          const feature = step === "features";
          const group = feature
            ? s.featureGroups.get(r.uuid) === "class"
              ? "Calling"
              : "Culture"
            : "";
          const src = [group, this.#cardLabel(r)].filter(Boolean).join(" · ");
          const picked = r.rule
            ? s.subculture?.id === r.rule.id
            : feature
              ? s.featurePicks.includes(r.uuid)
              : s.selected[step]?.uuid === r.uuid;
          const name = esc(r.name);
          const controls = !picked
            ? ""
            : r.rule
              ? branchHtml(r.rule, s.subculture)
              : this.#choiceHtml(feature ? `feature:${r.id}` : step);
          return `<div data-card="${step}" data-name="${name}" data-book="${filter.value(r)}">${controls}<article class="card compact${picked ? " picked" : ""}">
              <details data-doc="${esc(dkey)}"${s.openDocs.has(dkey) ? " open" : ""}><summary data-action="reviewDoc"><i class="fa-solid fa-book-open" aria-hidden="true" title="Read entry"></i><b>${name}</b>${src ? `<small>${esc(src)}</small>` : ""}</summary><div class="doc-body">${s.docs[dkey] ?? '<p class="hint">Loading…</p>'}</div></details>
              <button type="button" class="pick" data-action="${feature ? "addFeat" : "select"}" data-step="${step}" data-uuid="${esc(r.uuid)}" aria-pressed="${picked}" aria-label="${picked ? "Unselect" : "Select"} ${name}">${picked ? "✓" : '<span class="pick-outline" aria-hidden="true"></span>'}</button></article></div>`;
        })
        .join("");
      return `<div>${this.#caps(step)}<h1>${esc(label)}</h1><p>${esc(hint)}</p>${filter.control}<input type="search" placeholder="Filter…" aria-label="Filter ${esc(step)}"><div data-focus="${step}"></div>${cards || `<p class="hint">No imported ${type} options are available. Ask your GM to share the Items compendium.</p>`}</div>`;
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

    #patron() {
      const s = this.state;

      const list = patrons(s.rows ?? []);
      if (!list.length)
        return `<div>${this.#caps("patron", " (optional)")}<h1>Patron</h1><p>A Patron is a great figure who may aid your Company when you undertake a Meet Patron fellowship activity. None are available from the shared books yet.</p><p class="hint">Nothing is needed here — continue when ready.</p></div>`;
      return this.#browse(
        "patron",
        "feat",
        "Optional. Open a book to read a patron’s benefits. Your choice is added at Finish.",
        list,
      );
    }

    // Rows carry the machine bundleId for matching; the UI shows the human
    // book title recorded at import. An unresolved opaque id renders nothing
    // rather than a hash.
    #sourceLabel(row) {
      const id = String(row?.book ?? "");
      if (!id) return "";
      const opaque = /^[0-9a-f]{12,}$/i.test(id);
      if (!opaque) return row.bookTitle || id;
      try {
        const titles = game.settings.get("tomeshare-import", "bundles");
        const title = titles && titles[id];
        if (typeof title === "string" && title.trim() && title.trim() !== id)
          return title.trim();
      } catch {
        // Players may not have a readable title registry.
      }
      return row.bookTitle ?? "";
    }

    #abilities() {
      const s = this.state;
      const heading = `${this.#caps("abilities")}<h1>Ability Scores</h1>`;
      if (s.scoresApplied)
        return `<div>${heading}<p>Ability scores are on the sheet and cannot change here.</p></div>`;
      s.scores ??= initialScores(this.actor);
      const model = scoreModel(this.actor, s.scores);
      return `<div>${heading}<p>Assign a score to each ability. Clear a selection to free its score.</p>${model.html}</div>`;
    }

    #features() {
      const s = this.state;
      if (!s.committed)
        return `<div>${this.#caps("features")}<h1>Features</h1><p>Your ability scores, culture, calling, and background are written to the sheet, in that order, when you press Continue. Applying them opens any remaining advancement prompts once each.</p>${this.#planList()}<p class="hint">Nothing is applied until you press Continue.</p></div>`;
      if (!s.featuresLoaded)
        return `<div>${this.#caps("features")}<h1>Features</h1><p class="error">Could not load feature choices. Reopen the Creator to retry.</p></div>`;
      if (!s.feats.length)
        return `<div>${this.#caps("features")}<h1>Features</h1><p class="hint">No additional level-one feature choices remain.</p></div>`;
      return this.#browse(
        "features",
        "feat",
        "Select one per available group. You can change your picks until you continue.",
        s.feats,
      );
    }

    #planList() {
      const s = this.state;
      const line = (label, value, applied) =>
        `<div class="line"><label>${label}</label><span>${esc(value ?? "—")}${applied ? ' <b class="ok">(applied)</b>' : ""}</span></div>`;
      return `<section class="card">${line("Ability method", s.scores?.method, s.applied?.has("abilities"))}${line("Heroic Culture", s.selected.culture?.name, s.applied?.has("culture"))}${line("Calling", s.selected.calling?.name, s.applied?.has("calling"))}${line("Background", s.selected.background?.name, s.applied?.has("background"))}</section>`;
    }

    #equipment() {
      const s = this.state;
      if (!s.gearHtml)
        return `<div>${this.#caps("equipment")}<h1>Starting Equipment</h1><p class="hint">Loading…</p></div>`;
      return `<div>${this.#caps("equipment")}<h1>Starting Equipment</h1><p>Choose a kit, then pick each weapon or tool it calls for. Equipment is added at Finish.</p>${s.gearHtml}</div>`;
    }

    #identity() {
      const s = this.state;
      return `<div>${this.#caps("identity", " (optional)")}<h1>Identity</h1><p>Name, portraits, and notes. Everything here is optional and can be edited later from the sheet.</p><div class="pair">${identityHtml(this.actor, s.identity, patrons(s.rows ?? []))}</div></div>`;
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
        ? `<div class="line"><label>Apply</label><span>automatic after Background</span></div>`
        : "";
      const done =
        (s.applied?.size ?? 0) +
        (s.scoresApplied && !s.applied?.has("abilities") ? 1 : 0);
      const lastKey = ["background", "calling", "culture"].find(
        (k) => s.selected[k],
      );
      const lastPick = lastKey
        ? `${steps.find((x) => x[0] === lastKey)[1]} — ${s.selected[lastKey].name}`
        : "not yet";
      return `<div class="land"><svg viewBox="0 0 80 30" preserveAspectRatio="none" aria-hidden="true"><path d="M0 22 L14 12 L24 18 L38 6 L52 16 L64 9 L80 20 V30 H0 Z" fill="#1c3931"/><path d="M0 26 L20 18 L36 24 L54 15 L80 25 V30 H0 Z" fill="#101516"/></svg></div><img class="token" src="${esc(this.actor.img)}" alt=""><h2 class="name">${esc(this.actor.name)}</h2><div class="stats">${cells}</div><div class="vitals"><div><small>HP</small><b>${hp?.value ?? "—"} / ${hp?.max ?? "—"}</b></div><div><small>AC</small><b>${esc(this.actor.system?.attributes?.ac?.value ?? "—")}</b></div></div>${item("class", "Calling")}${item("race", "Culture")}${branch(s.selected.culture, s.subculture) ? `<div class="line"><label>Subculture</label><span>${esc(branch(s.selected.culture, s.subculture).name)}</span></div>` : ""}${item("background", "Background")}${feats}<div class="line"><label>Progress</label><span>${done} of 5 core applied</span></div><div class="line"><label>Last pick</label><span>${esc(lastPick)}</span></div>${s.gearSummary ? `<div class="line"><label>Gear (at finish)</label><span>${esc(s.gearSummary)}</span></div>` : ""}${pending}<div class="line"><label>Draft</label><span>${Object.keys(s.selected).length ? "saved locally" : "empty"}</span></div>`;
    }

    #review() {
      const s = this.state;
      const line = (label, value) =>
        `<div class="line"><label>${label}</label><span>${esc(value)}</span></div>`;
      const typeLabel = (type) =>
        String(type ?? "").replace(/^./u, (c) => c.toUpperCase());
      const added = [...this.actor.items]
        .filter(
          (i) => i.flags?.tomeshare?.entryId || i._stats?.compendiumSource,
        )
        .map((i) => line(typeLabel(i.type), i.name))
        .join("");
      const patron =
        s.selected.patron?.name ??
        s.rows?.find((r) => r.uuid === this.actor.flags?.tomeshare?.patron)
          ?.name ??
        "none";
      return `<div>${this.#caps("review")}<h1>Review</h1><section class="card"><h3>On the sheet</h3>${added || line("Items", "none yet")}</section><section class="card"><h3>Awaiting Finish</h3>${line("Equipment", s.gearSummary || "none staged")}${line("Identity", Object.keys(s.identity).length ? "staged edits" : "no changes")}${line("Patron", patron)}</section><p>Finishing applies the staged equipment, identity, and patron link only. Choices already on the sheet are never rewritten.</p></div>`;
    }

    /* ---------------------------------------------------------- actions */

    static async #onStep(event, target) {
      const s = this.state;
      s.error = "";
      s.focus = "";
      if (s.busy) return;
      const dest =
        target.dataset.action === "next"
          ? STEP_IDS[STEP_IDS.indexOf(s.step) + 1]
          : target.dataset.value;
      if (
        s.step === "equipment" &&
        !s.gearComplete &&
        STEP_IDS.indexOf(dest) > STEP_IDS.indexOf("equipment")
      ) {
        s.error = missingNotice("equipment");
        await this.render();
        this.element.querySelector("select[data-gear]:invalid")?.focus();
        return;
      }
      // The Features step applies everything on Continue — the Apply button
      // is gone, so there is no back-and-forth with the sheet. On failure
      // the footer states what is still needed and the step stays put.
      if (
        target.dataset.action === "next" &&
        s.step === "features" &&
        !s.committed
      ) {
        await this.#commitCore();
        if (!s.committed || !s.featuresLoaded || s.feats?.length) return;
        s.step = "equipment";
        await this.#prepareGear();
        this.#save();
        await this.render();
        return;
      }
      if (
        s.featurePicks.length &&
        STEP_IDS.indexOf(dest) > STEP_IDS.indexOf("features")
      ) {
        if (!(await this.#applyFeatures())) {
          s.step = "features";
          await this.render();
          return;
        }
      }
      if (target.dataset.action === "next") {
        if (["culture", "calling", "background"].includes(s.step)) {
          await this.#prepareChoices(s.step);
          const choiceError = validateChoices(
            s.choiceGroups?.[s.step] ?? [],
            s.answers,
          );
          if (choiceError) {
            s.error = choiceError;
            await this.render();
            return;
          }
        }
        // Required picks are validated before any forward move.
        if (!stepComplete(s.step, s)) {
          s.error = missingNotice(s.step);
          await this.render();
          return;
        }
        const index = steps.findIndex(([id]) => id === s.step);
        const next = steps[index + 1];
        if (!next) return;
        s.step =
          next[0] === "subculture" && !branches(s.selected.culture).length
            ? "calling"
            : next[0];
        if (s.skipped.has(next[0])) s.skipped.delete(next[0]);
      } else {
        s.step = target.dataset.value;
      }
      if (
        ["culture", "calling", "background"].includes(s.step) &&
        s.selected?.[s.step]
      )
        await this.#prepareChoices(s.step);
      // Equipment is computed, not static markup: any route into the step
      // (Back, or a resumed session) must prepare it, not hang on
      // the placeholder. prepareGear bounces uncommitted users to features,
      // where Continue performs the apply.
      if (s.step === "equipment") await this.#prepareGear();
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
      try {
        const model = await gearModel(this.actor, s.rows, context, s.gearSel);
        s.gearHtml = model.html;
        s.gearSummary = model.summary;
        s.gearComplete = model.complete;
        s.gearSel = model.selection;
      } catch (error) {
        s.gearComplete = false;
        s.gearHtml = `<p class="error">${esc(error.message)}</p>`;
        s.gearSummary = "Equipment unavailable";
      }
    }

    // Cheap identity of the sheet plus our own apply progress: anything that
    // changed outside the Creator (or a half-applied batch) invalidates a
    // pending commit.
    #core() {
      const o = { ...this.actor.toObject() };
      // Foundry stamps actor metadata even on draft-only writes. Keep
      // all actual sheet data and embedded item metadata in the guard.
      if (o._stats) {
        o._stats = { ...o._stats };
        delete o._stats.modifiedTime;
        delete o._stats.lastModifiedBy;
        if (!Object.keys(o._stats).length) delete o._stats;
      }
      if (o.flags?.tomeshare) {
        o.flags = { ...o.flags, tomeshare: { ...o.flags.tomeshare } };
        delete o.flags.tomeshare.creatorDraft;
        if (!Object.keys(o.flags.tomeshare).length) delete o.flags.tomeshare;
      }
      o.tsApplied = [
        [...(this.state.applied ?? [])].sort(),
        this.state.scoresApplied,
      ];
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

    async #renderPick(uuid) {
      this.state.openDocs.clear();
      await this.render();
      const card = [...this.element.querySelectorAll(".pick")]
        .find((button) => button.dataset.uuid === uuid)
        ?.closest("[data-card]");
      card?.scrollIntoView({
        block: card.querySelector("select") ? "start" : "nearest",
      });
    }

    static async #onSelect(event, target) {
      const s = this.state;
      const step = target.dataset.step;
      if (s.busy) return;
      if (step === "subculture") {
        const id = target.dataset.uuid;
        if (
          s.step !== step ||
          s.applied.has("culture") ||
          !branch(s.selected.culture, { id })
        )
          return;
        s.subculture = s.subculture?.id === id ? {} : { id };
        s.error = "";
        this.#invalidateChoices("culture");
        await this.#prepareChoices("culture");
        this.#save();
        await this.#renderPick(target.dataset.uuid);
        return;
      }
      if (s.applied?.has(step)) return; // applied choices are locked
      const row = s.rows.find((r) => r.uuid === target.dataset.uuid);
      if (!row) return;
      const clear = s.selected[step]?.uuid === row.uuid;
      if (!["culture", "calling", "background", "patron"].includes(step))
        return;
      // Replacing an upstream choice needs confirmation when later choices
      // would be discarded by it.
      const lost = lostChoices(step, s);
      if (lost.length && !(await this.#confirmChange(lost))) return;
      if (clear) delete s.selected[step];
      else s.selected = { ...s.selected, [step]: row };
      s.error = "";

      for (const { step: key } of lost) {
        delete s.selected[key];
        if (key === "equipment") {
          s.gearSel = {};
          s.gearComplete = false;
          s.gearHtml = undefined;
          s.gearSummary = "";
        }
      }
      if (step === "culture") {
        s.bgRows = undefined;
        s.subculture = {};
      }
      this.#invalidateChoices(step);
      if (["culture", "calling", "background"].includes(step))
        await this.#prepareChoices(step);
      this.#save();
      await this.#renderPick(row.uuid);
    }

    async #confirmChange(lost) {
      const dialog = globalThis.foundry?.applications?.api?.DialogV2;
      if (!dialog?.confirm) return true;
      const list = lost.map((l) => l.label).join(", ");
      try {
        return Boolean(
          await dialog.confirm({
            title: "Change this choice?",
            content: `<p>Changing this choice will discard these later choices: <b>${esc(list)}</b>. Continue?</p>`,
          }),
        );
      } catch {
        return false;
      }
    }

    // "Skip for now" belongs to the optional steps (Identity, Patron): the
    // step is marked skipped and the wizard advances.
    static async #onSkip() {
      const s = this.state;
      s.skipped.add(s.step);
      const index = steps.findIndex(([id]) => id === s.step);
      const next = steps[index + 1];
      if (!next) return;
      s.step = next[0];
      if (s.step === "equipment") await this.#prepareGear();
      this.#save();
      await this.render();
    }

    // The notice is per session: dismissing it does not touch the draft.
    static async #onDismissRecovery() {
      this.state.recovery = null;
      await this.render();
    }

    static async #onReviewDoc(event, target) {
      // Native summary clicks fire before the browser toggles open. Never
      // replace the card here: its descendant disclosures own their toggles.
      const details = target.parentElement;
      const key = details.dataset.doc;
      const s = this.state;
      if (details.open) {
        s.openDocs.delete(key);
        return;
      }
      s.openDocs.add(key);
      if (s.docs[key]) return;
      const row = s.rows.find((r) => key.endsWith(`:${r.uuid}`));
      let html;
      try {
        const doc =
          row && (await game.packs.get(row.collection)?.getDocument(row.id));
        if (key.startsWith("subculture:")) {
          const source = doc?.toObject?.() ?? doc;
          const rule = branch(
            { ...row, name: source?.name ?? row.name },
            { id: key.split(":")[1] },
          );
          if (rule) html = s.docs[key] = doc ? branchLore(doc, rule) : "";
        } else if (doc)
          html = s.docs[key] = await reviewHtml(doc, {
            inline: /^(features|patron):/.test(key),
          });
      } catch (error) {
        console.warn("TomeShare | Unable to load full entry", error);
      }
      const slot = this.element.querySelector(`[data-doc="${key}"] .doc-body`);
      if (slot)
        slot.innerHTML =
          html ?? "<p>Unavailable. Close and reopen to retry.</p>";
    }

    async #score(action, value) {
      const s = this.state;
      if (s.scoresApplied) return;
      try {
        s.scores = await changeScores(this.actor, s.scores, action, value);
        this.#save();
        s.error = "";
      } catch (e) {
        s.error = e.message;
      }
      await this.render();
    }

    async #commitCore() {
      const s = this.state;
      const actor = this.actor;
      if (s.busy) return; // duplicate clicks never double-apply
      s.busy = true;
      s.error = "";
      // A pending debounced draft write must not fire mid-advancement;
      // the commit tail performs the authoritative save.
      clearTimeout(this.#saveTimer);
      this.#saveTimer = undefined;
      try {
        await this.#saving;
        const current = this.#core();
        if (s.snapshot && s.snapshot !== current) {
          s.step = "features";
          const retry = s.conflict === current;
          s.conflict = current;
          const before = JSON.parse(s.snapshot),
            after = JSON.parse(current);
          const fields = [
            ...new Set([...Object.keys(before), ...Object.keys(after)]),
          ].filter(
            (key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]),
          );
          const notice =
            "The sheet changed outside the Creator. Review the changes before applying the remaining choices.";
          if (!retry) throw Error(notice);
          const accepted =
            await globalThis.foundry?.applications?.api?.DialogV2?.confirm?.({
              title: "Continue with the updated sheet?",
              content: `<p>Changed sections: ${esc(fields.join(", "))}.</p><p>Keep the current sheet and apply remaining choices? ${s.scoresApplied ? "Applied scores will not be rewritten." : "The selected ability scores will replace current scores."}</p>`,
            });
          if (!accepted || current !== this.#core()) throw Error(notice);
        }
        s.conflict = undefined;
        s.snapshot = current;
        // The sheet is the authority on what already completed: an item the
        // user added by other means while we were open (drag-drop, another
        // module) is applied, never re-granted. The score step is not
        // inferred here — this session knows whether it wrote scores itself.
        reconcileApplied(s, actor, { inferScores: false });
        const need = ["culture", "calling", "background"].filter(
          (k) => !s.applied?.has(k) && !s.selected[k],
        );
        if (
          !s.applied?.has("culture") &&
          !validBranch(s.selected.culture, s.subculture)
        )
          need.push("subculture and its proficiencies");
        if (!stepComplete("abilities", s)) need.push("ability scores");
        if (need.length) throw Error(`Still needed: ${need.join(", ")}.`);
        // The apply order is fixed by the approved flow: scores come before
        // any class, so numeric HP is never derived from a half-built sheet.
        for (const step of applyOrder) {
          if (step === "abilities") {
            if (!s.scoresApplied) {
              await applyScores(actor, s.scores ?? initialScores(actor));
              s.scoresApplied = true;
              s.applied = new Set([...(s.applied ?? []), "abilities"]);
              s.snapshot = this.#core();
            }
            continue;
          }
          if (s.applied?.has(step)) {
            if (step === "culture") {
              const race = this.#sourceDocs().culture;
              if (race?.flags?.["tomeshare-import"]?.creatorCulture)
                await finishCulture(actor, race);
              s.snapshot = this.#core();
            }
            continue;
          }
          await this.#prepareChoices(step);
          const choiceError = validateChoices(
            s.choiceGroups?.[step] ?? [],
            s.answers,
          );
          if (choiceError) {
            s.step = step;
            throw Error(choiceError);
          }
          const row = s.selected[step];
          let ok;
          try {
            ok = await applyChoice(
              actor,
              row,
              step === "culture" ? s.subculture : undefined,
              s.answers?.[step] ?? {},
            );
          } finally {
            // A native batch can land before its follow-up grants fail.
            // Resume only a matching source; never create it twice.
            if (
              !ok &&
              this.#sourceDocs()[step]?.flags?.tomeshare?.entryId ===
                row.entry &&
              row.entry
            ) {
              s.applied.add(step);
              s.snapshot = this.#core();
            }
          }
          if (!ok)
            throw Error(
              `The ${step} advancement was left open. Complete it, then apply again.`,
            );
          s.applied = new Set([...(s.applied ?? []), step]);
          s.snapshot = this.#core();
        }
        s.committed = true;
        const calling = actor.items.find((i) => i.type === "class");
        await syncVitals(actor, calling);
        await stylesStep(actor);
        await this.#refreshFeatures();
        this.#save();
      } catch (e) {
        console.warn("TomeShare | Creator commit failed", e);
        s.error = e.message;
      } finally {
        s.busy = false;
      }
      await this.render();
    }

    async #planFeature(row) {
      const step = `feature:${row.id}`;
      const doc = await game.packs.get(row.collection)?.getDocument(row.id);
      if (!doc) throw Error(`Unable to load ${row.name}.`);
      const data = doc.toObject();
      const hasBonus = Object.values(data.system.advancement ?? {}).some(
        (node) => node.type === "AbilityScoreImprovement",
      );
      // An empty plan means fixed bonuses only. Leave unrelated feature flows native.
      this.state.choiceGroups[step] = hasBonus
        ? (await planBackground(this.actor, row, data)).map((group) => ({
            ...group,
            step,
          }))
        : null;
    }

    async #refreshFeatures() {
      const s = this.state;
      try {
        s.featuresLoaded = false;
        s.featureGroups.clear();
        s.feats = await featureRows(
          s.rows,
          this.#sourceDocs(),
          s.featureGroups,
        );
        const groups = new Set();
        s.featurePicks = s.featurePicks.filter((uuid) => {
          const group = s.featureGroups.get(uuid);
          if (
            !group ||
            groups.has(group) ||
            !s.feats.some((r) => r.uuid === uuid)
          )
            return false;
          groups.add(group);
          return true;
        });
        for (const uuid of s.featurePicks)
          await this.#planFeature(s.feats.find((row) => row.uuid === uuid));
        s.featuresLoaded = true;
      } catch {
        s.feats = [];
      }
    }

    static async #onAddCalling(event, target) {
      const s = this.state;
      if (s.busy || !s.applied?.has("calling")) return;
      const row = s.rows.find((r) => r.uuid === target.dataset.uuid);
      if (!row || !isElfLord(row) || row.blocked) return;
      s.busy = true;
      try {
        // Add, never replace, the existing calling. applyChoice checks the
        // live level, culture, ownership and source again before advancing.
        if (await applyChoice(this.actor, row)) {
          s.rows = await catalog(this.actor);
          s.error = "";
        }
      } catch (e) {
        s.error = e.message;
      } finally {
        s.busy = false;
        await this.render();
      }
    }

    static async #onAddFeat(event, target) {
      const s = this.state,
        uuid = target.dataset.uuid,
        group = s.featureGroups.get(uuid);
      if (s.busy || !s.committed || !group) return;
      const clear = s.featurePicks.includes(uuid);
      if (!clear) {
        s.busy = true;
        try {
          await this.#planFeature(s.feats.find((row) => row.uuid === uuid));
        } catch (error) {
          s.error = error.message;
          return this.render();
        } finally {
          s.busy = false;
        }
      }
      s.featurePicks = s.featurePicks.filter(
        (id) => s.featureGroups.get(id) !== group,
      );
      if (!clear) s.featurePicks.push(uuid);
      s.error = "";
      this.#save();
      await this.#renderPick(uuid);
    }
    async #applyFeatures() {
      const s = this.state;
      s.busy = true;
      clearTimeout(this.#saveTimer);
      try {
        await this.#saving;
        await this.#refreshFeatures();
        if (!s.featuresLoaded) throw Error("Could not verify feature choices.");
        const picks = s.featurePicks.map((uuid) =>
          s.feats.find((row) => row.uuid === uuid),
        );
        for (const row of picks) {
          const groups = s.choiceGroups[`feature:${row.id}`];
          if (groups && validateChoices(groups, s.answers))
            throw Error(
              `Complete ${groups.map((g) => g.label).join(", ")} for ${row.name}.`,
            );
        }
        for (const { uuid } of picks) {
          const row = s.feats.find((r) => r.uuid === uuid);
          const key = `feature:${row?.id}`;
          const answers = s.choiceGroups[key]
            ? (s.answers[key] ?? {})
            : undefined;
          if (!row || !(await applyChoice(this.actor, row, undefined, answers)))
            throw Error(
              "Feature not applied. Review your choices and try again.",
            );
          await this.#refreshFeatures();
          await stylesStep(this.actor);
          if (!s.featuresLoaded || s.featurePicks.includes(uuid))
            throw Error(
              "Could not verify the applied feature. Reopen the Creator.",
            );
        }
        return true;
      } catch (e) {
        s.error = e.message;
        return false;
      } finally {
        s.busy = false;
        this.#save();
      }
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
      if (s.busy) return; // duplicate clicks never double-finish
      s.busy = true;
      s.error = "";
      target.disabled = true;
      try {
        if (!s.committed) throw Error("Apply your core choices first.");
        const context = this.#sourceDocs();
        clearTimeout(this.#saveTimer);
        await this.#saving;
        if (context.culture || context.background || context.calling) {
          await this.#prepareGear();
          if (!s.gearComplete) {
            s.step = "equipment";
            throw Error("Choose all starting equipment before finishing.");
          }
          await applyGear(actor, s.rows, context, s.gearSel);
        }
        // A patron picked at the Patron step is written through the same
        // validator identity fields use; untouched drafts leave the flag as is.
        // The patron's printed entry is granted once at this moment, never at
        // selection time (user decision: grant at Finish).
        if (s.selected.patron) await applyPatronGrant(actor, s.selected.patron);
        const identity = { ...s.identity };
        if (s.selected.patron) identity.patron = s.selected.patron.uuid;
        const patch = {
          ...identityPatch(actor, identity, patrons(s.rows ?? [])),
          ...sheetDetailsPatch(actor, {
            ...context,
            culture:
              (s.rows ?? []).find((r) => r.uuid === s.selected.culture?.uuid)
                ?.data ?? context.culture,
          }),
        };
        if (Object.keys(patch).length) await actor.update(patch);
        await stylesStep(actor);
        // Success clears the saved draft; it must never resume again.
        s.finished = true;
        clearTimeout(this.#saveTimer);
        await clearDraft(actor);
        ui.notifications.info(`${actor.name} is ready.`);
        states.delete(actor);
        apps.delete(actor);
        await this.close();
      } catch (e) {
        s.error = e.message;
        target.disabled = false;
        await this.render();
      } finally {
        s.busy = false;
      }
    }

    static async #onSaveExit(event, target) {
      const s = this.state;
      if (s.busy) return;
      target.disabled = true;
      const ok = await this.#flush();
      if (!ok) {
        s.error =
          "Could not save this session. Fix the problem, then choose Save & Exit again.";
        target.disabled = false;
        await this.render();
        return;
      }
      s.finished = true;
      await this.close();
    }

    // Autosave: only source choices, scores, and selections are stored — the
    // draft never serializes sheet state, so a reload validates against the
    // catalog instead of trusting a stale snapshot.
    #save() {
      const s = this.state;
      if (!s || s.finished) return;
      clearTimeout(this.#saveTimer);
      this.#saveTimer = setTimeout(() => {
        this.#saving = this.#saving
          .then(() =>
            persistDraft(
              this.actor,
              serializeDraft(
                s,
                draftScope(this.actor, CreatorWorkspaceApp.#scope()),
              ),
            ),
          )
          .catch(() => false);
      }, 800);
    }

    // Flushing on Save & Exit or close must not wait for the debounce timer.
    async #flush() {
      clearTimeout(this.#saveTimer);
      this.#saveTimer = undefined;
      const s = this.state;
      if (!s || s.finished) return true;
      await this.#saving;
      return persistDraft(
        this.actor,
        serializeDraft(s, draftScope(this.actor, CreatorWorkspaceApp.#scope())),
      );
    }
  }

  CreatorWorkspace = CreatorWorkspaceApp;
  return CreatorWorkspace;
}

export async function openCreatorWorkspace(actor) {
  return workspaceClass().open(actor);
}
