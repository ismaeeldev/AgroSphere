import { PrismaClient } from "@prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";

// Prisma 7 requires an explicit driver adapter for every SQL provider — this
// project uses Neon, so @prisma/adapter-neon (not generic @prisma/adapter-pg).
// PrismaNeon (WebSocket/pooled, backed by neon.Pool) is used rather than the
// alternative PrismaNeonHttp: this project's SRS relies on real multi-step
// interactive transactions (atomic stock decrements, webhook-idempotency
// writes, order-status transitions — see Module 6.4/6.5/8.3's injectable-`tx`
// convention), which Neon's stateless HTTP driver does not support.
//
// This adapter uses the POOLED DATABASE_URL (not DIRECT_URL) — DIRECT_URL is
// reserved for the Prisma CLI's migration commands (see prisma7.config.ts),
// never the running app, per Neon's own pooled-vs-direct guidance.
// This client NEVER connects as platform_analytics_role (the Module 2.6 BYPASSRLS role) — it
// always uses DATABASE_URL's ordinary, RLS-subject credentials. platform_analytics_role is used
// EXCLUSIVELY by a separate, narrowly-scoped connection Module 13 builds for Super Admin's
// cross-tenant aggregate analytics queries (SRS 0.7, SRS 2.4.1/2.4.2) — never mixed into this
// general-purpose client that every other module's ordinary request handling uses. A future
// module must never wire PLATFORM_ANALYTICS_DB_PASSWORD into this file.
const adapter = new PrismaNeon({ connectionString: process.env.DATABASE_URL });

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === "development" ? ["query", "error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
