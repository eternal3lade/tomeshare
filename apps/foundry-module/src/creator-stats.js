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
