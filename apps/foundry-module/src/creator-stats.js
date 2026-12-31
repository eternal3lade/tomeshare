const keys = ["str", "dex", "con", "int", "wis", "cha"];
const standard = [15, 14, 13, 12, 10, 8];
function requireOwner(actor) {
  if (
    globalThis.game?.system?.id !== "dnd5e" ||
    actor?.type !== "character" ||
    actor.isOwner !== true ||
    actor.pack ||
    typeof actor.update !== "function"
  )
    throw Error("Character ownership required.");
}
function source(doc) {
  return doc._source?.system ?? doc.system?._source ?? doc.system;
}
function snapshot(actor) {
  requireOwner(actor);
  // The system writes ASI assignments into source scores. Effects, by contrast,
  // are prepared separately and must never be baked into the new base scores.
  const scores = keys.map((k) => source(actor).abilities?.[k]?.value);
  const bonuses = keys.map(() => 0);
  for (const item of actor.items) {
    for (const { type, value } of Object.values(
      source(item)?.advancement ?? {},
    )) {
      if (type !== "AbilityScoreImprovement" || value?.type !== "asi") continue;
      keys.forEach((k, i) => {
        bonuses[i] += value.assignments?.[k] ?? 0;
      });
    }
  }
  if (![...scores, ...bonuses].every(Number.isSafeInteger))
    throw Error("Invalid ability data.");
  return { scores, bonuses };
}
function dialog(content, buttons) {
  return foundry.applications.api.DialogV2.wait({
    window: { title: "TomeShare · Ability scores" },
    position: { width: 520 },
    content,
    buttons: [...buttons, { action: "cancel", label: "Cancel" }],
    rejectClose: false,
  });
}
async function rollScores() {
  const scores = [];
  while (scores.length < keys.length) {
    const { total } = await new Roll("4d6kh3").evaluate();
    if (!Number.isInteger(total) || total < 3 || total > 18)
      throw Error("Invalid ability roll.");
    scores.push(total);
  }
  return scores;
}
async function assign(pool) {
  let slots = keys.map((_, i) => String(i));
  let warning = "";
  while (true) {
    const fields = keys
      .map(
        (key, i) =>
          `<div class="form-group"><label for="ts-${key}">${key.toUpperCase()}</label><select id="ts-${key}" name="${key}">${pool.map((score, j) => `<option value="${j}" ${slots[i] === String(j) ? "selected" : ""}>${score} · #${j + 1}</option>`).join("")}</select></div>`,
      )
      .join("");
    slots = await dialog(
      `<p>Assign each numbered score once. Equal scores have separate numbers.</p>${warning}${fields}`,
      [
        {
          action: "assign",
          label: "Review",
          callback: (_event, button) =>
            keys.map((k) => button.form.elements[k].value),
        },
      ],
    );
    if (!Array.isArray(slots)) return null;
    if (
      slots.length === keys.length &&
      slots.every((s) => typeof s === "string" && /^[0-5]$/.test(s)) &&
      new Set(slots).size === keys.length
    )
      return slots.map((s) => pool[Number(s)]);
    warning =
      '<p role="alert">Duplicate or missing score. Use each number exactly once.</p>';
  }
}
export async function statsStep(actor) {
  const before = snapshot(actor);
  const current = keys
    .map((k, i) => `${k.toUpperCase()} ${before.scores[i]}`)
    .join(" · ");
  const method = await dialog(
    `<p>Current stored scores: ${current}</p><p>Standard array: ${standard.join(", ")}. Or roll four d6 and drop the lowest for each ability.</p>`,
    [
      { action: "keep", label: "Keep current", default: true },
      { action: "standard", label: "Standard array" },
      { action: "roll", label: "Roll 4d6" },
    ],
  );
  requireOwner(actor);
  if (method === "keep") return true;
  if (method !== "standard" && method !== "roll") return false;
  const base = await assign(method === "roll" ? await rollScores() : standard);
  if (!base) return false;
  const next = base.map((v, i) => v + before.bonuses[i]);
  const rows = keys
    .map(
      (k, i) =>
        `<tr><th>${k.toUpperCase()}</th><td>${before.scores[i]}</td><td>${base[i]}</td><td>${before.bonuses[i]}</td><td>${next[i]}</td></tr>`,
    )
    .join("");
  const decision = await dialog(
    `<p>Replace stored scores? Applied ability improvements are retained. Manual adjustments will be replaced.</p><table><thead><tr><th>Ability</th><th>Old</th><th>Base</th><th>ASI</th><th>New</th></tr></thead><tbody>${rows}</tbody></table>`,
    [{ action: "apply", label: "Replace scores" }],
  );
  if (decision !== "apply") return false;
  if (JSON.stringify(before) !== JSON.stringify(snapshot(actor)))
    throw Error("Abilities changed. Restart the stats step.");
  await actor.update(
    Object.fromEntries(
      keys.map((k, i) => [`system.abilities.${k}.value`, next[i]]),
    ),
  );
  return true;
}

