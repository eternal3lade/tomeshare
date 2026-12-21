// Foundry assigns pack document IDs. Resolve only generated advancement UUIDs,
// never user-facing text. Reject missing or ambiguous dependencies before writes.
const prefix = "Compendium.world.TOMESHAREPACK.Item.";
export function visit(data, fn) {
  for (const node of Object.values(data.system?.advancement ?? {})) {
    for (const field of ["items", "pool"]) {
      const list = node.configuration?.[field];
      if (!Array.isArray(list)) continue;
      for (const [i, obj] of list.entries()) {
        const uuid = typeof obj === "string" ? obj : obj?.uuid;
        if (!uuid?.startsWith?.(prefix)) continue;
        const next = fn(uuid.slice(prefix.length));
        if (next) {
          if (typeof obj === "string") list[i] = next;
          else obj.uuid = next;
        }
      }
    }
  }
}
export function prepareGrants(plan, existing, collection) {
  const ids = new Map(),
    targets = new Set(),
    ambiguous = new Set();
  function remember(doc) {
    const key = doc.flags?.tomeshare?.entryId;
    if (doc.type === "feat" && key && doc.id) {
      if (ids.has(key)) ambiguous.add(key);
      ids.set(key, doc.id);
    }
  }
  existing.forEach(remember);
  for (const { data } of plan.create)
    if (data.type === "feat") targets.add(data.flags.tomeshare.entryId);
  for (const { data } of [...plan.create, ...plan.update])
    visit(data, (key) => {
      if (ambiguous.has(key) || (!ids.has(key) && !targets.has(key)))
        throw Error("Unresolved advancement target: " + key);
    });
  plan.create.sort(
    (a, b) => Number(b.data.type === "feat") - Number(a.data.type === "feat"),
  );
  return {
    remember,
    bind(data) {
      visit(data, (key) => {
        if (!ids.has(key) || ambiguous.has(key))
          throw Error("Missing saved advancement target: " + key);
        return `Compendium.${collection}.Item.${ids.get(key)}`;
      });
    },
  };
}
