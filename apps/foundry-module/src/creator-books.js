// Never collapse catalog identities: grants, drafts and dependencies use exact UUIDs.
// elvenCulture is {level} when the sheet already carries an Elven culture; rows are
// classified against the sheet so creation-time gates see prior steps' results.
export function classify(rows, elven = null) {
  const books = new Set(rows.map((r) => r.book));
  for (const row of rows) {
    if (row.requires.some((id) => !books.has(id)))
      row.blocked = "Missing required book. Ask the GM to import and share it.";
    if (isElfLord(row) && (!elven || !(elven.level >= 11)))
      row.blocked =
        "Requires an Elven culture and character level 11 or higher.";
  }
  const groups = new Map();
  for (const row of rows) {
    const key = JSON.stringify([row.type, row.name.trim().toLowerCase()]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  for (const group of groups.values())
    for (const row of group) {
      const key = row.comparisonHash ?? row.hash;
      const peers = group.filter(
        (other) =>
          other.book !== row.book &&
          key &&
          Boolean(other.comparisonHash) === Boolean(row.comparisonHash),
      );
      const keys = peers
        .map((other) => other.comparisonHash ?? other.hash)
        .filter(Boolean);
      row.duplicate = keys.includes(key);
      row.revision = keys.some((value) => value !== key);
    }
  return rows.sort(
    (a, b) => a.name.localeCompare(b.name) || a.uuid.localeCompare(b.uuid),
  );
}

export function version(row) {
  return JSON.stringify([
    row.uuid,
    row.book,
    row.entry,
    row.type,
    row.name,
    row.hash,
    row.mapper,
    row.patron,
    row.requires,
  ]);
}
export function available(rows) {
  return rows.filter((r) => !r.blocked && !r.patron);
}
export function patrons(rows) {
  return rows.filter((r) => r.patron === true && !r.blocked);
}
export function isElfLord(row) {
  return (
    row.type === "class" && /^elf[-‐‑ ]lord$/i.test((row.name ?? "").trim())
  );
}
export function elvenCulture(actor) {
  for (const item of actor?.items ?? []) {
    if (item?.type === "race" && /\b(?:elf|elves|elven)\b/i.test(item.name))
      return { level: actor.system?.details?.level };
  }
  return null;
}
