// Compile one complete import at a time. Store only closed, single-pick
// pools; fixed class grants and descriptive culture traits are not choices.
const key = (value) => value?.trim().toLowerCase();
export function enrichFeatures(entries) {
  const all = Array.from(entries);
  const features = all.filter((e) => e.kind === "feature" && e.id);
  const pools = new Map();
  for (const e of all) {
    let options, kind;
    if (e.kind === "class" && key(e.name) === "scholar") {
      const first = e.progression?.find((p) => p.level === 1)?.cells;
      if (
        Number(first?.["craft-slots"]) !== 1 ||
        !first.features?.split(",").some((s) => key(s) === "crafts")
      )
        continue;
      kind = "class";
      options = features.filter((f) => f.tags?.includes("craft"));
    } else if (
      e.kind === "background" &&
      e.tags?.includes("heroic-culture") &&
      e.body?.some(
        (b) => b.type === "definition" && key(b.term) === "starting virtue",
      )
    ) {
      kind = "race";
      const section = `section:virtues of the ${key(e.name)}`;
      options = features.filter((f) =>
        ["virtue", "cultural", section].every((tag) => f.tags?.includes(tag)),
      );
    }
    if (options?.length)
      pools.set(e.id, {
        kind,
        ids: [...new Set(options.map((f) => f.id))].sort(),
      });
  }
  return pools;
}

function values(collection) {
  return collection?.values
    ? [...collection.values()]
    : Object.values(collection ?? {});
}

// The advancement manager owns an entire choice, even if not yet resolved.
function reserved(doc) {
  const refs = [];
  for (const node of values(doc?.system?.advancement)) {
    const cfg = node.configuration;
    if (node.type === "ItemGrant" && (node.level ?? 0) <= 1)
      refs.push(...values(cfg?.items));
    if (node.type === "ItemChoice" && (cfg?.choices?.[0] || cfg?.choices?.[1]))
      refs.push(...values(cfg.pool));
  }
  return refs.map((ref) => ref.uuid ?? ref);
}

export async function featureRows(rows, { calling, culture, background } = {}) {
  const allowed = new Set();
  const native = new Set([calling, culture, background].flatMap(reserved));
  for (const [doc, type] of [
    [calling, "class"],
    [culture, "race"],
  ]) {
    const flags = doc?.flags?.tomeshare;
    const pool = flags?.creatorFeatures;
    const items = doc?.actor?.items ?? doc?.parent?.items;
    if (
      !items ||
      doc.type !== type ||
      flags?.schemaVersion !== 1 ||
      !flags.bundleId ||
      pool?.kind !== type ||
      !Array.isArray(pool.ids)
    )
      continue;
    const ids = new Set(pool.ids);
    const options = rows.filter(
      (r) => r.type === "feat" && r.book === flags.bundleId && ids.has(r.entry),
    );
    // Hidden or missing entries must not turn a closed choice into a smaller one.
    if (
      new Set(options.map((r) => r.entry)).size !== ids.size ||
      options.some((r) => native.has(r.uuid))
    )
      continue;
    const taken = values(items).some((item) => {
      const source = item.flags?.tomeshare;
      if (source?.bundleId === flags.bundleId && ids.has(source.entryId))
        return true;
      return options.some(
        (r) =>
          item._stats?.compendiumSource === r.uuid ||
          item.flags?.dnd5e?.sourceId === r.uuid ||
          (item.type === "feat" && key(item.name) === key(r.name)),
      );
    });
    if (!taken) for (const row of options) allowed.add(row);
  }
  const seen = new Set();
  return rows.filter((row) => {
    if (!allowed.has(row) || seen.has(row.entry)) return false;
    seen.add(row.entry);
    return true;
  });
}
