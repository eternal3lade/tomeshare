/**
 * Identity collision resolution (P09, DL-012).
 *
 * Identity policy:
 *  - `stableId` (v1, DL-005) is unchanged: hash(fingerprint, kind, normalized name).
 *    Every id produced before P09 is preserved, including for a name that later
 *    gains a collision (see rule 3).
 *  - When two DISTINCT records of the same kind normalize to the same name
 *    (e.g. the "Extra Attack" feature of two classes), profile authors must
 *    supply an explicit, stable `provenance.sourceKey`. Colliding records are
 *    assigned ids deterministically: the lexicographically first sourceKey
 *    keeps the plain v1 id (no churn), the rest receive keyed v2 ids.
 *  - Collisions without sourceKeys are REJECTED, never disambiguated by
 *    encounter order or page position. Records sharing one sourceKey are the
 *    same record (a shared reference) and collapse to a single id.
 */
import { createHash } from "node:crypto";
import { normalizeName, stableId } from "./id.js";

export interface IdentityInput {
  kind: string;
  name: string;
  /**
   * The id the profile stamped (stableId over the profile-chosen name form).
   * When present, collision grouping uses this id instead of (kind,
   * normalized name) — this keeps parent-qualified profile ids (e.g.
   * "culture / feature") byte-identical to earlier runs.
   */
  id?: string;
  sourceKey?: { version: number; key: string };
}

export interface CollisionError {
  kind: string;
  normalizedName: string;
  /** source keys present among the colliding records (empty string = none). */
  keys: string[];
}

function assertFingerprint(fp: string): void {
  if (typeof fp !== "string" || !/^[0-9a-f]{64}$/.test(fp)) {
    throw new Error("bookFingerprint must be a SHA-256 hex digest");
  }
}

/** Deterministic keyed id (v2 identity). Never order-dependent. */
export function keyedId(
  bookFingerprint: string,
  kind: string,
  name: string,
  sourceKey: { version: number; key: string },
): string {
  const base = stableId(bookFingerprint, kind, name);
  return createHash("sha256")
    .update(
      `${base}\u0000keyed\u0000${sourceKey.version}\u0000${sourceKey.key}`,
    )
    .digest("hex")
    .slice(0, 16);
}

const idKeyOf = (r: IdentityInput): string =>
  r.sourceKey ? `${r.sourceKey.version}\u0000${r.sourceKey.key}` : "";

const groupKeyOf = (r: IdentityInput): string =>
  r.id ? `#id#\u0000${r.id}` : `${r.kind}\u0000${normalizeName(r.name)}`;

/** Keyed id derived from an already-stamped profile id. */
export function keyedIdFromBase(
  base: string,
  sourceKey: { version: number; key: string },
): string {
  return createHash("sha256")
    .update(
      `${base}\u0000keyed\u0000${sourceKey.version}\u0000${sourceKey.key}`,
    )
    .digest("hex")
    .slice(0, 16);
}

/**
 * Assign ids to a batch of records under the collision policy above.
 * Output ids are input-order-aligned; the SAME SET of records in any input
 * order produces the same id for each record (order-independent).
 * Unresolvable collisions are reported and those records get `null` ids —
 * callers must fail the pipeline, never ship partial identity.
 */
export function assignIds(
  bookFingerprint: string,
  records: IdentityInput[],
): { ids: (string | null)[]; collisions: CollisionError[] } {
  assertFingerprint(bookFingerprint);
  const groups = new Map<string, IdentityInput[]>();
  for (const r of records) {
    const key = groupKeyOf(r);
    const list = groups.get(key) ?? [];
    if (!list.includes(r)) list.push(r);
    groups.set(key, list);
  }

  const collisions: CollisionError[] = [];
  const resolved = new Map<string, string>(); // identityKey + idKeyOf -> id
  for (const [identityKey, group] of [...groups].sort(([a], [b]) =>
    a < b ? -1 : 1,
  )) {
    const idBased = identityKey.startsWith("#id#\u0000");
    const plain = idBased ? identityKey.slice(5) : (group[0]?.id ?? "");
    const [kind, normalizedName] = identityKey.split("\u0000");
    const label = idBased ? plain! : normalizedName!;
    const distinctKeys = [...new Set(group.map(idKeyOf))].sort();
    if (distinctKeys.length === 1 && group.length === 1) {
      resolved.set(
        `${identityKey}\u0000${distinctKeys[0]}`,
        idBased ? plain! : stableId(bookFingerprint, kind!, group[0]!.name),
      );
      continue;
    }
    if (distinctKeys.length === 1) {
      if (distinctKeys[0] === "") {
        collisions.push({ kind: kind!, normalizedName: label, keys: [""] });
        continue; // unkeyed duplicate records: reject
      }
      // all identical keys: shared reference — one id, keyed form
      const [first] = group;
      const id = idBased
        ? keyedIdFromBase(plain!, first!.sourceKey!)
        : keyedId(bookFingerprint, kind!, first!.name, first!.sourceKey!);
      for (const r of group)
        resolved.set(`${identityKey}\u0000${idKeyOf(r)}`, id);
      continue;
    }
    if (distinctKeys.includes("")) {
      collisions.push({
        kind: kind!,
        normalizedName: label,
        keys: distinctKeys,
      });
      continue;
    }
    // distinct keys: lexicographically first keeps the churn-free plain id.
    const [firstKey, ...restKeys] = distinctKeys;
    for (const k of [firstKey!, ...restKeys]) {
      const r = group.find((g) => idKeyOf(g) === k)!;
      const plainId = idBased
        ? plain!
        : stableId(bookFingerprint, kind!, r.name);
      const id =
        k === firstKey
          ? plainId
          : idBased
            ? keyedIdFromBase(plain!, r.sourceKey!)
            : keyedId(bookFingerprint, kind!, r.name, r.sourceKey!);
      resolved.set(`${identityKey}\u0000${k}`, id);
    }
  }

  const ids = records.map(
    (r) => resolved.get(`${groupKeyOf(r)}\u0000${idKeyOf(r)}`) ?? null,
  );
  return { ids, collisions };
}
