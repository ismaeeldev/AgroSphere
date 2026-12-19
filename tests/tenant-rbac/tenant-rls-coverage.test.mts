// Module 16.1 - automated cross-module guard: EVERY tenant-scoped table (a Prisma model with a `tenantId` field) must have
// row level security ENABLED and FORCED plus at least one policy, in the REAL database (read-only catalog queries).
// Run: npx tsx --env-file=.env.local tests/tenant-rbac/tenant-rls-coverage.test.mts
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

// Tables that carry a tenantId but are intentionally NOT forced-RLS (each needs a recorded reason).
const EXEMPT: Record<string, string> = {
  AuditLog: "tenantId nullable; platform rows have no tenant. Policy-based, checked separately below if RLS is on",
};

const root = path.resolve(import.meta.dirname, "..", "..");
const schema = readFileSync(path.join(root, "prisma/schema.prisma"), "utf8");
const models: { name: string; tenantScoped: boolean }[] = [];
for (const m of schema.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)) {
  models.push({ name: m[1], tenantScoped: /^\s*tenantId\s+String/m.test(m[2]) });
}
const scoped = models.filter((m) => m.tenantScoped && m.name !== "Tenant").map((m) => m.name);

const req = createRequire(path.join(root, "package.json"));
const { Pool, neonConfig } = req("@neondatabase/serverless");
neonConfig.webSocketConstructor = WebSocket;
const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
if (!url) throw new Error("no database url in env");
const pool = new Pool({ connectionString: url });
let pass = 0;
const fails: string[] = [];
const ok = (c: boolean, msg: string) => (c ? pass++ : fails.push(msg));
try {
  const cls = await pool.query(
    `select c.relname, c.relrowsecurity rls, c.relforcerowsecurity forced,
            (select count(*)::int from pg_policy p where p.polrelid = c.oid) policies
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'`,
  );
  const byName = new Map<string, { rls: boolean; forced: boolean; policies: number }>(cls.rows.map((r: any) => [r.relname, r]));
  ok(scoped.length >= 30, `expected >=30 tenant-scoped models, found ${scoped.length}`);
  for (const name of scoped) {
    const t = byName.get(name);
    if (!t) { fails.push(`${name}: table missing in DB`); continue; }
    if (EXEMPT[name]) { pass++; continue; }
    ok(t.rls, `${name}: RLS not enabled`);
    ok(t.forced, `${name}: RLS not FORCED`);
    ok(t.policies > 0, `${name}: no policies`);
  }
  // Child tables WITHOUT tenantId but with RLS must still be forced (no half-configured tables).
  for (const [name, t] of byName) {
    if (t.rls && !t.forced && !name.startsWith("_")) fails.push(`${name}: RLS enabled but not forced`);
  }
  const oc = await pool.query(`select count(*)::int n from pg_roles where rolbypassrls and rolname not in ('neondb_owner','neon_superuser','postgres') and rolname !~ '^pg_'`);
  console.log("non-owner BYPASSRLS roles:", oc.rows[0].n);
} finally {
  await pool.end();
}
console.log(`tenant-scoped models checked: ${scoped.length}; assertions passed: ${pass}; failures: ${fails.length}`);
fails.forEach((f) => console.log("FAIL", f));
process.exit(fails.length ? 1 : 0);
