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
  // The colophon is matched by content, never by block index: the P34
  // de-interleaving fix reorders page-3 blocks (each credit now sits under
  // its own header), so positional parsing silently broke imports (rc.59).
  const credits = pages.get(3);
  const trademark = (credits ?? [])
    .map((b) => b.text)
    .join(" ")
    .match(/, Middle-earth, ([^,]+)/);
  const title = trademark?.[1]?.trim();
  const basis = (credits ?? [])
    .map((b) => b.text)
    .join(" ")
    .match(/\bBased on \S.*? (\w+) Game\b/);
  const system = basis?.[1];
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
