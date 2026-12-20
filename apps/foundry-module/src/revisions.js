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
// Existing children must survive with their IDs (bind by identity); removing
// or renaming one is ambiguous and protected. Additive children are fine.
export function bindChildren(doc, delta) {
  const prior = doc.toObject();
  for (const key of ["pages", "items", "results"]) {
    const next = delta[key];
    if (!next) continue;
    const old = prior[key] ?? [];
    const identityOf = (child) =>
      key === "results" ? JSON.stringify(child.range) : child.name;
    const oldIds = new Set();
    const oldByIdentity = new Map();
    for (const child of old) {
      const identity = identityOf(child);
      if (
        !child._id ||
        !identity ||
        oldByIdentity.has(identity) ||
        oldIds.has(child._id)
      )
        return false;
      oldIds.add(child._id);
      oldByIdentity.set(identity, child._id);
    }
    const seen = new Set();
    const reservedIds = new Set(oldIds);
    for (const child of next) {
      const identity = identityOf(child);
      if (!identity || seen.has(identity)) return false;
      seen.add(identity);
      const priorId = oldByIdentity.get(identity);
      if (priorId) child._id = priorId;
      else if (child._id) {
        if (reservedIds.has(child._id)) return false;
        reservedIds.add(child._id);
      }
    }
    for (const identity of oldByIdentity.keys())
      if (!seen.has(identity)) return false;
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
