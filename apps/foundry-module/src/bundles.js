const BUNDLE_DIR = "modules/tomeshare-import/bundles";

/** Manifest directories live below the root; individual chunks must not be selectable. */
export async function bundleListing() {
  const queue = [BUNDLE_DIR];
  const seen = new Set();
  const found = [];
  while (queue.length) {
    const directory = queue.shift();
    if (seen.has(directory)) continue;
    seen.add(directory);
    if (
      directory !== BUNDLE_DIR &&
      (!directory.startsWith(BUNDLE_DIR + "/") ||
        !/^[-a-zA-Z0-9_][a-zA-Z0-9_. -]*$/.test(
          directory.slice(BUNDLE_DIR.length + 1),
        ))
    )
      continue;
    const browsed = await FilePicker.browse("data", directory, {
      wildcard: false,
    });
    for (const file of browsed.files || []) {
      const path = typeof file === "string" ? file : file.path;
      const name = path.slice(path.lastIndexOf("/") + 1);
      if (
        path === `${directory}/${name}` &&
        name.endsWith(".json") &&
        (directory === BUNDLE_DIR
          ? name !== "manifest.json"
          : path === `${directory}/manifest.json`)
      )
        found.push({ path, size: file.size ?? 0 });
    }
    // Foundry names this list `dirs`; keep `directories` as a legacy alias.
    queue.push(...(browsed.dirs || browsed.directories || []));
  }
  return found.sort((a, b) => a.path.localeCompare(b.path));
}

/** An unknown size (browse without stats) renders nothing rather than "0 KB". */
export function bundleLabel(b) {
  const size =
    typeof b.size === "number" && b.size > 0
      ? ` (${Math.round(b.size / 1024)} KB)`
      : "";
  return `${b.path}${size}`;
}

/** Last successfully imported bundle wins; otherwise prefer the largest file. */
export function selectDefaultBundle(bundles, lastPath) {
  if (!bundles.length) return "";
  if (lastPath && bundles.some((b) => b.path === lastPath)) return lastPath;
  return bundles.reduce((a, b) => (b.size > a.size ? b : a)).path;
}
