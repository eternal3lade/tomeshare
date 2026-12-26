import { readTable } from "./table-membership.js";
import { accessMessage } from "./access-messages.js";
const WEEK = 7 * 86400000;
// Only an outage after a verified active tier may produce an offline snapshot.
export function isEntitled(user, now = Date.now()) {
  const table = readTable(user);
  switch (table?.status) {
    case "development":
      return {
        allowed: true,
        message: accessMessage("development"),
      };
    case "active":
      return { allowed: true, message: accessMessage("active") };
    case "free":
      return { allowed: false, message: accessMessage("free") };
    case "expired":
      return { allowed: false, message: accessMessage("expired") };
    case "offline": {
      const t = table.lastVerified;
      if (Number.isSafeInteger(t) && t > 0 && t <= now && now - t < WEEK)
        return { allowed: true, message: accessMessage("offline") };
      break;
    }
  }
  return { allowed: false, message: accessMessage("unavailable") };
}
