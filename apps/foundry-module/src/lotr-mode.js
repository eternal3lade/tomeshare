export function nativeLotrActive(host = globalThis.game) {
  return (
    host?.system?.id === "dnd5e" &&
    !host.modules?.get?.("lotr5e")?.active &&
    host.settings?.get?.("tomeshare-import", "nativeLotr") === true
  );
}
