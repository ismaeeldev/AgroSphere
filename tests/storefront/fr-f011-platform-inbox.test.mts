// F-011 regression: no placeholder inbox in production.
// Run: npx tsx tests/storefront/fr-f011-platform-inbox.test.mts
import { platformInbox } from "../../lib/notifications/platform-inbox";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

check("production without the setting -> null (no placeholder)", platformInbox({ NODE_ENV: "production" }) === null);
check("production with the setting -> that address", platformInbox({ NODE_ENV: "production", PLATFORM_OWNER_NOTIFICATION_EMAIL: " ops@example.com " }) === "ops@example.com");
check("production blank setting -> null", platformInbox({ NODE_ENV: "production", PLATFORM_OWNER_NOTIFICATION_EMAIL: "   " }) === null);
check("development without the setting -> dev placeholder", platformInbox({ NODE_ENV: "development" }) === "owner@agrosphere.com");
check("production never returns the placeholder", platformInbox({ NODE_ENV: "production" }) !== "owner@agrosphere.com");

if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log("all passed");
