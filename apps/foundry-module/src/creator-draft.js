// In-memory only. Never persist the actor snapshot or treat a plan as write authority.
const order = [
  "abilities",
  "culture",
  "calling",
  "background",
  "features",
  "equipment",
  "identity",
];
function binding(actor, { world, user }) {
  if (
    !actor?.isOwner ||
    actor.type !== "character" ||
    actor.pack ||
    !actor.uuid ||
    !world ||
    !user
  )
    throw Error("Editable character required");
  return JSON.stringify([world, user, actor.uuid, actor.toObject()]);
}
export function startDraft(actor, scope) {
  return { baseline: binding(actor, scope), choices: {} };
}
export function choose(draft, step, value) {
  if (!order.includes(step)) throw Error("Unknown step");
  const next = structuredClone(draft);
  // Source choices are stable IDs. Preview the result and confirm losses before accepting it.
  if (next.choices[step] !== value) {
    const dependencies = {
      culture: ["background", "features", "equipment"],
      calling: ["features", "equipment"],
      background: ["features", "equipment"],
      features: ["equipment"],
    };
    for (const key of dependencies[step] ?? []) delete next.choices[key];
  }
  next.choices[step] = structuredClone(value);
  return next;
}
export function plan(draft, actor, scope) {
  if (draft.baseline !== binding(actor, scope))
    throw Error("Sheet or session changed");
  return order
    .filter((k) => Object.hasOwn(draft.choices, k))
    .map((k) => [k, structuredClone(draft.choices[k])]);
}
