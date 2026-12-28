// Native LOTR5e character/group sheet controls (P31). Render-only: writes
// happen solely from user edits, into our own flag scope. Parent calls
// registerLotrSheets() at init only when native mode is active.
// Never adds sha/perm to CONFIG.DND5E.abilities — shadow/scars are persisted
// flags, bridged from legacy system.abilities.sha/perm on read only.

const MODULE = "tomeshare-import";
const HIDE_SPELLS = "lotrHideSpells";

const LABELS = {
  en: {
    title: "Lord of the Rings",
    shadow: "Shadow",
    scars: "Scars",
    subculture: "Subculture",
    miserable: "Miserable",
    anguished: "Anguished",
    livingStandard: "Living Standard",
    shadowpath: "Shadow Path",
    disfeat: "Distinguishing Feature",
    fellowship: "Fellowship",
    patron: "Patron",
    hideSpellsName: "Hide the spells tab on character sheets",
  },
  fr: {
    title: "Le Jeu de Rôle du Seigneur des Anneaux",
    shadow: "Ombre",
    scars: "Séquelle",
    subculture: "Sous-culture",
    miserable: "Mélancolique",
    anguished: "Accablé",
    livingStandard: "Niveau de vie",
    shadowpath: "Part d'ombre",
    disfeat: "Trait distinctif",
    fellowship: "Valeur de Communauté",
    patron: "Garant",
    hideSpellsName:
      "Masquer l'onglet Livre des sorts sur les feuilles de personnage",
  },
};

function t(key) {
  const lang = (globalThis.game?.i18n?.lang ?? "en").slice(0, 2);
  return LABELS[lang]?.[key] ?? LABELS.en[key];
}

// Legacy bridge (read-only): where lotr5e 0.8.0 stored each value.
const FIELDS = {
  shadow: {
    type: "number",
    legacy: (a) =>
      a.system?.abilities?.sha?.value ??
      a._source?.system?.abilities?.sha?.value,
    def: 0,
  },
  scars: {
    type: "number",
    legacy: (a) =>
      a.system?.abilities?.perm?.value ??
      a._source?.system?.abilities?.perm?.value,
    def: 0,
  },
  miserable: {
    type: "checkbox",
    legacy: (a) => a.flags?.lotr5e?.attributes?.miserable,
    def: false,
  },
  anguished: {
    type: "checkbox",
    legacy: (a) => a.flags?.lotr5e?.attributes?.anguished,
    def: false,
  },
  livingStandard: {
    type: "text",
    legacy: (a) => a.flags?.lotr5e?.details?.livingStandard,
    def: "",
  },
  shadowpath: {
    type: "text",
    legacy: (a) => a.flags?.lotr5e?.details?.shadowpath,
    def: "",
  },
  disfeat: {
    type: "text",
    legacy: (a) => a.flags?.lotr5e?.details?.disfeat,
    def: "",
  },
  fellowship: {
    type: "number",
    legacy: (a) => a.flags?.lotr5e?.attributes?.fellowship,
    def: 0,
  },
  patron: {
    type: "text",
    legacy: (a) => a.flags?.lotr5e?.details?.patron?.value,
    def: "",
  },
};

const CHARACTER_KEYS = [
  "shadow",
  "scars",
  "miserable",
  "anguished",
  "livingStandard",
  "shadowpath",
  "disfeat",
];
const GROUP_KEYS = ["fellowship", "patron"];

