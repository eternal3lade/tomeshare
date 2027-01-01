// Read the adapter's heading/definition markup on embedded items. This also
// works for already-imported packs without copying book text into the module.
function text(html) {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#(?:39|x27);/gi, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}
function description(doc) {
  return doc?.system?.description?.value ?? "";
}

function shadowPath(html) {
  const block = html.match(
    /<h[2-4]>\s*Shadow Path\s*<\/h[2-4]>\s*<p>\s*<strong>([^<]+)<\/strong>([\s\S]*?)<\/p>/i,
  );
  if (block) {
    const title = text(block[1]).replace(/[.:]$/, "");
    const body = text(block[2]);
    if (title && body) return `${title.toUpperCase()}: ${body}`;
  }
  // Older core imports interleave the two columns on p.60. Check the
  // neighboring rule's landmarks before retaining just the left-column runs.
  const merged = text(html).match(/SHADOW PATH EXPERTISE ([A-Z-]+): ([^<]+)/);
  if (!merged) return;
  const words = merged[2].split(" ");
  if (
    words[6] !== "1st" ||
    words[31] !== "proficiencies." ||
    words[50] !== "ability" ||
    words[71] !== "proficiencies." ||
    words[82] !== "9th" ||
    !words[91]?.endsWith(".")
  )
    return;
  const body = [
    [0, 5],
    [17, 30],
    [38, 49],
    [60, 71],
    [72, 81],
    [91, 92],
  ]
    .flatMap(([start, end]) => words.slice(start, end))
    .join(" ")
    .replace(/- /g, "-");
  return `${merged[1]}: ${body}`;
}

export function sheetDetailsPatch(actor, { calling, culture, background }) {
  // The structural source is the imported culture document. The actor's
  // embedded race can carry only an embedded branch, never its source text.
  const standard = text(description(culture)).match(
    /\bStandard of Living[.:]\s*([\w-]+)/i,
  )?.[1];
  // Some page breaks append the next section (including a stray glyph).
  const pair = text(description(background)).match(
    /\bDistinctive Features[.:]\s*([\w-]+),\s*([\w-]+)/i,
  );
  const values = {
    shadowpath: shadowPath(description(calling)),
    livingStandard: standard,
    disfeat: pair && `${pair[1]}, ${pair[2].replace(/fulw$/, "ful")}`,
  };
  const patch = {};
  for (const [key, value] of Object.entries(values)) {
    const existing =
      actor.flags?.["tomeshare-import"]?.[key] ??
      actor.flags?.lotr5e?.details?.[key];
    if (value && !existing?.trim())
      patch[`flags.tomeshare-import.${key}`] = value;
  }
  return patch;
}
