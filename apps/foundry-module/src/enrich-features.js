// Compile one complete import at a time. Store only closed, single-pick
// pools; fixed class grants and descriptive culture traits are not choices.
export const key = (value) => value?.trim().toLowerCase();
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
