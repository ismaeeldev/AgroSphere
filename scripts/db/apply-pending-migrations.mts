// Go-live helper: apply pending prisma/migrations over the Neon websocket Pool and record them in _prisma_migrations
// (same checksum = sha256 of migration.sql that `prisma migrate deploy` stores). Equivalent to `prisma migrate deploy`
// for hosts where the Prisma CLI cannot reach the DB; either path is fine.
//   npx tsx --env-file=<env> scripts/db/apply-pending-migrations.mts --dry-run     list exactly what would run (writes nothing)
//   npx tsx --env-file=<env> scripts/db/apply-pending-migrations.mts               apply pending migrations in order
//   add --with-manual to ALSO apply prisma/manual-migrations/001 (pgvector column + HNSW + XOR checks) when its objects are missing
// Uses DIRECT_URL (unpooled, owner role). Never touches existing rows (the known checksum mismatch of
// 20261019100830_add_rls_policies is reported by verify-migrations.mts and NEVER altered here). Never prints the URL.
// Manual steps this script does NOT do (see docs/go-live-checklist.md section 3): CREATE EXTENSION vector (before),
// ALTER ROLE app_user / platform_analytics_role passwords (after), role grants beyond the migrations.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Pool, neonConfig } from "@neondatabase/serverless";
import { compareMigrations, readDiskMigrations } from "../../lib/deploy/migrations";

const dryRun = process.argv.includes("--dry-run");
const withManual = process.argv.includes("--with-manual");
const root = path.resolve(import.meta.dirname, "..", "..", "prisma");
const disk = readDiskMigrations(path.join(root, "migrations"));
const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
if (!url) { console.error("DIRECT_URL/DATABASE_URL not set (use --env-file)."); process.exit(2); }
if (typeof WebSocket !== "undefined") neonConfig.webSocketConstructor = WebSocket;
const pool = new Pool({ connectionString: url });
const MANUAL = "001_vector_column_and_identity_xor.sql"; // 002 is obsolete (Module 10.4) and must never run

try {
  const ext = (await pool.query("SELECT 1 FROM pg_extension WHERE extname='vector'")).rowCount === 1;
  const hasTable = (await pool.query("SELECT to_regclass('public._prisma_migrations') AS t")).rows[0].t !== null;
  if (!hasTable) {
    if (dryRun) console.log("DRY-RUN  _prisma_migrations table does not exist: it would be created (Prisma's exact DDL).");
    else await pool.query(`CREATE TABLE "_prisma_migrations" ("id" VARCHAR(36) PRIMARY KEY NOT NULL,"checksum" VARCHAR(64) NOT NULL,"finished_at" TIMESTAMPTZ,"migration_name" VARCHAR(255) NOT NULL,"logs" TEXT,"rolled_back_at" TIMESTAMPTZ,"started_at" TIMESTAMPTZ NOT NULL DEFAULT now(),"applied_steps_count" INTEGER NOT NULL DEFAULT 0)`);
  }
  const rows = hasTable ? (await pool.query('SELECT migration_name, checksum, finished_at, rolled_back_at FROM "_prisma_migrations"')).rows : [];
  const r = compareMigrations(disk, rows);
  if (r.unexpectedMismatch.length || r.unfinished.length || r.extraInDb.length || r.outOfOrder.length) {
    console.error("REFUSING: history is not clean (unexpectedMismatch/unfinished/extraInDb/outOfOrder). Run verify-migrations.mts and resolve by hand.");
    console.error(JSON.stringify({ unexpectedMismatch: r.unexpectedMismatch, unfinished: r.unfinished, extraInDb: r.extraInDb, outOfOrder: r.outOfOrder }));
    process.exit(1);
  }
  const pending = disk.filter((m) => r.pending.includes(m.name));
  console.log(`${dryRun ? "DRY-RUN  " : ""}vector extension present: ${ext}${ext ? "" : "  (run `CREATE EXTENSION IF NOT EXISTS vector;` first; migrations/manual 001 need it)"}`);
  console.log(`${dryRun ? "DRY-RUN  would apply" : "Applying"} ${pending.length} pending migration(s) of ${disk.length}:`);
  pending.forEach((m, i) => console.log(`  ${String(i + 1).padStart(3)}  ${m.name}  (${m.checksum.slice(0, 12)}...)`));
  const manualPath = path.join(root, "manual-migrations", MANUAL);
  const hasEmbedding = (await pool.query(`SELECT 1 FROM information_schema.columns WHERE table_name='DocumentChunk' AND column_name='embedding'`)).rowCount === 1;
  if (withManual) console.log(`${dryRun ? "DRY-RUN  would apply" : "Applying"} manual ${MANUAL}: ${hasEmbedding ? "SKIP, embedding column already exists" : "embedding column + HNSW index + identity XOR checks"}`);
  else if (!hasEmbedding) console.log(`NOTE  manual ${MANUAL} not applied (embedding column missing): re-run with --with-manual after the migrations.`);
  if (dryRun) { console.log("DRY-RUN  nothing written."); process.exit(0); }
  if (!ext && pending.length === disk.length) { console.error("Refusing a fresh-database apply without the vector extension."); process.exit(1); }
  for (const m of pending) {
    const sql = readFileSync(path.join(root, "migrations", m.name, "migration.sql"), "utf8");
    const id = randomUUID();
    await pool.query(`INSERT INTO "_prisma_migrations" (id, checksum, migration_name, started_at, applied_steps_count) VALUES ($1,$2,$3, now(), 0)`, [id, m.checksum, m.name]);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(sql);
      await client.query("COMMIT");
    } catch (e) {
      await client.query("ROLLBACK").catch(() => {});
      await pool.query(`UPDATE "_prisma_migrations" SET logs=$2, rolled_back_at=now() WHERE id=$1`, [id, String((e as Error).message).slice(0, 2000)]);
      console.error(`FAILED  ${m.name}: ${(e as Error).message}`);
      process.exit(1);
    } finally { client.release(); }
    await pool.query(`UPDATE "_prisma_migrations" SET finished_at=now(), applied_steps_count=1 WHERE id=$1`, [id]);
    console.log(`applied ${m.name}`);
  }
  if (withManual && !hasEmbedding) { await pool.query(readFileSync(manualPath, "utf8")); console.log(`applied manual ${MANUAL}`); }
  console.log("Done. Next: ALTER ROLE passwords, then `npx tsx --env-file=<env> scripts/checks/verify-migrations.mts`.");
} finally {
  await pool.end();
}
