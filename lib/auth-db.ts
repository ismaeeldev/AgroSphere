import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";

// The implementation of the lib/tenant.ts-style helper SRS 0.7's Layer 1 names and Module 2.6's
// own RLS test script assumed would exist by the time Module 3 runs. Named lib/auth-db.ts here
// since this sub-module is the first and only current consumer (the auth config's authorize
// functions) — later modules building their own tenant-scoped queries may consolidate this into
// a shared lib/tenant.ts at that point.
//
// Every tenant-scoped Prisma query MUST go through one of these two wrappers, never a bare
// `prisma.<model>.findFirst(...)` call directly — Module 2.6 enabled Row-Level Security on every
// tenant-scoped table (including User, via its modified nullable-tenantId policy), and a query
// with no app.tenant_id / app.is_platform_context session variable set silently returns ZERO
// ROWS, not an error. This is a correctness requirement, not a convenience wrapper.

export type PrismaTransactionClient = Prisma.TransactionClient;

// Prisma's default maxWait (2000ms, the time allowed to even ACQUIRE a transaction slot — not
// the time the transaction may run once started) is too tight against this environment's real
// Neon pooled-connection latency, confirmed directly: a bare no-op $transaction failed with
// "Unable to start a transaction in the given time" (P2028) using the defaults, and succeeded
// immediately once maxWait/timeout were both raised. Same category of fix as Module 2.7's
// seed-transaction timeout. Every tenant-scoped request in this project goes through one of
// these two wrappers, so a too-tight default here would intermittently fail ordinary logins.
const TRANSACTION_OPTIONS = { maxWait: 15_000, timeout: 15_000 };

// Module 5.4 note: SRS 0.7 describes impersonation as working "entirely within the normal RLS
// boundary by setting app.tenant_id to the impersonated tenant" — this function needs NO
// impersonation-specific branch to satisfy that, because lib/auth/tenant-auth.ts's session
// callback already resolves session.user.tenantId to the IMPERSONATED tenant's id (not the
// admin's own, always-null, tenantId) whenever session.user.isImpersonation is true. Every future
// Dashboard route calling withTenantContext(session.user.tenantId, ...) is therefore already
// correctly scoped to the impersonated tenant with zero special-casing at this call site — the
// branching happens once, upstream, at session-construction time, not scattered across every
// query site that happens to read session.user.tenantId.
export async function withTenantContext<T>(
  tenantId: string,
  fn: (tx: PrismaTransactionClient) => Promise<T>,
  // Optional per-call override for the rare long-running, many-statement transaction (e.g. the tenant hard-delete purge).
  // Everything else keeps the default 15 s.
  options?: { timeout?: number; maxWait?: number }
): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      // set_config(), not `SET LOCAL app.tenant_id = ${tenantId}` — Postgres's SET LOCAL does not
      // accept a bind parameter, only set_config() does (confirmed during Module 2.6/2.7's build).
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
      return fn(tx);
    },
    options ? { ...TRANSACTION_OPTIONS, ...options } : TRANSACTION_OPTIONS
  );
}

export async function withPlatformContext<T>(fn: (tx: PrismaTransactionClient) => Promise<T>): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      // Deliberately does NOT set app.tenant_id at all — the modified User RLS policy treats
      // (tenantId IS NULL AND app.is_platform_context = 'true') as its own, separate visibility
      // branch, independent of the tenant-scoped branch above.
      await tx.$executeRaw`SELECT set_config('app.is_platform_context', 'true', true)`;
      return fn(tx);
    },
    TRANSACTION_OPTIONS
  );
}

// A genuine chicken-and-egg problem surfaced during this sub-module's build: @auth/prisma-
// adapter's `getSessionAndUser(sessionToken)` joins Session -> User with NO tenant context set
// (it can't know the tenant ahead of resolving the user), and User's RLS policy (Module 2.6)
// blocks that join unconditionally — confirmed directly: the join returned `user: null` even for
// a real, valid session, because neither app.tenant_id nor app.is_platform_context was set at
// the time the adapter's own query ran.
//
// `SET LOCAL row_security = off` is NOT a usable escape here — confirmed directly: Postgres only
// allows a non-owner, non-superuser role (app_user) to do this on a table with FORCE ROW LEVEL
// SECURITY if it owns the table or is a superuser, neither of which app_user is by design. A
// full BYPASSRLS grant on app_user would defeat Module 2.6's entire fix. The right-sized
// resolution is a single-purpose SQL function, `get_user_tenant_context(user_id)`, created
// `SECURITY DEFINER` (runs with the function owner's — neondb_owner's — privileges, bypassing
// RLS for exactly this one narrow lookup) and granted EXECUTE to app_user. It returns ONLY
// tenantId, nothing else — this is intentionally much narrower than platform_analytics_role's
// BYPASSRLS, which can read full row contents across every table.
export async function resolveUserTenantId(userId: string): Promise<string | null> {
  const rows = await prisma.$queryRaw<{ tenant_id: string | null }[]>`
    SELECT * FROM get_user_tenant_context(${userId})
  `;
  return rows[0]?.tenant_id ?? null;
}
