import { nativeLotrActive } from "./lotr-mode.js";

const LANGUAGE_ALIASES = {
  westron: "standard:common",
  adunaic: "standard:common",
  khuzdul: "standard:dwarvish",
  quenya: "standard:ancient",
  sindarin: "standard:sindarin",
  "grey-elven": "standard:sindarin",
  dalish: "standard:dalish",
  dalespeak: "standard:vale",
  "woodland-speech": "standard:woodland",
  rohirric: "standard:rohan",
  blackspeech: "exotic:blackspeech",
  "black-speech": "exotic:blackspeech",
};
const normalize = (value) =>
  String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/^(?:or|and)\s+/, "");
const localize = (value) => {
  const raw = String(value ?? "");
  const translated = globalThis.game?.i18n?.localize?.(raw);
  return normalize(translated) || normalize(raw);
};
const add = (keys, key, value) => {
  const name = normalize(value);
  if (!name) return;
  // First registration wins. A book alias is deliberately never allowed to
  // shadow a printed name supplied by the running configuration.
  if (!Object.hasOwn(keys, name)) keys[name] = key;
};

export function collectLanguageKeys() {
  const keys = Object.create(null);
  const visit = (value, path) => {
    if (typeof value === "string") {
      const key = path.join(":");
      add(keys, key, localize(value));
      add(keys, key, value);
      add(keys, key, value.split(".").at(-1));
      add(
        keys,
        key,
        value
          .split(".")
          .at(-1)
          .replace(/^languages/i, ""),
      );
      add(keys, key, path.at(-1));
      return;
    }
    if (!value || typeof value !== "object") return;
    for (const [key, child] of Object.entries(value.children ?? {}))
      visit(child, [...path, key]);
  };
  for (const [key, group] of Object.entries(
    globalThis.CONFIG?.DND5E?.languages ?? {},
  ))
    visit(group, [key]);
  if (!nativeLotrActive()) return keys;
  const live = new Set(Object.values(keys));
  for (const [alias, key] of Object.entries(LANGUAGE_ALIASES))
    if (live.has(key)) add(keys, key, alias);
  return keys;
}
// Keep unrecognised printed names in structured.languages for the Creator's
// free-text fallback. They are not valid Trait advancement identifiers.
export function reconcileLanguages(data) {
  const source = data?.system?.advancement;
  if (!source || !nativeLotrActive()) return data;
  const keys = collectLanguageKeys();
  const resolve = (name) => {
    const path = typeof name === "string" && keys[normalize(name)];
    return path ? `languages:${path}` : null;
  };
  const translate = (id) => {
    if (typeof id !== "string") return id;
    const match = /^languages?:(.+)$/.exec(id);
    if (!match) return id;
    const path = match[1];
    if (path.includes(":"))
      return Object.values(keys).includes(path) ? `languages:${path}` : id;
    return resolve(path) ?? id;
  };
  // Older native imports used the category, item or both as a trait path.
  const translateList = (ids) => {
    const mapped = ids.map((id) =>
      id === "tool:pipe" || id === "tool:pipe:pipes"
        ? "tool:pipes"
        : translate(id),
    );
    return mapped.filter(
      (id, i) => id !== "tool:pipes" || i === mapped.indexOf(id),
    );
  };
  const nodes = structuredClone(source);
  const existing = new Set();
  for (const node of Object.values(nodes)) {
    const config = node?.configuration;
    if (!config || (node.type && node.type !== "Trait")) continue;
    if (Array.isArray(config.grants)) {
      config.grants = translateList(config.grants);
      for (const id of config.grants) existing.add(id);
    }
    if (Array.isArray(config.choices))
      for (const choice of config.choices)
        if (Array.isArray(choice?.pool))
          choice.pool = translateList(choice.pool);
  }
  const flags = data.flags?.tomeshare;
  const names = flags?.structured?.languages ?? flags?.creatorReview?.languages;
  const requested = new Set(
    Array.isArray(names)
      ? names.map(resolve).filter((id) => id && !existing.has(id))
      : [],
  );
  if (requested.size) {
    const id = "tsLotrLanguages1";
    const target = Object.values(nodes).find(
      (n) => n?._id === id && n.type === "Trait",
    );
    if (target) target.configuration.grants.push(...requested);
    else if (!Object.hasOwn(nodes, id)) {
      const node = {
        _id: id,
        type: "Trait",
        level: 0,
        name: "Languages",
        value: {},
        configuration: {
          mode: "default",
          allowReplacements: false,
          grants: [...requested],
          choices: [],
        },
      };
      if (Array.isArray(nodes)) nodes.push(node);
      else nodes[id] = node;
    }
  }
  return { ...data, system: { ...data.system, advancement: nodes } };
}
export { normalize as normalizeLanguage };
