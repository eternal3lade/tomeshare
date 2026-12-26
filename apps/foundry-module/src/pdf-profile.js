// Physical page coordinates, never names or snippets from the source.
export function deriveProfile(flow) {
  const pages = new Map(
    flow.filter((p) => !p.half).map((p) => [p.page, p.blocks]),
  );
  function unsupported() {
    throw new Error(
      "Unsupported PDF or incomplete text layer. Check the book and edition.",
    );
  }
  const heading = (n) => {
    const parts = pages
      .get(n)
      ?.filter((b) => b.kind === "heading" && b.size >= 29);
    if (!parts?.length || parts.length > 2) unsupported();
    return parts
      .map((b) => b.text)
      .join(" ")
      .replaceAll("’", "'");
  };
  const cultures = [30, 33, 36, 39, 42, 44].map(heading);
  const callings = [47, 50, 53, 56, 59, 62].map(heading);
  const crafts = [66, 67, 68].flatMap((page) =>
    (pages.get(page) ?? []).flatMap(({ text }) => {
      const token = text.match(/^[A-Z]+-[A-Z]+(?=\s)/)?.[0];
      return token
        ? [token.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase())]
        : [];
    }),
  );
  const credits = pages.get(3);
  const title = credits?.[40]?.text.slice(35).split(",")[0];
  const system = credits?.[0]?.text.split(" ")[5];
  if (
    !title ||
    !system ||
    new Set([...cultures, ...callings, ...crafts]).size !== 20 ||
    crafts.length !== 8 ||
    !pages.has(240)
  )
    unsupported();
  return {
    bookTitle: `${title} ${system} Core Rulebook`,
    cultures,
    callings,
    crafts,
  };
}
