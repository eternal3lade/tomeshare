/**
 * Coverage inventory + reconciliation (P08). A coverage baseline is an
 * independently reviewed inventory of expected content units; an extraction
 * run must reconcile against it. The inventory format carries structure and
 * keys only — book prose stays in the local workspace. Pure and
 * deterministic; never touches PDF.js or Foundry.
 */

export type FidelityTarget = "R" | "N" | "A";

export type UnitDisposition =
  | { state: "in-scope" }
  | { state: "excluded"; reason: string }
  | { state: "out-of-scope-confirmed" }
  | { state: "unreviewed" };

export type InventoryUnit = {
  /** Locally unique key, stable across extraction runs. */
  key: string;
  /** Content family (e.g. "virtue"); families report independently. */
  family: string;
  /** Target schema kind, e.g. "feature" | "adversary" | "journal". */
  kind: string;
  /** Owning milestone (P8..P20) — what must make this unit exist. */
  milestone: string;
  fidelity: FidelityTarget;
  parent?: string;
  disposition: UnitDisposition;
};

export type Inventory = {
  synthetic: boolean;
  pendingFamilies?: Record<string, string>;
  book: string;
  edition: string;
  inventoryVersion: string;
  units: InventoryUnit[];
};

// P08 used domain labels for these two families before schema mapping.
function matchesKind(u: InventoryUnit, actual: string) {
  return (
    actual === u.kind ||
    (u.family === "adversary" && u.kind === "npc" && actual === "adversary") ||
    (u.family === "culture" && u.kind === "culture" && actual === "background")
  );
}
export type ProducedUnit = { key: string; kind: string };
export type ProducedRun = { synthetic: boolean; produced: ProducedUnit[] };

export type ReconcileError = { path: string; message: string };

const str = (v: unknown): v is string =>
  typeof v === "string" && v.trim().length > 0;

export function parseInventory(
  input: unknown,
): { ok: true; data: Inventory } | { ok: false; errors: ReconcileError[] } {
  const errors: ReconcileError[] = [];
  const bad = (path: string, message: string) => errors.push({ path, message });
  const o = input as Record<string, unknown> | null;
  if (!o || typeof o !== "object")
    return { ok: false, errors: [{ path: "", message: "not an object" }] };
  for (const f of ["book", "edition", "inventoryVersion"] as const)
    if (!str(o[f])) bad(f, "must be a non-empty string");
  if (typeof o.synthetic !== "boolean")
    bad("synthetic", "must be a boolean (true for any committed inventory)");
  const pending = o.pendingFamilies;
  if (
    pending !== undefined &&
    (!pending ||
      typeof pending !== "object" ||
      Array.isArray(pending) ||
      Object.entries(pending).some(
        ([family, reason]) => !str(family) || !str(reason),
      ))
  )
    bad("pendingFamilies", "expected family names mapped to reasons");
  if (!Array.isArray(o.units)) bad("units", "must be an array");
  const keys = new Set<string>();
  if (Array.isArray(o.units)) {
    for (let i = 0; i < o.units.length; i++) {
      const u = o.units[i] as Record<string, unknown>;
      const at = (f: string) => bad(`units[${i}].${f}`, "invalid");
      if (!u || typeof u !== "object") {
        bad(`units[${i}]`, "not an object");
        continue;
      }
      if (!str(u.key)) at("key");
      else if (keys.has(u.key)) bad(`units[${i}].key`, "duplicate key");
      else keys.add(u.key as string);
      for (const f of ["family", "kind"] as const) if (!str(u[f])) at(f);
      if (!str(u.milestone) || !/^P(8|9|1[0-9]|20)$/.test(u.milestone))
        at("milestone");
      if (!str(u.fidelity) || !["R", "N", "A"].includes(u.fidelity))
        at("fidelity");
      if (u.parent !== undefined && !str(u.parent)) at("parent");
      const d = u.disposition as Record<string, unknown>;
      const states = [
        "in-scope",
        "excluded",
        "out-of-scope-confirmed",
        "unreviewed",
      ];
      if (!d || !str(d.state) || !states.includes(d.state)) at("disposition");
      else if (d.state === "excluded" && !str(d.reason))
        bad(`units[${i}].disposition.reason`, "exclusions need a reason");
    }
  }
  if (Array.isArray(o.units)) {
    for (const [i, unit] of o.units.entries()) {
      if (str(unit?.parent) && !keys.has(unit.parent))
        bad(`units[${i}].parent`, "unknown parent");
    }
  }
  if (errors.length) return { ok: false, errors };
  const inventory = input as Inventory;
  const parents = new Map(inventory.units.map((u) => [u.key, u.parent]));
  const checked = new Set<string>();
  for (const [i, unit] of inventory.units.entries()) {
    const path = new Set<string>();
    let key: string | undefined = unit.key;
    while (key !== undefined && !checked.has(key)) {
      if (path.has(key)) {
        bad(`units[${i}].parent`, "cyclic ancestry");
        break;
      }
      path.add(key);
      key = parents.get(key);
    }
    for (const visited of path) checked.add(visited);
  }
  if (errors.length) return { ok: false, errors };
  return { ok: true, data: input as Inventory };
}

