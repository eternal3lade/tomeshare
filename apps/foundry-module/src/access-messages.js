const MESSAGES = {
  development:
    "The guided Creator is enabled in this development build. Open it from a character sheet.",
  active:
    "Table membership active. Open the guided Creator from a character sheet.",
  free: "The guided Creator needs a table membership. Manual creation and gameplay remain free.",
  expired:
    "Table membership expired. The GM can renew on Patreon. Existing characters still work.",
  offline:
    "Offline access is active for seven days from the last successful check.",
  unavailable:
    "Membership verification unavailable. Reconnect and try again. Manual creation and gameplay still work.",
};

export function accessMessage(status) {
  return MESSAGES[status] ?? MESSAGES.unavailable;
}