const cost = [0, 1, 2, 3, 4, 5, 7, 9];

export function initialScores(actor) {
  requireOwner(actor);
  return {
    method: "standard",
    values: keys.map(() => null),
    pool: null,
  };
}

export function scoresComplete(state) {
  try {
    validateScores(state);
    return true;
  } catch {
    return false;
  }
}
export function scoreModel(actor, state) {
  requireOwner(actor);
  const methods = [
    { id: "standard", label: "Standard array" },
    { id: "roll", label: "Roll dice" },
    { id: "point", label: "Point buy" },
    { id: "manual", label: "Manual" },
  ];
  const activeMethod = state?.method || "standard";
  const tabsHtml = methods
    .map(
      (m) =>
        `<button type="button" data-score="method" data-value="${m.id}" aria-pressed="${activeMethod === m.id}">${m.label}</button>`,
    )
    .join("");

  const values = state?.values ?? initialScores(actor).values;
  const pool = activeMethod === "standard" ? standard : (state?.pool ?? []);
  const remaining = [...pool];
  for (const score of values) {
    const index = remaining.indexOf(score);
    if (index >= 0) remaining.splice(index, 1);
  }
  let noteText = "";
  if (activeMethod === "roll") {
    noteText = `<button type="button" data-score="roll">Roll again</button> 4d6, drop the lowest`;
  } else if (activeMethod === "point") {
    const vals = state?.values || [8, 8, 8, 8, 8, 8];
    const spent = vals.reduce((acc, v) => acc + (cost[v - 8] ?? 0), 0);
    const pointsLeft = 27 - spent;
    noteText = `<b>${pointsLeft} of 27 points left</b> · Unspent points are allowed.`;
  } else if (activeMethod === "manual") {
    noteText = "Set each score from 3 to 18.";
  }

  const names = [
    "Strength",
    "Dexterity",
    "Constitution",
    "Intelligence",
    "Wisdom",
    "Charisma",
  ];
  if (pool.length) {
    const assigned = [...values];
    const chips = pool.map((v) => {
      const i = assigned.indexOf(v);
      if (i < 0) return `<span>${v}</span>`;
      assigned.splice(i, 1);
      return `<s>${v}</s>`;
    });
    noteText += `<div class="score-pool" aria-label="Available scores" aria-live="polite">${chips.join("")}</div>`;
  }

  const rowsHtml = keys
    .map((k, i) => {
      const val = values[i];
      const mod = Math.floor((val - 10) / 2);
      const signedMod = val == null ? "—" : mod >= 0 ? `+${mod}` : `${mod}`;

      let controlHtml = "";
      if (activeMethod === "standard" || activeMethod === "roll") {
        const uniquePool = [...new Set(pool)].sort((a, b) => b - a);
        controlHtml =
          `<select aria-label="${names[i]}" data-score="assign" data-index="${i}">` +
          `<option value="" ${val == null ? "selected" : ""}>—</option>` +
          uniquePool
            .map(
              (v) =>
                `<option value="${v}" ${val === v ? "selected" : remaining.includes(v) ? "" : "disabled"}>${v}</option>`,
            )
            .join("") +
          `</select>`;
      } else if (activeMethod === "point") {
        const allowed = Array.from({ length: 8 }, (_, j) => j + 8);
        const currentSpent = cost[val - 8] ?? 0;
        const totalSpent = values.reduce(
          (acc, v) => acc + (cost[v - 8] ?? 0),
          0,
        );
        const pointsLeft = 27 - totalSpent;
        controlHtml =
          `<select aria-label="${names[i]}" data-score="assign" data-index="${i}">` +
          allowed
            .map((v) => {
              const diff = (cost[v - 8] ?? 0) - currentSpent;
              const disabled = diff > pointsLeft ? "disabled" : "";
              return `<option value="${v}" ${val === v ? "selected" : ""} ${disabled}>${v}</option>`;
            })
            .join("") +
          `</select>`;
      } else if (activeMethod === "manual") {
        const allowed = Array.from({ length: 16 }, (_, j) => j + 3);
        controlHtml =
          `<select aria-label="${names[i]}" data-score="assign" data-index="${i}">` +
          allowed
            .map(
              (v) =>
                `<option value="${v}" ${val === v ? "selected" : ""}>${v}</option>`,
            )
            .join("") +
          `</select>`;
      }

      return `<div class="card ability"><div><h3>${names[i]}</h3></div>${controlHtml}<b>${signedMod}</b></div>`;
    })
    .join("");

  const html = `<div class="tabs">${tabsHtml}</div><div class="note">${noteText}</div>${rowsHtml}`;

  const valid = scoresComplete(state);
  return {
    html,
    valid,
    values,
    locked: false,
  };
}

