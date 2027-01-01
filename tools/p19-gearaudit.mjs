import { readdirSync, readFileSync } from "node:fs";
import { mapEquipmentEntry } from "../packages/foundry-adapter/dist/index.js";
const dir =
  "C:/Users/Spenser/AppData/Local/FoundryVTT/Data/modules/tomeshare-import/bundles/lotr-core/chunks";
let items = 0;
const journals = [];
for (const f of readdirSync(dir))
  for (const e of JSON.parse(readFileSync(dir + "/" + f, "utf8")).entries) {
    if (e.kind !== "equipment") continue;
    const r = mapEquipmentEntry(e, "audit");
    if (r.documents.some((d) => d.documentType === "Item")) items++;
    else journals.push([e.name, r.warnings[0] ?? "?"]);
  }
console.log("equipment entries → Items:", items);
console.log("equipment entries → journal refs:", journals.length);
for (const [n, w] of journals.slice(0, 40)) console.log("  J:", n, "|", w);
