// Canonical JSON: object order is immaterial, array order matters.
export async function digest(value) {
  const json = JSON.stringify(value, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]]),
        )
      : v,
  );
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(json),
  );
  return Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
export function snapshot(doc) {
  const data = doc.toObject();
  delete data._stats;
  const flags = data.flags.tomeshare;
  data.flags = { ...data.flags, tomeshare: { ...flags, baselineHash: null } };
  return digest(data);
}
// Foundry appends children without IDs. Never infer a structural merge.
export function bindChildren(doc, delta) {
  const prior = doc.toObject();
  for (const key of ["pages", "items", "results"]) {
    const next = delta[key];
    if (!next) continue;
    const old = prior[key];
    if (!old || old.length !== next.length) return false;
    const seen = new Set();
    const ids = new Set();
    for (const [i, child] of next.entries()) {
      const identity =
        key === "results" ? JSON.stringify(child.range) : child.name;
      if (
        !old[i]?._id ||
        ids.has(old[i]._id) ||
        !identity ||
        seen.has(identity) ||
        identity !==
          (key === "results" ? JSON.stringify(old[i].range) : old[i].name)
      )
        return false;
      seen.add(identity);
      ids.add(old[i]._id);
      child._id = old[i]._id;
    }
  }
  return true;
}
export async function stamp(doc, expected) {
  const flags = doc?.flags?.tomeshare;
  if (
    !flags ||
    flags.entryId !== expected.entryId ||
    flags.contentHash !== expected.contentHash ||
    flags.baselineHash != null
  )
    throw new Error("verification mismatch after write");
  const baselineHash = await snapshot(doc);
  await doc.update({
    flags: { ...doc.flags, tomeshare: { ...flags, baselineHash } },
  });
}