export async function changeScores(actor, state, action, value) {
  requireOwner(actor);
  const nextState = structuredClone(state || initialScores(actor));
  if (action === "method") {
    const defaults = {
      standard: { values: keys.map(() => null), pool: null },
      roll: { values: keys.map(() => null), pool: [] },
      point: { values: [8, 8, 8, 8, 8, 8], pool: null },
      manual: { values: [10, 10, 10, 10, 10, 10], pool: null },
    };
    if (!defaults[value]) return nextState;
    // Switching methods must not destroy in-progress work: each method's
    // assignment (and a rolled dice pool) is kept per method and restored
    // when the user returns to it.
    const savedBy = { ...(nextState.savedBy ?? {}) };
    if (defaults[nextState.method]) {
      savedBy[nextState.method] = {
        values: nextState.values ?? null,
        pool: Array.isArray(nextState.pool) ? [...nextState.pool] : null,
      };
    }
    const saved = savedBy[value] ?? {};
    nextState.method = value;
    nextState.savedBy = savedBy;
    nextState.values = Array.isArray(saved.values)
      ? [...saved.values]
      : [...defaults[value].values];
    nextState.pool =
      value === "roll"
        ? Array.isArray(saved.pool)
          ? [...saved.pool]
          : []
        : null;
  } else if (action === "roll") {
    const rolled = await rollScores();
    nextState.pool = rolled;
    nextState.values = keys.map(() => null);
  } else if (action === "assign") {
    const { index, value: val } = value;
    const numVal = Number(val);
    const vals = [...(nextState.values || [...standard])];
    if (nextState.method === "standard" || nextState.method === "roll") {
      const pool = nextState.method === "standard" ? standard : nextState.pool;
      if (val === "") vals[index] = null;
      else if (
        vals.filter((v) => v === numVal).length <
        pool.filter((v) => v === numVal).length
      )
        vals[index] = numVal;
    } else {
      vals[index] = numVal;
    }
    nextState.values = vals;
  }
  return nextState;
}