export function registerLotrSheets() {
  game.settings.register(MODULE, HIDE_SPELLS, {
    name: t("hideSpellsName"),
    scope: "user",
    config: true,
    type: Boolean,
    default: false,
  });
  const renderCharacter = (sheet) =>
    renderSheet(sheet, CHARACTER_KEYS, ["ul.characteristics", "form"]);
  const renderGroup = (sheet) =>
    renderSheet(sheet, GROUP_KEYS, ["header.sheet-header", "form"]);
  Hooks.on("renderCharacterActorSheet", renderCharacter);
  Hooks.on("renderGroupActorSheet", renderGroup);
  // dnd5e 6.x uses ApplicationV2 for both character and group sheets. The
  // legacy hooks above remain for older systems and imported compatibility.
  Hooks.on("renderActorSheetV2", (sheet, element) => {
    const actor =
      sheet?.actor ??
      sheet?.document ??
      sheet?.__app?.actor ??
      element?.actor ??
      element?.document;
    const target = {
      actor,
      element:
        element ??
        sheet?.element ??
        sheet?.form ??
        (sheet?.querySelector ? sheet : undefined),
      form: sheet?.form,
      isEditable: sheet?.isEditable ?? sheet?.__app?.isEditable,
    };
    if (actor?.type === "character") renderCharacter(target);
    else if (actor?.type === "group") renderGroup(target);
  });
}

function el(tag, attrs = {}) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

function currentValue(actor, key) {
  const spec = FIELDS[key];
  const own = actor.flags?.[MODULE]?.[key];
  if (own !== undefined && own !== null) return own;
  const legacy = spec.legacy(actor);
  return legacy ?? spec.def;
}

// dnd5e's ApplicationV2 sheet renders abilities from system data. Keep the
// existing flag-backed fields, but mirror them into the familiar ability row
// so Shadow and Scars are visible alongside STR–CHA without changing schema.
function renderAbilityCards(container, actor, onChange) {
  const row =
    container.querySelector("section.ability-scores .rows .bottom") ??
    container.querySelector(".ability-scores .rows .bottom") ??
    container.querySelector(".ability-scores");
  if (!row) return;
  row
    .querySelectorAll("[data-ts-lotr-ability]")
    .forEach((node) => node.remove());
  const cha = row.querySelector('[data-ability="cha"]');
  if (
    !cha ||
    container.querySelector(
      '.ability-scores [data-ability="sha"], .ability-scores [data-ability="perm"]',
    )
  )
    return;
  const editing = onChange && cha.querySelector(".score input");
  const cards = [];
  for (const [ability, field, abbreviation] of [
    ["sha", "shadow", "SHA"],
    ["perm", "scars", "SCA"],
  ]) {
    const card = el("div", {
      class: "ability-score",
      "data-ability": ability,
      "data-ts-lotr-ability": field,
      title: t(field),
    });
    const label = el("span", { class: "label", "aria-label": t(field) });
    label.textContent = abbreviation;
    const score = el("div", { class: "score" });
    const value = String(currentValue(actor, field));
    if (editing) {
      const input = el("input", {
        type: "text",
        class: "uninput",
        inputmode: "numeric",
        value,
        "aria-label": t(field),
        "data-ts-lotr": field,
        "data-dtype": "Number",
      });
      input.addEventListener("change", onChange);
      score.append(input);
    } else score.textContent = value;
    card.append(label, score);
    cards.push(card);
  }
  cha.after(...cards);
}

function renderSubculture(container, actor) {
  container.querySelector("[data-ts-lotr-subculture]")?.remove();
  const flag = actor.flags?.[MODULE]?.subculture;
  const name = typeof flag === "string" ? flag : flag?.name;
  if (typeof name !== "string" || !name.trim()) return;
  // Native details list Heroic Culture (race) first, then Background.
  const pills = container.querySelector(".pills-lg");
  if (
    !pills ||
    pills.querySelector('.subculture, [data-item-type="subculture"]')
  )
    return;
  const race = pills.querySelector('.pill-lg.race, [data-item-type="race"]');
  const background = pills.querySelector(
    '.pill-lg.background, [data-item-type="background"]',
  );
  if (!race && !background) return;
  const pill = el("div", { class: "pill-lg", "data-ts-lotr-subculture": "1" });
  const stack = el("div", { class: "name name-stacked" });
  const title = el("span", { class: "title" });
  title.textContent = name.trim();
  const subtitle = el("span", { class: "subtitle" });
  subtitle.textContent = t("subculture");
  stack.append(title, subtitle);
  const icon = el("img", {
    class: "gold-icon",
    src: `modules/${MODULE}/assets/icons/subculture.svg`,
    alt: "",
  });
  pill.append(icon, stack);
  if (race) race.after(pill);
  else background.before(pill);
}

