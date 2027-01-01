// Compile the bundle, not rendered HTML: tables and proficiency columns do
// not all survive the trip to an embedded Item. Only store local entry IDs.
export const norm = (s) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[-,]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const words = (s) => norm(s).split(" ").sort().join(" ");
const blocks = (e) => (Array.isArray(e.body) ? e.body : []);
function compiler(entries) {
  // Tool lists can span multiple extracted tables on one page. Restrict
  // candidates to the equipment rows on pages headed by the tools list.
  const pages = new Set(
    entries
      .filter(
        (e) =>
          e.kind === "journal" &&
          (norm(blocks(e)[0]?.text) === "tools" ||
            /^tools \(p\./i.test(e.name)),
      )
      .flatMap((e) => e.provenance?.pages?.map((p) => p.start) ?? []),
  );
  const items = entries
    .filter((e) => e.kind === "equipment")
    .map((e) => ({
      id: e.id,
      name: norm(e.name.split("(")[0]),
      units: Number(
        e.name.match(
          /\((?:bundle of |set of )?(\d+)(?: feet| days?)?\)/i,
        )?.[1] ?? 1,
      ),
      tool:
        e.category === "tool" ||
        (e.category === "gear" &&
          e.provenance?.pages?.some((p) => pages.has(p.start))),
      proficiency: e.category === "weapon" ? norm(e.columns?.proficiency) : "",
    }));
  function slot(label) {
    let phrase = norm(label).replace(/^(?:any |an? )/, "");
    const count = phrase.match(/^(one|two|three|\d+) /)?.[1];
    const n = count
      ? ({ one: 1, two: 2, three: 3 }[count] ?? Number(count))
      : 1;
    phrase = phrase
      .replace(/^(one|two|three|\d+) /, "")
      .replace(/^(?:days?|feet|flasks?) of /, "");
    const pool = phrase.match(
      /^(?:(simple|martial)(?: (melee|ranged))? weapons?|tools?)$/,
    );
    if (pool && n <= 10) {
      const ids = items
        .filter((i) =>
          pool[1]
            ? i.proficiency.split(" ")[0] === pool[1] &&
              (!pool[2] || i.proficiency.split(" ")[1] === pool[2])
            : i.tool,
        )
        .map((i) => i.id);
      return Array.from({ length: n }, () => ({
        label: phrase,
        ids,
        quantity: 1,
      }));
    }
    // Match inverted table names, optional descriptors and printed pack sizes.
    const matches =
      [
        phrase,
        phrase.replace(/^belt | armou?r$/g, ""),
        phrase.replace(/s$/, ""),
      ]
        .map((s) => items.filter((i) => words(i.name) === words(s)))
        .find((a) => a.length) ??
      items.filter((i) => i.name.startsWith(phrase + " "));
    const item = matches?.length === 1 ? matches[0] : undefined;
    return [
      {
        label,
        ids: item ? [item.id] : [],
        quantity: item && count ? Math.ceil(n / item.units) : n,
      },
    ];
  }
  return (text) =>
    text
      .replace(
        /\b\d+(?:d\d+\s*\(or \d+\))?\s*\+\s*your\s+constitu(?:tion modifier|-)/gi,
        "",
      )
      .replace(/^choose 1 of:\s*/i, "")
      .replace(/\s+containing\b.*$/i, "")
      .replace(/\s+of\s+(?=\d+\s)/gi, ", ")
      .split(/\s*•\s*|\s+or\s+\([a-z]\)\s+/i)
      .map((option) =>
        option
          .split(/,\s*(?:and\s+)?|\s+(?:and|with)\s+/i)
          .map((s) => s.trim().replace(/\.$/, ""))
          .filter(Boolean)
          .flatMap(slot),
      );
}

// Each group selects one alternative; all slots in it are granted together.
export function enrichGear(entries) {
  const all = Array.from(entries instanceof Map ? entries.values() : entries),
    compile = compiler(all),
    result = new Map(),
    living = new Map();
  for (const e of all)
    for (const b of blocks(e)) {
      if (b.type !== "table") continue;
      const col = b.header?.findIndex((h) => norm(h) === "starting gear");
      if (col > 0)
        for (const row of b.rows ?? []) {
          const key = norm(row[0]?.text).split(" ")[0];
          if (key && row[col]?.text) living.set(key, row[col].text);
        }
    }
  for (const e of all) {
    if (!["class", "background", "culture"].includes(e.kind)) continue;
    const groups = [];
    let currency;
    for (const b of blocks(e)) {
      if (b.type !== "definition" || !b.text) continue;
      if (/^starting (equipment|gear)\b/i.test(b.term))
        groups.push(compile(b.text));
      if (norm(b.term) === "standard of living") {
        const text = living.get(norm(b.text.split(".")[0]));
        if (text) {
          groups.push(compile(text));
          // The final parenthesis is total weight, not another grant.
          const silver = text.match(
            /\bcontaining\s+(\d+)\s*s(?:p)?(?:\s*\(total [^()]+\))?\.?\s*$/i,
          );
          if (silver) currency = { sp: Number(silver[1]) };
        }
      }
    }
    if (groups.length)
      result.set(e.id, currency ? { groups, currency } : { groups });
  }
  return result;
}
