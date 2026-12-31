// P22 — creator draft persistence. The draft stores only stable source
// choices; the sheet itself is never serialized. Records are scoped to a
// world, a user, and an actor so a shared world can never resume someone
// else's session. Synthetic fixtures only.
import { validBranch } from "./creator-subculture.js";
import { STEP_IDS, dependents } from "./creator-flow.js";

export const DRAFT_KEY = "creatorDraft";
const DRAFT_PATH = "flags.tomeshare." + DRAFT_KEY;
const DRAFT_VERSION = 1;
const corePicks = ["culture", "calling", "background"];
const coreTypes = {
  culture: "race",
  calling: "class",
  background: "background",
};

function plainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
function stringMap(value) {
  const out = {};
  if (!plainObject(value)) return out;
  for (const [step, groups] of Object.entries(value)) {
    if (!plainObject(groups)) continue;
    for (const [id, answer] of Object.entries(groups)) {
      if (Array.isArray(answer))
        (out[step] ??= {})[id] = answer.filter((x) => typeof x === "string");
      else if (typeof answer === "string") (out[step] ??= {})[id] = [answer];
    }
  }
  return out;
}
function stringsOnly(value) {
  if (!plainObject(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => typeof v === "string"),
  );
}
export function draftScope(actor, { world, user }) {
  return { world, user, actor: actor?.uuid ?? null };
}
function sameScope(a, b) {
  return (
    plainObject(a) &&
    ["world", "user", "actor"].every((k) => a[k] === b[k] && a[k] != null)
  );
}

function copyScores(scores) {
  if (
    !plainObject(scores) ||
    !Array.isArray(scores.values) ||
    scores.values.length !== 6 ||
    !scores.values.every((v) => v === null || Number.isSafeInteger(v))
  )
    return null;
  const result = {
    method: String(scores.method ?? "standard"),
    values: [...scores.values],
  };
  if (result.method === "roll") {
    // Earlier drafts stored all six assigned rolls but not the original pool.
    const pool = scores.pool ?? scores.values;
    if (
      !Array.isArray(pool) ||
      pool.length !== 6 ||
      !pool.every((v) => Number.isInteger(v) && v >= 3 && v <= 18)
    )
      return null;
    result.pool = [...pool];
  }
  // Per-method in-progress assignments survive method switches (and drafts).
  const savedBy = {};
  for (const [method, record] of Object.entries(scores.savedBy ?? {})) {
    if (
      !["standard", "roll", "point", "manual"].includes(method) ||
      !plainObject(record) ||
      !Array.isArray(record.values) ||
      record.values.length !== 6 ||
      !record.values.every((v) => v === null || Number.isSafeInteger(v))
    )
      continue;
    const entry = { values: [...record.values] };
    if (
      Array.isArray(record.pool) &&
      record.pool.length === 6 &&
      record.pool.every((v) => Number.isInteger(v) && v >= 3 && v <= 18)
    )
      entry.pool = [...record.pool];
    savedBy[method] = entry;
  }
  if (Object.keys(savedBy).length) result.savedBy = savedBy;
  return result;
}
export function serializeDraft(state, scope) {
  const selected = Object.fromEntries(
    Object.entries(state.selected ?? {})
      .filter(([step, row]) => STEP_IDS.includes(step) && row?.uuid)
      .map(([step, row]) => [step, row.uuid]),
  );
  const scores = copyScores(state.scores);
  return {
    v: DRAFT_VERSION,
    scope,
    step: STEP_IDS.includes(state.step) ? state.step : STEP_IDS[0],
    selected,
    answers: stringMap(state.answers),
    subculture: stringsOnly(state.subculture),
    scores,
    ...(state.scoresApplied === true && { scoresApplied: true }),
    featurePicks: [...(state.featurePicks ?? [])],
    gearSel: stringsOnly(state.gearSel),
    identity: stringsOnly(state.identity),
  };
}

