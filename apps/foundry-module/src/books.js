export const SERIES = "The Lord of the Rings Roleplaying";
// Sidebar folder label kept short by request (2026-12-26); do not derive
// pack labels from it — short pack names are the packName field below.
export const FOLDER_NAME = "The LOTR Roleplaying 5E";

export const BOOKS = [
  {
    id: "core",
    profile: "lotr-core",
    title: `${SERIES} Core Rulebook`,
    label: `${SERIES} — Core Rulebook`,
    series: SERIES,
    folderName: FOLDER_NAME,
    packName: "Core",
  },
  {
    id: "keepers-elven-rings",
    profile: "keepers-elven-rings",
    title: "Keepers of the Elven Rings",
    series: SERIES,
    folderName: FOLDER_NAME,
    packName: "Keepers of the Elven Rings",
  },
];