export type ReconcileDetail = {
  key: string;
  family: string;
  kind: string;
  milestone: string;
};
export type FamilyReport = {
  status: "na" | "ok" | "gaps";
  expected: number;
  matched: number;
  missing: number;
  duplicate: number;
  wrongKind: number;
  unexpected: number;
  excludedProduced: number;
  unreviewed: number;
};
export type ReconcileResult = {
  summary: Record<
    | "expected"
    | "matched"
    | "missing"
    | "duplicate"
    | "wrongKind"
    | "unexpected"
    | "excludedProduced"
    | "unreviewed",
    number
  >;
  families: Record<string, FamilyReport>;
  details: {
    missing: ReconcileDetail[];
    duplicate: ReconcileDetail[];
    wrongKind: ReconcileDetail[];
    unexpected: ReconcileDetail[];
    excludedProduced: ReconcileDetail[];
  };
};

export function reconcile(
  inventory: Inventory,
  run: ProducedRun,
): ReconcileResult {
  const byKey = new Map<string, number>();
  for (const p of run.produced) byKey.set(p.key, (byKey.get(p.key) ?? 0) + 1);
  const expected = new Map(inventory.units.map((u) => [u.key, u]));
  const zero = () => ({
    expected: 0,
    matched: 0,
    missing: 0,
    duplicate: 0,
    wrongKind: 0,
    unexpected: 0,
    excludedProduced: 0,
    unreviewed: 0,
  });
  const summary = zero();
  const fam = new Map<
    string,
    FamilyReport & { status: FamilyReport["status"] }
  >();
  const detail = {
    missing: [] as ReconcileDetail[],
    duplicate: [] as ReconcileDetail[],
    wrongKind: [] as ReconcileDetail[],
    unexpected: [] as ReconcileDetail[],
    excludedProduced: [] as ReconcileDetail[],
  };
  const touch = (family: string) => {
    let f = fam.get(family);
    if (!f) fam.set(family, (f = { status: "na", ...zero() }));
    return f;
  };
  for (const family of Object.keys(inventory.pendingFamilies ?? {}))
    touch(family);
  const d = (u: InventoryUnit): ReconcileDetail => ({
    key: u.key,
    family: u.family,
    kind: u.kind,
    milestone: u.milestone,
  });
  for (const u of [...inventory.units].sort((a, b) =>
    a.key.localeCompare(b.key),
  )) {
    const f = touch(u.family);
    const count = byKey.get(u.key) ?? 0;
    if (u.disposition.state === "unreviewed") {
      summary.unreviewed++;
      f.unreviewed++;
      continue;
    }
    if (u.disposition.state !== "in-scope") {
      if (count > 0) {
        summary.excludedProduced++;
        f.excludedProduced++;
        detail.excludedProduced.push(d(u));
      }
      continue;
    }
    summary.expected++;
    f.expected++;
    if (count === 0) {
      summary.missing++;
      f.missing++;
      detail.missing.push(d(u));
    } else if (count > 1) {
      summary.duplicate++;
      f.duplicate++;
      detail.duplicate.push(d(u));
    } else if (
      !matchesKind(u, run.produced.find((p) => p.key === u.key)!.kind)
    ) {
      summary.wrongKind++;
      f.wrongKind++;
      detail.wrongKind.push(d(u));
    } else {
      summary.matched++;
      f.matched++;
    }
  }
  for (const p of [...run.produced].sort((a, b) => a.key.localeCompare(b.key)))
    if (
      !expected.has(p.key) &&
      !detail.unexpected.some((e) => e.key === p.key)
    ) {
      summary.unexpected++;
      const f = touch("unknown");
      f.unexpected++;
      detail.unexpected.push({
        key: p.key,
        family: "unknown",
        kind: p.kind,
        milestone: "?",
      });
    }
  for (const f of fam.values())
    f.status =
      f.expected === 0
        ? "na"
        : f.missing +
              f.duplicate +
              f.wrongKind +
              f.unexpected +
              f.excludedProduced ===
            0
          ? "ok"
          : "gaps";
  const families = Object.fromEntries(
    [...fam.entries()].sort((a, b) => a[0].localeCompare(b[0])),
  );
  return { summary, families, details: detail };
}
