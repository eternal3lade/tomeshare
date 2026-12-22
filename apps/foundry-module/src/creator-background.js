// The culture owns the pages of its section. Use the background's lead
// page, not its display name or the order of entries in transport chunks.
function covers(provenance, page) {
  return (
    Number.isInteger(page) &&
    provenance?.pages?.some(
      ({ start, end }) => start <= page && page <= (end ?? start),
    )
  );
}

/** Supply the whole book. Keys are source entry IDs, before Item suffixes. */
export function enrichBackgrounds(entries) {
  const backgrounds = entries.filter((e) => e.kind === "background");
  const cultures = backgrounds.filter((e) =>
    e.tags?.includes("heroic-culture"),
  );
  const result = new Map();
  for (const entry of backgrounds) {
    if (!entry.tags?.includes("backgrounds")) continue;
    const page = entry.provenance.pages[0]?.start;
    const owners = cultures.filter(
      (c) =>
        c.provenance.book.fingerprint === entry.provenance.book.fingerprint &&
        covers(c.provenance, page),
    );
    if (owners.length === 1) result.set(entry.id, { cultureId: owners[0].id });
  }
  return result;
}

async function matches(row, selected) {
  const pack = game.packs.get(row.collection);
  const readable = () =>
    pack?.visible &&
    pack.documentName === "Item" &&
    pack.testUserPermission(game.user, "OBSERVER") &&
    game.packs.get(row.collection) === pack;
  if (!readable()) return false;
  const doc = await pack.getDocument(row.id);
  const flags = doc?.flags?.tomeshare;
  if (
    !readable() ||
    !doc?.visible ||
    doc.type !== "background" ||
    flags?.entryId !== row.entry ||
    flags.bundleId !== row.book
  )
    return false;
  if (flags.creatorBackground != null)
    return `${flags.creatorBackground.cultureId}:culture` === selected.entryId;

  // Older background companions kept only the adapter's single-page citation.
  const citation = /, pp\. (\d+)$/.exec(doc.system?.source?.custom ?? "");
  return covers(
    selected.provenance,
    flags.provenance?.pages?.[0]?.start ?? Number(citation?.[1]),
  );
}

/** Filter catalog rows only; the creator still validates the choice on apply. */
export async function backgroundRows(rows, culture) {
  const selected = culture?.flags?.tomeshare;
  if (
    culture?.type !== "race" ||
    !selected?.bundleId ||
    !selected.entryId?.endsWith(":culture")
  )
    return [];
  const candidates = rows.filter(
    (row) =>
      row.type === "background" &&
      row.book === selected.bundleId &&
      row.entry.endsWith(":background"),
  );
  const checks = await Promise.allSettled(
    candidates.map((row) => matches(row, selected)),
  );
  return candidates.filter(
    (_, i) => checks[i].status === "fulfilled" && checks[i].value,
  );
}
