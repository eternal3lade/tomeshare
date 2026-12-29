import { fileFlow } from "../../../packages/pdf/browser.mjs";
import { createHash } from "./pdf-hash.js";
import { deriveProfile } from "./pdf-profile.js";
import { assignIds, libraryKey } from "../../../packages/core/dist/index.js";
import { validateBundle } from "@tomeshare/schema";
import { BOOKS } from "./books.js";
import {
  assembleKeepers,
  assembleEriador,
} from "../../../packages/profiles/dist/index.js";
import {
  assembleAdversaries,
  assembleProgression,
  assembleCrafts,
  assembleHeroicCultures,
  assembleVirtues,
  backgroundEntries,
  equipmentUnitsToEntries,
  extractAdversaries,
  extractCommonVirtues,
  extractCrafts,
  extractHeroicCultures,
  extractPatronEntries,
  extractReferenceJournals,
  extractReferenceTables,
  LOTR_VIRTUE_SECTIONS,
  scanEquipmentTables,
} from "../../../packages/profiles/dist/index.js";

export async function extractPdf(file, onProgress = () => {}, bookId = "core") {
  const book = BOOKS.find((b) => b.id === bookId);
  if (!book) throw new Error(`Unsupported book: ${bookId}`);

  onProgress("Reading PDF…");
  const data = new Uint8Array(await file.arrayBuffer());
  // PDF.js transfers the buffer to its worker. Hash before handing it off.
  const fingerprint = createHash("sha256").update(data).digest("hex");
  const flow = await fileFlow(
    data,
    new URL("./pdf.worker.js", import.meta.url).href,
    (page, total) => onProgress(`Reading page ${page} of ${total}…`),
  );
  onProgress("Extracting entries…");
  const edition = "one";
  let entries = [];
  let bookTitle = "";

  if (bookId === "core") {
    const profile = deriveProfile(flow);
    if (!profile.bookTitle.includes("Core Rulebook"))
      throw new Error("Selected PDF does not match the Core Rulebook.");
    bookTitle = profile.bookTitle;
    const { cultures, callings, crafts } = profile;
    const o = { fingerprint, bookTitle, edition };
    entries = [
      ...assembleVirtues(
        extractCommonVirtues(flow, fingerprint, {
          sections: LOTR_VIRTUE_SECTIONS,
        }),
        o,
      ),
      ...assembleHeroicCultures(
        extractHeroicCultures(flow, fingerprint, { cultures }),
        o,
      ),
      ...assembleAdversaries(extractAdversaries(flow, fingerprint, {}), o),
      ...assembleProgression(flow, { ...o, callings }),
      ...assembleCrafts(extractCrafts(flow, fingerprint, { crafts }), o),
      ...equipmentUnitsToEntries(
        fingerprint,
        scanEquipmentTables({ flow }, fingerprint).units,
        {},
      ),
      ...backgroundEntries(flow, fingerprint, o),
      ...extractPatronEntries(flow, o),
    ];
    const { ids, collisions } = assignIds(
      fingerprint,
      entries.map(({ kind, name, id, provenance }) => ({
        kind,
        name,
        id,
        sourceKey: provenance.sourceKey,
      })),
    );
    if (collisions.length)
      throw new Error("Unresolved entry identity collisions.");
    entries.forEach((entry, i) => (entry.id = ids[i]));
    onProgress("Linking references…");
    entries.push(...extractReferenceTables({ flow }, o));
    entries.push(...extractReferenceJournals(flow, o, entries));
    if (new Set(entries.map((e) => e.id)).size !== entries.length)
      throw new Error("Reference identity collision.");
  } else if (bookId === "keepers-elven-rings") {
    bookTitle = book.title;
    const o = { fingerprint, bookTitle, edition };
    entries = assembleKeepers(flow, o);
  } else if (bookId === "ruins-eriador") {
    bookTitle = book.title;
    const o = { fingerprint, bookTitle, edition };
    entries = assembleEriador(flow, o);
  } else {
    throw new Error(`Unsupported book: ${bookId}`);
  }

  onProgress("Validating bundle…");
  const bundle = {
    schemaVersion: 1,
    bundleId: libraryKey(fingerprint, bookId, edition),
    generatedAt: new Date().toISOString(),
    book: { fingerprint, title: bookTitle, edition },
    entries,
  };
  if (!validateBundle(bundle).ok)
    throw new Error("Extracted bundle failed validation.");
  // Match CLI wire entries: parsing materializes optional schema defaults.
  return bundle;
}
