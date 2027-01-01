// Index only the provenance fields. Custom destinations can contain multiple books.
export async function readLibrary(packs, titles, mapper) {
  const books = new Map(),
    failed = [];
  for (const pack of packs) {
    const id = pack.collection;
    if (!id?.startsWith("world.")) continue;
    const rows = new Map();
    try {
      const index = await pack.getIndex({
        fields: [
          "flags.tomeshare.bundleId",
          "flags.tomeshare.mapperVersion",
          "flags.tomeshare.entryId",
          "flags.tomeshare.provenance.book.title",
        ],
      });
      for (const doc of index.values()) {
        const f = doc.flags?.tomeshare,
          key = f?.bundleId;
        if (!f?.entryId || typeof key !== "string" || !key) continue;
        if (!rows.has(key)) rows.set(key, { count: 0, stale: 0 });
        const row = rows.get(key);
        const title = f.provenance?.book?.title;
        if (typeof title === "string" && title.trim()) row.title ??= title;
        row.count++;
        if (f.mapperVersion !== mapper) row.stale++;
      }
    } catch {
      failed.push(id);
      continue;
    }
    for (const [key, row] of rows) {
      if (!books.has(key))
        books.set(key, {
          key,
          title:
            Object.hasOwn(titles, key) && typeof titles[key] === "string"
              ? titles[key]
              : (row.title ?? key),
          count: 0,
          stale: 0,
          packs: [],
        });
      const book = books.get(key);
      if (book.title === key && row.title) book.title = row.title;
      book.count += row.count;
      book.stale += row.stale;
      const roles = pack.ownership ?? pack.metadata?.ownership;
      book.packs.push({
        id,
        count: row.count,
        stale: row.stale,
        access: `Player: ${roles?.PLAYER ?? "inherited"}`,
      });
    }
  }
  return {
    books: [...books.values()].sort((a, b) => a.title.localeCompare(b.title)),
    failed,
  };
}
