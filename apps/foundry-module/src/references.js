const flags = (data) => data.flags.tomeshare;
export const privateOwnership = {
  PLAYER: "NONE",
  TRUSTED: "NONE",
  ASSISTANT: "OWNER",
};
export function checkAccess(pack) {
  const ownership = pack?.ownership ?? pack?.metadata?.ownership;
  if (
    !ownership ||
    Object.entries(ownership).some(
      ([role, value]) =>
        !["ASSISTANT", "GAMEMASTER"].includes(role) &&
        !["NONE", "INHERIT", 0, -1].includes(value),
    ) ||
    pack.testUserPermission?.(game.user, "OWNER") === false
  )
    throw new Error(`${pack?.collection} requires a private GM-only pack`);
}
export function verify(ok) {
  if (!ok)
    throw new Error("verification mismatch after reference or table write");
}

const content = (data) => data.pages[0].text.content;
export function linked(data, targets) {
  const links = targets.map(
    (target) =>
      `<p>@UUID[Compendium.${target.job.collection}.${target.job.type}.${target.id}]</p>`,
  );
  return content(data) + links.join("");
}
export function verifyTable(doc, data) {
  const saved = doc.toObject();
  const ids = new Set();
  verify(
    saved.formula === data.formula &&
      saved.results?.length === data.results.length,
  );
  for (const [i, row] of data.results.entries()) {
    const actual = saved.results[i];
    verify(
      actual._id &&
        !ids.has(actual._id) &&
        (!row._id || actual._id === row._id),
    );
    ids.add(actual._id);
    for (const key of ["range", "weight", "name", "type"])
      verify(JSON.stringify(row[key]) === JSON.stringify(actual[key]));
    if (row.description !== undefined) {
      // HTML fields may be sanitized/whitespace-normalized by Foundry;
      // verify the rendered text content is preserved, not byte equality.
      const text = (s) =>
        String(s ?? "")
          .replace(/<[^>]*>/g, "")
          .replace(/&amp;/g, "&")
          .replace(/&lt;/g, "<")
          .replace(/&gt;/g, ">")
          .replace(/\s+/g, " ")
          .trim();
      verify(text(actual.description) === text(row.description));
    }
  }
}
// One manually sorted pack folder per path avoids Foundry nesting limits.
export async function organize(pack, job) {
  if (job.type !== "JournalEntry" || !pack.folders) return;
  const FolderClass =
    globalThis.foundry?.documents?.Folder ?? globalThis.Folder;
  const folders = new Map(
    [...pack.folders.values()].filter((f) => !f.folder).map((f) => [f.name, f]),
  );
  const writes = [...job.plan.create, ...job.plan.update].sort(
    (a, b) => a.data.sort - b.data.sort,
  );
  for (const { data } of writes) {
    // A profile-declared folderPath chain (P34) files the document itself via
    // ensureFolderChain; never re-home it into the flat sectionPath folder.
    if (flags(data).folderPath?.length || data.folder) continue;
    const name = flags(data).provenance?.sectionPath?.join(" / ");
    if (!name) continue;
    if (!folders.has(name))
      folders.set(
        name,
        await FolderClass.create(
          { name, type: job.type, sort: data.sort, sorting: "m" },
          { pack: job.collection },
        ),
      );
    data.folder = folders.get(name).id;
  }
}
