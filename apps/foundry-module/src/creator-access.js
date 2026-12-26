import { readTable } from "./table-membership.js";
const WEEK = 7 * 86400000;
// Only an outage after a verified active tier may produce an offline snapshot.
export function isEntitled(user, now = Date.now()) {
  const table = readTable(user);
  switch (table?.status) {
    case "development":
      return {
        allowed: true,
        message:
          "The guided Creator is enabled in this development build. Open it from a character sheet.",
      };
    case "active":
      return {
        allowed: true,
        message:
          "Table membership active. Open the guided Creator from a character sheet.",
      };
    case "free":
      return {
        allowed: false,
        message:
          "The guided Creator needs a table membership. Manual creation and gameplay remain free.",
      };
    case "expired":
      return {
        allowed: false,
        message:
          "Table membership expired. The GM can renew on Patreon. Existing characters still work.",
      };
    case "offline": {
      const t = table.lastVerified;
      if (Number.isSafeInteger(t) && t > 0 && t <= now && now - t < WEEK)
        return {
          allowed: true,
          message:
            "Offline access is active for seven days from the last successful check.",
        };
      break;
    }
  }
  return {
    allowed: false,
    message:
      "Membership verification unavailable. Reconnect and try again. Manual creation and gameplay still work.",
  };
}
