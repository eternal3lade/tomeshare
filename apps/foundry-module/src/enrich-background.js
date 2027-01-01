// The culture owns the pages of its section. Use the background's lead
// page, not its display name or the order of entries in transport chunks.
export function covers(provenance, page) {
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
