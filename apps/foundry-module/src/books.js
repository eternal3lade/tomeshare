export const SERIES = "The Lord of the Rings Roleplaying";
// Sidebar folder label kept short by request (2026-12-26); do not derive
// pack labels from it — short pack names are the packName field below.
export const FOLDER_NAME = "The LOTR Roleplaying 5E";

// Supported game systems (user request 2026-12-27): the import dialog leads
// with a system dropdown, and the book dropdown lists only that system's
// books. A successful import stamps the world's game system, which is what
// turns on that system's character-sheet rules (main.js enableSystemRules →
// world setting → lotr-mode.js at next init). sheetMode names which rules
// package a system needs; a future system with different sheet changes gets
// its own sheetMode and its own install branch in main.js' init dispatch.
export const SYSTEMS = [
  {
    id: "lotr5e",
    name: "The Lord of the Rings 5e",
    sheetMode: "lotr", // installLotrConfig() + registerLotrSheets()
  },
];

export const BOOKS = [
  {
    id: "core",
    system: "lotr5e",
    profile: "lotr-core",
    title: `${SERIES} Core Rulebook`,
    label: `${SERIES} — Core Rulebook`,
    series: SERIES,
    folderName: FOLDER_NAME,
    packName: "Core",
  },
  {
    id: "keepers-elven-rings",
    system: "lotr5e",
    profile: "keepers-elven-rings",
    title: "Keepers of the Elven Rings",
    series: SERIES,
    folderName: FOLDER_NAME,
    packName: "Keepers of the Elven Rings",
  },
  {
    id: "ruins-eriador",
    system: "lotr5e",
    profile: "ruins-eriador",
    title: "Ruins of Eriador",
    series: SERIES,
    folderName: FOLDER_NAME,
    packName: "Ruins of Eriador",
  },
  {
    id: "trials-of-saruman",
    system: "lotr5e",
    profile: "trials-saruman",
    title: "Trials of Saruman",
    series: SERIES,
    folderName: FOLDER_NAME,
    packName: "Trials of Saruman",
  },
];

export function systemById(id) {
  return SYSTEMS.find((s) => s.id === id) ?? null;
}

export function booksForSystem(id) {
  return BOOKS.filter((b) => b.system === id);
}
