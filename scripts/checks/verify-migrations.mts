// Module 15.3/15.5 - READ-ONLY check of prisma/migrations vs the _prisma_migrations table, plus direct RLS/role inspection.
//   npx tsx --env-file=<env file> scripts/checks/verify-migrations.mts            compare against the DB in DIRECT_URL/DATABASE_URL
//   npx tsx scripts/checks/verify-migrations.mts --list                           ordered migration plan from disk (no DB needed)
// Never writes. The one known checksum mismatch (20261019100830_add_rls_policies) is flagged as KNOWN, never altered.
// Exit 1 on anything unexpected. Against a FRESH production DB before the first deploy, every migration shows as pending (expected).
import path from "node:path";
import { Pool, neonConfig } from "@neondatabase/serverless";
import { KNOWN_CHECKSUM_MISMATCH, RLS_EXEMPT_TABLES, RLS_INSPECTION_SQL, compareMigrations, readDiskMigrations } from "../../lib/deploy/migrations";

const dir = path.resolve(import.meta.dirname, "..", "..", "prisma", "migrations");
const disk = readDiskMigrations(dir);
if (process.argv.includes("--list")) {
  disk.forEach((m, i) => console.log(`${String(i + 1).padStart(3, " ")}  ${m.name}`));
  console.log(`\n${disk.length} migrations, applied in this (lexicographic) order. Known checksum anomaly: ${KNOWN_CHECKSUM_MISMATCH.join(", ")}`);
  process.exit(0);
}
const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
if (!url) {
  console.error("DIRECT_URL/DATABASE_URL not set (use --env-file) or pass --list.");
  process.exit(2);
}
if (typeof WebSocket !== "undefined") neonConfig.webSocketConstructor = WebSocket;
const pool = new Pool({ connectionString: url });
try {
  const hasTable = (await pool.query("SELECT to_regclass('public._prisma_migrations') AS t")).rows[0].t !== null;
  const rows = hasTable ? (await pool.query('SELECT migration_name, checksum, finished_at, rolled_back_at FROM "_prisma_migrations"')).rows : [];
  const r = compareMigrations(disk, rows);
  console.log(JSON.stringify({ onDisk: r.onDisk, inDb: r.inDb, pending: r.pending.length, unexpectedMismatch: r.unexpectedMismatch, knownMismatch: r.knownMismatch, unfinished: r.unfinished, extraInDb: r.extraInDb, outOfOrder: r.outOfOrder }, null, 1));
  if (r.knownMismatch.length) console.log(`NOTE  known checksum mismatch (flagged, NOT altered): ${r.knownMismatch.join(", ")}`);
  let rlsOk = true;
  if (hasTable && rows.length) {
    const noRls = (await pool.query(RLS_INSPECTION_SQL.tablesWithoutRls)).rows.map((x) => x.relname).filter((n: string) => !RLS_EXEMPT_TABLES.includes(n));
    const policies = (await pool.query(RLS_INSPECTION_SQL.policyCount)).rows[0].n;
    const role = (await pool.query(RLS_INSPECTION_SQL.analyticsRole)).rows[0];
    const appUser = (await pool.query(RLS_INSPECTION_SQL.appUser)).rowCount === 1;
    console.log(JSON.stringify({ rls: { tenantTablesWithoutRls: noRls, policies, platform_analytics_role_bypassrls: role ? role.rolbypassrls : null, app_user_exists: appUser } }, null, 1));
    rlsOk = noRls.length === 0 && policies > 0 && role?.rolbypassrls === true && appUser;
    if (!rlsOk) console.log("FAIL  RLS/role objects are not fully present (they come from the RLS migrations and prisma/manual-migrations, not from `prisma migrate deploy` alone).");
  }
  const clean = r.ok && rlsOk;
  console.log(clean ? (r.pending.length ? `OK    history consistent; ${r.pending.length} migration(s) pending.` : "OK    history and RLS objects consistent.") : "FAIL  see findings above.");
  process.exitCode = clean ? 0 : 1;
} finally {
  await pool.end();
}
