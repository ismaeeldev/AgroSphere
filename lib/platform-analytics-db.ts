import { PrismaClient } from "@prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";

// BYPASSRLS — use ONLY for narrow, audited cross-tenant aggregate reads, per SRS 0.7. Every
// query here MUST be logged to AuditLog. Never expose individual tenant-scoped row contents
// (e.g. raw Order rows) through this client — aggregate/count/sum only.
//
// This is a SEPARATE Prisma client instance from lib/prisma.ts, connected as
// platform_analytics_role (BYPASSRLS), per Module 2.6's RLS migration. SRS 0.7 states this role
// is reserved for the narrow set of queries backing SRS 2.4.1/2.4.2 (Module 13's cross-tenant
// platform analytics) — this sub-module (5.3) extends that sanctioned-use list by exactly one
// case: SRS 2.2.2's tenant-list order-volume column, which SRS 2.2.2 itself names BYPASSRLS as
// the mechanism for. This resolution is also recorded in PROJECT-STATE.md so Module 13's later
// analytics build treats it as settled, not a newly-discovered question.
//
// Import this client ONLY from getOrderVolumesForTenants in this same file. Never import it
// anywhere else in the codebase — grep for "platform-analytics-db" before adding a new import.
const connectionString = (() => {
  const url = new URL(process.env.DATABASE_URL!);
  url.username = "platform_analytics_role";
  url.password = process.env.PLATFORM_ANALYTICS_DB_PASSWORD!;
  return url.toString();
})();

const adapter = new PrismaNeon({ connectionString });

const globalForAnalytics = globalThis as unknown as { platformAnalyticsDb: PrismaClient };

const platformAnalyticsDb =
  globalForAnalytics.platformAnalyticsDb ??
  new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") globalForAnalytics.platformAnalyticsDb = platformAnalyticsDb;

export { platformAnalyticsDb };
