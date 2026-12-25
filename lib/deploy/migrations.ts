// Module 15.3/15.5 - migration-folder vs _prisma_migrations consistency (pure comparison; the CLI supplies the rows).
// READ-ONLY by construction: nothing here (or in scripts/checks/verify-migrations.mts) ever writes to _prisma_migrations or alters a
// migration file. Known historical anomaly: 20261019100830_add_rls_policies has a checksum that no longer matches its file (the
// file was edited after being applied). It is FLAGGED, never "fixed": editing the checksum row or the file would make a clean
// production history look different from the dev history it was verified against. See docs/go-live-checklist.md section 3.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

export const KNOWN_CHECKSUM_MISMATCH = ["20261019100830_add_rls_policies"] as const;

export interface DiskMigration { name: string; checksum: string }
export interface DbMigration { migration_name: string; checksum: string; finished_at: Date | string | null; rolled_back_at: Date | string | null }

export function readDiskMigrations(migrationsDir: string): DiskMigration[] {
  return readdirSync(migrationsDir)
    .filter((n) => existsSync(path.join(migrationsDir, n, "migration.sql")))
    .sort()
    .map((name) => ({ name, checksum: createHash("sha256").update(readFileSync(path.join(migrationsDir, name, "migration.sql"))).digest("hex") }));
}

export interface MigrationReport {
  onDisk: number;
  inDb: number;
  pending: string[]; // on disk, not in DB (a fresh production DB: all of them)
  unexpectedMismatch: string[]; // checksum differs and NOT the known one
  knownMismatch: string[]; // the allow-listed historical anomaly (flagged, informational)
  unfinished: string[]; // started but not finished, or rolled back
  extraInDb: string[]; // in DB but no folder: history drift
  outOfOrder: string[]; // pending migration sorted BEFORE the newest applied one
  ok: boolean;
}

export function compareMigrations(disk: DiskMigration[], db: DbMigration[]): MigrationReport {
  const byName = new Map(db.map((r) => [r.migration_name, r]));
  const diskNames = new Set(disk.map((d) => d.name));
  const pending: string[] = [], unexpectedMismatch: string[] = [], knownMismatch: string[] = [], unfinished: string[] = [];
  for (const d of disk) {
    const r = byName.get(d.name);
    if (!r) { pending.push(d.name); continue; }
    if (!r.finished_at || r.rolled_back_at) unfinished.push(d.name);
    if (r.checksum !== d.checksum) {
      if ((KNOWN_CHECKSUM_MISMATCH as readonly string[]).includes(d.name)) knownMismatch.push(d.name);
      else unexpectedMismatch.push(d.name);
    }
  }
  const extraInDb = db.map((r) => r.migration_name).filter((n) => !diskNames.has(n)).sort();
  const lastApplied = disk.filter((d) => byName.has(d.name)).map((d) => d.name).sort().pop();
  const outOfOrder = lastApplied ? pending.filter((p) => p < lastApplied) : [];
  return {
    onDisk: disk.length, inDb: db.length, pending, unexpectedMismatch, knownMismatch, unfinished, extraInDb, outOfOrder,
    ok: unexpectedMismatch.length === 0 && unfinished.length === 0 && extraInDb.length === 0 && outOfOrder.length === 0,
  };
}

/** Tables with a tenantId column that are platform configuration with NO RLS by design (see their migration header). Any other table without RLS is a finding. */
export const RLS_EXEMPT_TABLES: readonly string[] = []; // 16.1: FeatureFlagTenantOverride got RLS (20261115110000_feature_flag_override_rls_16_1); no exemptions remain

/** RLS / role objects that are NOT ordinary Prisma-tracked schema and must be confirmed by direct inspection (15.3 test c). */
export const RLS_INSPECTION_SQL = {
  tablesWithoutRls: "SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity = false AND EXISTS (SELECT 1 FROM information_schema.columns k WHERE k.table_schema = 'public' AND k.table_name = c.relname AND k.column_name = 'tenantId') ORDER BY 1",
  policyCount: "SELECT count(*)::int AS n FROM pg_policies WHERE schemaname = 'public'",
  analyticsRole: "SELECT rolbypassrls FROM pg_roles WHERE rolname = 'platform_analytics_role'",
  appUser: "SELECT 1 FROM pg_roles WHERE rolname = 'app_user'",
} as const;