export function restoreDraft(raw, { scope, rows }) {
  if (
    !plainObject(raw) ||
    raw.v !== DRAFT_VERSION ||
    !sameScope(raw.scope, scope)
  )
    return null;
  const selected = {};
  const dropped = [];
  for (const [step, uuid] of Object.entries(stringsOnly(raw.selected))) {
    if (!STEP_IDS.includes(step)) continue;
    const want = coreTypes[step];
    const row = (rows ?? []).find(
      (r) => r.uuid === uuid && (want ? r.type === want : true),
    );
    if (row) selected[step] = row;
    else dropped.push(step);
  }
  for (const step of [...dropped])
    for (const key of dependents[step] ?? [])
      if (delete selected[key]) dropped.push(key);
  if (dropped.length && Object.keys(stringsOnly(raw.gearSel)).length)
    dropped.push("equipment");
  let step = STEP_IDS.includes(raw.step) ? raw.step : STEP_IDS[0];
  const firstMissing = STEP_IDS.find((id) =>
    id === "subculture"
      ? !validBranch(selected.culture, stringsOnly(raw.subculture))
      : corePicks.includes(id) && !selected[id],
  );
  if (firstMissing && STEP_IDS.indexOf(firstMissing) < STEP_IDS.indexOf(step))
    step = firstMissing;
  const scores = copyScores(raw.scores);
  return {
    step,
    selected,
    answers: stringMap(raw.answers),
    subculture: selected.culture ? stringsOnly(raw.subculture) : {},
    scores,
    scoresApplied: raw.scoresApplied === true,
    featurePicks: Array.isArray(raw.featurePicks)
      ? [
          ...new Set(
            raw.featurePicks.filter((id) =>
              rows?.some(
                (r) =>
                  r.uuid === id && r.type === "feat" && !r.patron && !r.blocked,
              ),
            ),
          ),
        ]
      : [],
    gearSel: dropped.length ? {} : stringsOnly(raw.gearSel),
    identity: stringsOnly(raw.identity),
    dropped: [...new Set(dropped)],
  };
}

// The sheet is the authority on what was applied: a batch that succeeded but
// whose acknowledgement was lost must never be re-applied on resume.
// Across a reload any applied core item proves the score step passed (the
// approved order applies scores first), so scoresApplied is inferred. Inside a
// live session the caller knows whether it wrote scores itself and passes
// inferScores: false — an item the user added by hand proves nothing about
// the Creator's own score write.
export function reconcileApplied(state, actor, { inferScores = true } = {}) {
  const items = [...(actor?.items ?? [])];
  const applied = state.applied instanceof Set ? state.applied : new Set();
  state.applied = applied;
  for (const step of corePicks) {
    const row = state.selected?.[step];
    const present = items.some(
      (i) =>
        i?.type === coreTypes[step] &&
        (!row ||
          i.flags?.tomeshare?.entryId === row.entry ||
          i._stats?.compendiumSource === row.uuid ||
          i.flags?.dnd5e?.sourceId === row.uuid ||
          i.name?.trim().toLowerCase() === row.name.trim().toLowerCase()),
    );
    if (present) applied.add(step);
  }
  // Scores are applied before every core item, so any applied item proves the
  // score step is done; respec is not offered.
  if (inferScores && applied.size) state.scoresApplied = true;
  state.committed = ["abilities", ...corePicks].every(
    (step) =>
      applied.has(step) || (step === "abilities" && state.scoresApplied),
  );
  return applied;
}

// A dnd5e advancement dialog snapshots the actor on open and rejects its
// own write ("Sheet changed during advancement") if anything mutates the
// actor before the user confirms — including our draft flag. The live pass
// proved that one debounced draft write during the class advancement dialog
// silently discards the whole advancement, so a draft save defers until no
// advancement manager is on screen.
function advancementOpen() {
  try {
    return Boolean(
      globalThis.document?.querySelector?.(".advancement.manager"),
    );
  } catch {
    return false;
  }
}
async function awaitAdvancementClose(limitMs = 120000) {
  const deadline = Date.now() + limitMs;
  while (advancementOpen() && Date.now() < deadline)
    await new Promise((resolve) => setTimeout(resolve, 300));
}

export async function persistDraft(actor, payload) {
  try {
    await awaitAdvancementClose();
    // Foundry merges nested flags. Omitted picks would otherwise reappear on reload.
    const previous = actor.flags?.tomeshare?.creatorDraft;
    if (payload && previous) {
      payload = { ...payload };
      for (const group of ["selected", "gearSel", "subculture", "answers"]) {
        const cleared = Object.fromEntries(
          Object.keys(stringsOnly(previous[group])).map((key) => [key, null]),
        );
        payload[group] = { ...cleared, ...payload[group] };
      }
    }
    await actor.update({ [DRAFT_PATH]: payload });
    return true;
  } catch {
    return false;
  }
}
export const clearDraft = (actor) => persistDraft(actor, null);
