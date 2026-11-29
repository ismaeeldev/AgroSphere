import { PrismaClient } from "@prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";
import { logger } from "@/lib/logger";
import { hookPool } from "@/lib/db/pool-hooks";
import { guardPoolErrors } from "@/lib/db/pool-errors";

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
// 14.8: per-instance pool size is tunable without a deploy-time code change (DB_POOL_MAX). Unset = driver default (10), i.e.
// behaviour is unchanged until ops sets it; see docs/performance-budgets.md "Neon pooler sizing" for the recommendation.
const poolMax = Number(process.env.DB_POOL_MAX);
// Idle pooled WebSockets are kept for DB_POOL_IDLE_MS (default 2 min, driver default was 10 s): on a long-lived server each connection
// that idles out costs a fresh TLS + WebSocket + Postgres startup (several ~290 ms round trips) on the next request.
const idleMs = Number(process.env.DB_POOL_IDLE_MS);
const adapterFactory = new PrismaNeon({
  connectionString: process.env.DATABASE_URL,
  idleTimeoutMillis: Number.isInteger(idleMs) && idleMs >= 0 ? idleMs : 120_000,
  ...(Number.isInteger(poolMax) && poolMax > 0 ? { max: poolMax } : {}),
});
// Round-trip reduction + optional DEBUG_DB_TRACE counting: see lib/db/pool-hooks.ts. Hooks the pool the factory creates on connect().
const origConnect = adapterFactory.connect.bind(adapterFactory);
adapterFactory.connect = async () => {
  const a = await origConnect();
  hookPool(a.underlyingDriver() as unknown as Parameters<typeof hookPool>[0]);
  guardPoolErrors(a.underlyingDriver());
  return a;
};
const adapter = adapterFactory;

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient };

function createClient() {
  // emit:"event" (not "stdout"): Prisma's built-in stdout logger prints failing rows / query params / PII straight to
  // stderr, bypassing console redaction. Events are forwarded through the redacting structured logger instead; query
  // events log only duration + a truncated statement (never params).
  const client = new PrismaClient({
    adapter,
    log: [
      { emit: "event", level: "error" },
      { emit: "event", level: "warn" },
      ...(process.env.NODE_ENV === "development" ? ([{ emit: "event", level: "query" }] as const) : []),
    ],
  });
  const c = client as unknown as { $on: (e: string, cb: (ev: { message?: string; target?: string; query?: string; duration?: number }) => void) => void };
  c.$on("error", (e) => logger.error("prisma_error", { target: e.target, message: e.message }));
  c.$on("warn", (e) => logger.warn("prisma_warn", { target: e.target, message: e.message }));
  if (process.env.NODE_ENV === "development") {
    c.$on("query", (e) => logger.debug("prisma_query", { durationMs: e.duration, query: typeof e.query === "string" ? e.query.slice(0, 200) : undefined }));
  }
  return client;
}

export const prisma = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
