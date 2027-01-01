import { systemById } from "./books.js";

/**
 * Which native rules package this world uses (user request 2026-12-27).
 * Primary path: importing a book stamps its game system into the
 * `system` world setting (main.js enableSystemRules); systems whose
 * sheetMode is "lotr" get the Middle-earth config and sheets. A future
 * system with different character-sheet changes gets its own sheetMode
 * and its own install branch in main.js' init dispatch.
 * Legacy path: the manual "Native LOTR5e rules" world toggle.
 */
export function nativeLotrActive(host = globalThis.game) {
  if (host?.system?.id !== "dnd5e") return false;
  if (host.modules?.get?.("lotr5e")?.active) return false;
  const stamped = String(
    host.settings?.get?.("tomeshare-import", "system") || "",
  );
  if (systemById(stamped)?.sheetMode === "lotr") return true;
  return host.settings?.get?.("tomeshare-import", "nativeLotr") === true;
}