function renderSheet(sheet, keys, anchorSelectors) {
  const actor = sheet?.actor;
  if (!actor) return;
  const container = sheet.element ?? sheet.form;
  if (!container?.querySelector) return;
  const owner = actor.isOwner !== false && sheet.isEditable !== false;
  // Persist on user edit only — nothing here writes during render.
  async function onChange(event) {
    const target = event?.target;
    if (!owner || !target?.getAttribute) return;
    const key = target.getAttribute("data-ts-lotr");
    if (!keys.includes(key)) return;
    event.stopPropagation?.();
    const spec = FIELDS[key];
    let value =
      spec.type === "checkbox" ? !!target.checked : String(target.value ?? "");
    if (spec.type === "number") {
      const number = Number(value);
      if (!Number.isFinite(number)) {
        target.value = String(currentValue(actor, key));
        return;
      }
      value = Math.max(0, Math.trunc(number));
      target.value = String(value);
    }
    try {
      await actor.update({ [`flags.${MODULE}.${key}`]: value });
    } catch {
      if (spec.type === "checkbox") target.checked = !!currentValue(actor, key);
      else target.value = String(currentValue(actor, key));
      globalThis.ui?.notifications?.error?.(
        `TomeShare: ${t(key)} could not be saved.`,
      );
    }
  }

  if (keys === CHARACTER_KEYS) {
    renderAbilityCards(container, actor, owner && onChange);
    renderSubculture(container, actor);
  }

  if (keys === CHARACTER_KEYS && game.settings.get(MODULE, HIDE_SPELLS)) {
    for (const tab of container.querySelectorAll('[data-tab="spells"]') ?? [])
      tab.remove();
  }

  container.querySelector("[data-ts-lotr-section]")?.remove(); // rebuild, never duplicate

  const section = el("section", {
    class: "tomeshare-lotr",
    "data-ts-lotr-section": "1",
  });
  const heading = el("h3", { class: "tomeshare-lotr-title" });
  heading.textContent = t("title");
  section.append(heading);

  for (const key of keys) {
    const spec = FIELDS[key];
    const row = el("div", { class: "tomeshare-lotr-field form-group" });
    const label = el("label", {
      class: "roboto-upper",
      for: `ts-lotr-${sheet.id ?? actor.id}-${key}`,
    });
    label.textContent = t(key);
    const attrs = {
      type: spec.type,
      id: `ts-lotr-${sheet.id ?? actor.id}-${key}`,
      // Only the change handler writes. A name would submit all legacy defaults.
      "data-ts-lotr": key,
      placeholder: t(key),
    };
    if (spec.type === "checkbox") {
      attrs["data-dtype"] = "Boolean";
      attrs["aria-pressed"] = String(!!currentValue(actor, key));
    } else {
      attrs["data-dtype"] = spec.type === "number" ? "Number" : "String";
    }
    const input = el("input", attrs);
    const value = currentValue(actor, key);
    if (spec.type === "checkbox") {
      if (value) input.setAttribute("checked", "checked");
    } else {
      input.setAttribute("value", String(value));
    }
    if (!owner) input.setAttribute("disabled", "disabled"); // read-only view for observers
    row.append(label, input);
    section.append(row);
  }

  section.addEventListener("change", onChange);

  let anchor = container;
  for (const sel of anchorSelectors) {
    const found = container.querySelector(sel);
    if (found) {
      anchor = found;
      break;
    }
  }
  anchor.append(section);
}
