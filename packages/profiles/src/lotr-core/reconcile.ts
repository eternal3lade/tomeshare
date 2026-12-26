/**
 * P12 output reconciliation: matches extractor output against frozen
 * inventory units and reports matched / missing / wrong-kind / duplicate /
 * unexpected per unit, plus a cross-entry boilerplate detector (the P11
 * contamination guard: entry bodies must not share long boilerplate).
 *
 * Matching is name-only and order-insensitive: the frozen inventory records
 * some multi-line decorative headings in the flow's raw column order, which
 * differs from the reading order the extractor merges. Comparison keys are
 * sorted normalized tokens; the inventory itself is never modified.
 */
import { normalizeName } from "@tomeshare/core";

export type ExpectedUnit = {
  key: string;
  name: string;
  family: string;
  kind: string;
  pages: number[];
};

export type ProducedEntry = {
  name: string;
  kind: string;
  pages: number[];
};

export type UnitStatus = "matched" | "missing" | "wrong-kind" | "duplicate";

export type UnitReconciliation = {
  key: string;
  family: string;
  status: UnitStatus;
  expectedKind: string;
  expectedPages: number[];
  producedKind?: string;
  producedPages?: number[];
  duplicateCount?: number;
};

export type ReconcileOptions = {
  /** Unit kind → produced entry kinds that satisfy it (role aliases). */
  kindRoles?: Record<string, string[]>;
};

export type FamilySummary = {
  expected: number;
  matched: number;
  missing: number;
  wrongKind: number;
  duplicates: number;
};

export type ReconcileResult = {
  perUnit: UnitReconciliation[];
  summary: {
    expected: number;
    matched: number;
    missing: number;
    wrongKind: number;
    duplicates: number;
    unexpected: number;
  };
  byFamily: Record<string, FamilySummary>;
  unexpected: ProducedEntry[];
};

/** Order-insensitive match key for inventory-unit ↔ produced-entry names. */
export function nameMatchKey(name: string): string {
  return normalizeName(name).split(" ").sort().join(" ");
}

export function reconcileUnits(
  expected: ExpectedUnit[],
  produced: ProducedEntry[],
  opts: ReconcileOptions = {},
): ReconcileResult {
  const byKey = new Map<string, ProducedEntry[]>();
  for (const p of produced) {
    const k = nameMatchKey(p.name);
    byKey.set(k, [...(byKey.get(k) ?? []), p]);
  }
  const claimed = new Set<string>();
  const perUnit: UnitReconciliation[] = [];
  const summary = {
    expected: expected.length,
    matched: 0,
    missing: 0,
    wrongKind: 0,
    duplicates: 0,
    unexpected: 0,
  };
  const byFamily: Record<string, FamilySummary> = {};
  const fam = (f: string) =>
    (byFamily[f] ??= {
      expected: 0,
      matched: 0,
      missing: 0,
      wrongKind: 0,
      duplicates: 0,
    });

  for (const u of expected) {
    const f = fam(u.family);
    f.expected++;
    const accept = new Set<string>([
      u.kind,
      ...(opts.kindRoles?.[u.kind] ?? []),
    ]);
    const hits = (byKey.get(nameMatchKey(u.name)) ?? []).filter((p) =>
      accept.has(p.kind),
    );
    const wrong = (byKey.get(nameMatchKey(u.name)) ?? []).filter(
      (p) => !accept.has(p.kind),
    );
    if (hits.length) {
      hits.forEach((p) => claimed.add(p.name + "\u0000" + p.kind));
      const extra = hits.length - 1;
      summary.matched++;
      f.matched++;
      summary.duplicates += extra;
      f.duplicates += extra;
      perUnit.push({
        key: u.key,
        family: u.family,
        status: extra ? "duplicate" : "matched",
        expectedKind: u.kind,
        expectedPages: u.pages,
        producedKind: hits[0]!.kind,
        producedPages: hits[0]!.pages,
        duplicateCount: extra,
      });
    } else if (wrong.length) {
      claimed.add(wrong[0]!.name + "\u0000" + wrong[0]!.kind);
      summary.wrongKind++;
      f.wrongKind++;
      perUnit.push({
        key: u.key,
        family: u.family,
        status: "wrong-kind",
        expectedKind: u.kind,
        expectedPages: u.pages,
        producedKind: wrong[0]!.kind,
        producedPages: wrong[0]!.pages,
      });
    } else {
      summary.missing++;
      f.missing++;
      perUnit.push({
        key: u.key,
        family: u.family,
        status: "missing",
        expectedKind: u.kind,
        expectedPages: u.pages,
      });
    }
  }

  const unexpected: ProducedEntry[] = [];
  for (const p of produced)
    if (!claimed.has(p.name + "\u0000" + p.kind)) unexpected.push(p);
  // Entries whose name has no unit at all are unexpected; entries with a
  // matching name but a claimed other-kind instance stay reported per unit.
  const unitKeys = new Set(expected.map((u) => nameMatchKey(u.name)));
  summary.unexpected = unexpected.filter(
    (p) => !unitKeys.has(nameMatchKey(p.name)),
  ).length;
  const unexpectedOut = unexpected.filter(
    (p) => !unitKeys.has(nameMatchKey(p.name)),
  );

  return {
    perUnit,
    summary,
    byFamily,
    unexpected: unexpectedOut,
  };
}

/**
 * Cross-entry contamination check: two entries whose bodies share a
 * leading run of ≥ `words` normalized words indicate boilerplate leaked
 * into multiple entries (P11 finding). Returns one record per offending
 * pair with the shared length — never the shared text itself.
 */
export function duplicateBoilerplate(
  entries: { name: string; text: string }[],
  opts: { words?: number } = {},
): { names: [string, string]; words: number }[] {
  const min = opts.words ?? 20;
  const toks = entries.map((e) => normalizeName(e.text).split(" "));
  const out: { names: [string, string]; words: number }[] = [];
  for (let i = 0; i < toks.length; i++)
    for (let j = i + 1; j < toks.length; j++) {
      const a = toks[i]!,
        b = toks[j]!;
      let n = 0;
      while (n < a.length && n < b.length && a[n] === b[n]) n++;
      if (n >= min)
        out.push({
          names: [entries[i]!.name, entries[j]!.name],
          words: n,
        });
    }
  return out;
}
