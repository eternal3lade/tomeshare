import { fileFlow } from "../../../packages/pdf/browser.mjs";
import { createHash } from "./pdf-hash.js";
import { deriveProfile } from "./pdf-profile.js";
import { assignIds, libraryKey } from "../../../packages/core/dist/index.js";
import { validateBundle } from "@tomeshare/schema";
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
  extractReferenceJournals,
  extractReferenceTables,
  LOTR_VIRTUE_SECTIONS,
  scanEquipmentTables,
} from "../../../packages/profiles/dist/index.js";

export async function extractPdf(file, onProgress = () => {}) {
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
  const { bookTitle, cultures, callings, crafts } = deriveProfile(flow);
  const edition = "one";
  const o = { fingerprint, bookTitle, edition };
  const entries = [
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
  onProgress("Validating bundle…");
  const bundle = {
    schemaVersion: 1,
    bundleId: libraryKey(fingerprint, "lotr-core", edition),
    generatedAt: new Date().toISOString(),
    book: { fingerprint, title: bookTitle, edition },
    entries,
  };
  if (!validateBundle(bundle).ok)
    throw new Error("Extracted bundle failed validation.");
  // Match CLI wire entries: parsing materializes optional schema defaults.
  return bundle;
}