function sameMultiset(a, b) {
  return (
    a.length === b.length &&
    [...a].sort((x, y) => x - y).join() === [...b].sort((x, y) => x - y).join()
  );
}
// The draft is never trusted: a stale or tampered score record must be
// refused, not written to the sheet. Ranges follow the printed methods.
function validateScores(state) {
  const bad = (why) => {
    throw Error(`Ability scores are no longer valid: ${why}. Re-choose them.`);
  };
  const { values, method, pool } = state ?? {};
  if (!Array.isArray(values) || values.length !== keys.length)
    bad("expected six ability values");
  if (!values.every((v) => Number.isSafeInteger(v) && v >= 3 && v <= 18))
    bad("values must be integers from 3 to 18");
  if (method === "standard") {
    if (!sameMultiset(values, standard)) bad("standard array was altered");
  } else if (method === "roll") {
    if (
      !Array.isArray(pool) ||
      pool.length !== keys.length ||
      !sameMultiset(values, pool)
    )
      bad("rolled values do not match the rolled scores");
  } else if (method === "point") {
    if (!values.every((v) => v >= 8 && v <= 15))
      bad("point buy values must be from 8 to 15");
    const spent = values.reduce((acc, v) => acc + (cost[v - 8] ?? Infinity), 0);
    if (spent > 27) bad("point buy exceeds 27 points");
  } else if (method !== "manual") bad(`unknown method ${method}`);
}
export async function applyScores(actor, state) {
  requireOwner(actor);
  const next0 = state || initialScores(actor);
  validateScores(next0);
  const before = snapshot(actor);
  const base = next0.values;
  const next = base.map((v, i) => v + before.bonuses[i]);

  if (JSON.stringify(before) !== JSON.stringify(snapshot(actor)))
    throw Error("Abilities changed. Restart the stats step.");

  await actor.update(
    Object.fromEntries(
      keys.map((k, i) => [`system.abilities.${k}.value`, next[i]]),
    ),
  );
  return true;
}

function uninitialized(actor, calling) {
  requireOwner(actor);
  const classes = actor.items.filter((item) => item.type === "class");
  if (
    !calling ||
    calling.parent !== actor ||
    !classes.includes(calling) ||
    calling.isOwner === false ||
    calling.pack
  )
    throw Error("Expected this character's embedded class.");
  const { levels, hd } = calling.system;
  const hp = source(actor).attributes?.hp;
  // Zero means down, not new. Never refill a character or reset spent dice.
  return (
    classes.length === 1 &&
    levels === 1 &&
    actor.system.details?.level === 1 &&
    /^d(?:6|8|10|12)$/.test(hd?.denomination) &&
    hd.spent === 0 &&
    hp?.max === null &&
    hp.value === null
  );
}
export async function syncVitals(actor, calling) {
  // dnd5e 6 derives HD from class levels/hd and HP from the HitPoints
  // advancement, CON and bonuses. A stored hp.max would disable that formula.
  if (!uninitialized(actor, calling)) return;
  const entries = Object.entries(source(calling).advancement ?? {}).filter(
    ([, a]) => a.type === "HitPoints",
  );
  if (entries.length !== 1) return;
  const [[id, adv]] = entries;
  if (!/^[a-zA-Z0-9]+$/.test(id)) return;
  if (adv.value?.[1] === undefined) {
    if (Object.keys(adv.value ?? {}).length) return;
    await calling.update({ [`system.advancement.${id}.value.1`]: "max" });
    if (!uninitialized(actor, calling)) return;
  }
  if (source(calling).advancement?.[id]?.value?.[1] !== "max") return;
  const hp = actor.system.attributes.hp;
  const max = hp.effectiveMax ?? hp.max;
  if (Number.isSafeInteger(max) && max > 0)
    await actor.update({ "system.attributes.hp.value": max });
}
