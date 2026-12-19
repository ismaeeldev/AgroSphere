// Area A, database privilege review (read-only catalog queries): SECURITY DEFINER functions are not callable by PUBLIC and pin search_path;
// platform_analytics_role (BYPASSRLS) is read-only and cannot read credential columns; app_user is not a superuser / BYPASSRLS.
// Run: npx tsx --env-file=.env.local tests/superadmin/superadmin-a-db-privileges.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";

const req = createRequire(path.resolve("package.json"));
const { Pool, neonConfig } = req("@neondatabase/serverless");
neonConfig.webSocketConstructor = WebSocket;
const pool = new Pool({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL });
after(() => pool.end());
const q = async (sql: string, args: unknown[] = []) => (await pool.query(sql, args)).rows as Record<string, unknown>[];

describe("SECURITY DEFINER functions", () => {
  it("none is executable by PUBLIC, all pin a search_path", async () => {
    const fns = await q(`select p.proname, p.oid::regprocedure::text sig, p.proconfig, has_function_privilege('public', p.oid, 'EXECUTE') pub
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosecdef`);
    assert.ok(fns.length >= 5, "found definer functions: " + fns.length);
    const openToPublic = fns.filter((f) => f.pub).map((f) => f.sig);
    const noPath = fns.filter((f) => !((f.proconfig as string[] | null) ?? []).some((c) => c.startsWith("search_path="))).map((f) => f.sig);
    assert.deepEqual(openToPublic, [], "EXECUTE granted to PUBLIC");
    assert.deepEqual(noPath, [], "SECURITY DEFINER without a pinned search_path");
  });
});

describe("roles", () => {
  it("app_user is neither superuser nor BYPASSRLS; only platform_analytics_role (and owners) bypass RLS", async () => {
    const r = await q(`select rolname, rolsuper, rolbypassrls from pg_roles where rolname in ('app_user','platform_analytics_role')`);
    const by = Object.fromEntries(r.map((x) => [x.rolname as string, x]));
    assert.equal(by.app_user?.rolsuper, false);
    assert.equal(by.app_user?.rolbypassrls, false);
    assert.equal(by.platform_analytics_role?.rolsuper, false);
    const others = await q(`select rolname from pg_roles where rolbypassrls and rolname not in ('neondb_owner','neon_superuser','postgres','platform_analytics_role','cloud_admin','neon_service') and rolname !~ '^pg_'`);
    assert.deepEqual(others, []);
  });

  it("platform_analytics_role has no write privilege on any table or column", async () => {
    const t = await q(`select table_name, privilege_type from information_schema.role_table_grants where grantee = 'platform_analytics_role' and privilege_type in ('INSERT','UPDATE','DELETE','TRUNCATE')`);
    assert.deepEqual(t, []);
    const c = await q(`select table_name, column_name, privilege_type from information_schema.column_privileges where grantee = 'platform_analytics_role' and privilege_type in ('INSERT','UPDATE')`);
    assert.deepEqual(c, []);
  });

  it("platform_analytics_role cannot read credential / token / secret columns (User.passwordHash, User.mfaSecret, any token/secret column)", async () => {
    const cols = await q(`select table_name t, column_name c from information_schema.columns where table_schema='public'
      and column_name ~* '(password|secret|token|apikey|api_key)' and column_name not in ('tokenCount')
      and has_column_privilege('platform_analytics_role', format('public.%I', table_name), column_name, 'SELECT')`);
    assert.deepEqual(cols.map((x) => x.t + "." + x.c), [], "BYPASSRLS analytics role can read credential columns");
  });
});

describe("row level security on every table", () => {
  // Tables deliberately without RLS (each needs a reason): identity/infra tables read before any context exists.
  const NO_RLS: Record<string, string> = {
    Tenant: "root identity table", Plan: "public price list", Session: "auth infra, read at login before context", PlatformSettings: "platform singleton", FeatureFlag: "platform config",
    FeatureFlagRollout: "platform config", LegalDocument: "public legal text", MfaRecoveryCode: "consumed at login before any context; hash-only, user-bound", _prisma_migrations: "prisma", Account: "Auth.js adapter table, unused (credentials only)", VerificationToken: "Auth.js adapter table, unused", TenantApplicationDraft: "public signup draft keyed by signed token, no tenant yet", SeedVersion: "platform default-content version history (no PII)",
  };
  it("every public table has forced RLS unless allow-listed; new tables must be listed or protected", async () => {
    const rows = await q(`select c.relname n, c.relrowsecurity rls, c.relforcerowsecurity f from pg_class c join pg_namespace s on s.oid=c.relnamespace where s.nspname='public' and c.relkind='r'`);
    const bad = rows.filter((r) => !(r.rls && r.f) && !NO_RLS[r.n as string]).map((r) => r.n);
    assert.deepEqual(bad, [], "tables without forced RLS that are not allow-listed");
  });
});
