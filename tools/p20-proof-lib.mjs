import assert from "node:assert/strict";
import { createHash } from "node:crypto";
export const hash = (b) => createHash("sha256").update(b).digest("hex");
const encode = (x) => JSON.stringify(x, null, 2);
export function normalize(files, prefix = "") {
  const result = new Map([...files].map(([path, b]) => [path, hash(b)]));
  function envelope(path) {
    const raw = files.get(prefix + path);
    const obj = JSON.parse(raw);
    assert(raw.equals(Buffer.from(encode(obj))), `noncanonical bytes: ${path}`);
    return obj;
  }
  function stamp(x) {
    assert.equal(new Date(x.generatedAt).toISOString(), x.generatedAt);
    x.generatedAt = "UTC";
  }
  const m = envelope("manifest.json");
  stamp(m);
  for (const c of m.chunks) {
    const path = `chunks/chunk-${c.chunkId}.json`;
    const b = files.get(prefix + path);
    assert.equal(c.bytes, b.length);
    assert.equal(c.digest, hash(b));
    const chunk = envelope(path);
    stamp(chunk);
    c.digest = hash(encode(chunk));
    result.set(prefix + path, c.digest);
  }
  const s = envelope("summary.json");
  for (const field of ["totalMs", "peakRssMb"]) {
    assert(Number.isFinite(s.timing[field]));
    s.timing[field] = 0;
  }
  result.set(prefix + "summary.json", hash(encode(s)));
  result.set(prefix + "manifest.json", hash(encode(m)));
  return result;
}
const rules = {
  culture: ["background", "heroic-culture"],
  calling: ["class", "calling"],
  craft: ["feature", "craft"],
  virtue: ["feature", "virtue"],
  adversary: ["adversary", "adversary"],
};
const key = (x) => x.name.trim().toLowerCase();
/**
 * Declared aliases resolve frozen-inventory name artifacts (e.g. token
 * rotations from the P08 extractor). Each alias must name exactly one
 * candidate with the expected kind and tag; anything looser stays a gap.
 */
export function audit(units, entries, aliases = []) {
  assert(units.length);
  assert.equal(new Set(units.map(key)).size, units.length);
  assert.equal(new Set(entries.map((e) => e.id)).size, entries.length);
  const aliasBy = new Map(
    aliases.map((a) => [a.frozenKey.trim().toLowerCase(), a]),
  );
  const rows = units.map((u, index) => {
    const [kind, tag] = rules[u.family];
    let hits = entries.filter((e) => key(e) === key(u));
    let acceptedAlias = null;
    if (!hits.length) {
      const alias = aliasBy.get(String(u.key).trim().toLowerCase());
      if (alias) {
        const aliased = entries.filter(
          (e) => key(e) === alias.actualName.trim().toLowerCase(),
        );
        if (
          aliased.length === 1 &&
          aliased[0].kind === kind &&
          aliased[0].tags.includes(tag)
        ) {
          hits = aliased;
          acceptedAlias = {
            actualName: alias.actualName,
            justification: alias.justification,
          };
        }
      }
    }
    const issue = !hits.length
      ? "missing"
      : hits.length > 1
        ? "duplicate"
        : hits[0].kind !== kind || !hits[0].tags.includes(tag)
          ? "wrong-kind/tag"
          : null;
    return {
      index,
      key: u.key,
      name: u.name,
      family: u.family,
      frozenKind: u.kind,
      issue,
      acceptedAlias,
      hits: hits.map(({ id, kind, tags }) => ({ id, kind, tags })),
    };
  });
  const used = new Set(rows.filter((r) => !r.issue).map((r) => r.hits[0].id));
  const unmatched = entries
    .filter((e) => !used.has(e.id))
    .map(({ name, id, kind, tags }) => ({
      name,
      id,
      kind,
      tags,
      family: Object.keys(rules).find(
        (f) => kind === rules[f][0] && tags.includes(rules[f][1]),
      ),
    }));
  return {
    rows,
    matched: used.size,
    gaps: rows.filter((r) => r.issue),
    unmatched,
    extras: unmatched.filter((e) => e.family),
  };
}
