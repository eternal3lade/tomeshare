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
  return keyedIdFromBase(stableId(bookFingerprint, kind, name), sourceKey);
}

function assertBase(base: string): void {
  if (typeof base !== "string" || !/^[0-9a-f]{16}$/.test(base))
    throw new Error("invalid base id");
}
function sourceToken(
  sourceKey: NonNullable<IdentityInput["sourceKey"]>,
): string {
  if (
    !Number.isSafeInteger(sourceKey?.version) ||
    sourceKey.version < 1 ||
    typeof sourceKey.key !== "string" ||
    !sourceKey.key.trim()
  )
    throw new Error("invalid sourceKey");
  return `${sourceKey.version}\u0000${sourceKey.key}`;
}

/** Keyed id derived from an already-stamped profile id. */
export function keyedIdFromBase(
  base: string,
  sourceKey: { version: number; key: string },
): string {
  assertBase(base);
  return createHash("sha256")
    .update(`${base}\u0000keyed\u0000${sourceToken(sourceKey)}`)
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
  // Group by the actual plain id, including when only some records are stamped.
  const groups = new Map<string, number[]>();
  const tokens = records.map((r, i) => {
    const base =
      r.id === undefined ? stableId(bookFingerprint, r.kind, r.name) : r.id;
    assertBase(base);
    const indices = groups.get(base) ?? [];
    indices.push(i);
    groups.set(base, indices);
    return r.sourceKey === undefined ? "" : sourceToken(r.sourceKey);
  });
  const ids: (string | null)[] = records.map(() => null);
  const collisions: CollisionError[] = [];
  for (const base of [...groups.keys()].sort()) {
    const indices = groups.get(base)!;
    const keys = [...new Set(indices.map((i) => tokens[i]!))].sort();
    if (indices.length > 1 && keys[0] === "") {
      const first = records[indices[0]!]!;
      collisions.push({
        kind: first.kind,
        normalizedName: normalizeName(first.name),
        keys,
      });
      continue;
    }
    // Repeating a reference never changes which key keeps the plain id.
    for (const i of indices) {
      ids[i] =
        tokens[i] === keys[0]
          ? base
          : keyedIdFromBase(base, records[i]!.sourceKey!);
    }
  }
  return { ids, collisions };
}
