// Module 14.6 - REAL backup + restore drill using Docker (no local PostgreSQL client tools needed).
// Run (from the app folder):  npx tsx --env-file=.env.local scripts/ops/backup-drill-docker.mts [--image=pgvector/pgvector:pg18] [--keep]
// Needs: Docker running and the image present locally. The image MUST match the Neon server major version (Neon is PG 18: pg_dump refuses a version mismatch) and include pgvector (DocumentChunk.embedding); pgvector/pgvector:pg18 does both (`docker pull` once).
// DIRECT_URL (or BACKUP_DATABASE_URL) in env. The source database is only READ (pg_dump + count queries).
// Steps: 1 wrapper pg_dump.cmd (docker run) -> 2 local storage + throwaway key (memory only) -> 3 runLogicalBackup (dump, AES-256-GCM,
// manifest, re-download verify, prune) -> 4 decrypt + pg_restore into a capped scratch container -> 5 compare counts/RLS/policies/
// SECURITY DEFINER functions/indexes/migrations -> 6 remove container, wrapper and local files. Secrets are never printed.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { runLogicalBackup, pgDumpSource, type BackupRecorder } from "../../lib/backup/run";
import { LocalDirBackupStorage } from "../../lib/backup/storage";
import { decryptBackup, parseKey, sha256Hex } from "../../lib/backup/crypto";

const arg = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split("=")[1];
const IMAGE = arg("image") ?? "pgvector/pgvector:pg18";
const KEEP = process.argv.includes("--keep");
const root = path.resolve(import.meta.dirname, "..", "..");
const url = process.env.BACKUP_DATABASE_URL || process.env.DIRECT_URL;
if (!url) throw new Error("no BACKUP_DATABASE_URL / DIRECT_URL in env");
const redact = (s: string) => s.split(url).join("[url]").replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, "[url]");
const sh = (cmd: string, args: string[], input?: string) => execFileSync(cmd, args, { encoding: "utf8", input, maxBuffer: 64 << 20, stdio: ["pipe", "pipe", "pipe"] });
const secs = (ms: number) => Math.round(ms) / 1000;

const work = mkdtempSync(path.join(os.tmpdir(), "agro-drill-"));
const container = `agro-drill-${randomBytes(3).toString("hex")}`;
const pgPassword = randomBytes(18).toString("base64url");
const report: Record<string, unknown> = {};
let started = false;

// ---- source (read-only) -------------------------------------------------------------------------------------------
const req = createRequire(path.join(root, "package.json"));
const { Pool, neonConfig } = req("@neondatabase/serverless");
neonConfig.webSocketConstructor = WebSocket;
const pool = new Pool({ connectionString: url });
const TABLES = ["Tenant", "Order", "Product", "User", "AuditLog", "DocumentChunk", "Session", "StripeWebhookEvent", "_prisma_migrations"];
const FP = {
  rls: `select c.relname||':'||c.relrowsecurity||':'||c.relforcerowsecurity||':'||(select count(*) from pg_policy p where p.polrelid=c.oid) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' order by 1`,
  policies: `select count(*) from pg_policy p join pg_class c on c.oid=p.polrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public'`,
  secdef: `select string_agg(proname, ',' order by proname) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and prosecdef`,
  indexes: `select count(*) from pg_indexes where schemaname='public'`,
  tables: `select count(*) from pg_tables where schemaname='public'`,
};
const srcQ = async (sql: string) => (await pool.query(sql)).rows.map((r: Record<string, unknown>) => String(Object.values(r)[0]));
const snapshot = async (q: (sql: string) => Promise<string[]>) => {
  const counts: Record<string, string> = {};
  for (const t of TABLES) counts[t] = (await q(`select count(*) from "${t}"`))[0];
  const fp: Record<string, string[]> = {};
  for (const [k, sql] of Object.entries(FP)) fp[k] = await q(sql);
  return { counts, fp };
};
const dockerQ = async (sql: string) => sh("docker", ["exec", "-i", container, "psql", "-U", "postgres", "-d", "drill", "-tA", "-v", "ON_ERROR_STOP=1", "-c", sql]).trim().split("\n").filter(Boolean);

try {
  sh("docker", ["version", "--format", "{{.Server.Version}}"]);
  sh("docker", ["image", "inspect", IMAGE]);

  // 1) wrapper: pg_dump.cmd -> docker run (URL forwarded by env name only, never echoed)
  const bin = path.join(work, "bin");
  mkdirSync(bin);
  const wrapper = path.join(bin, "pg_dump.cmd");
  writeFileSync(wrapper, `@echo off\r\ndocker run --rm -i -e PGHOST -e PGPORT -e PGUSER -e PGPASSWORD -e PGDATABASE -e PGSSLMODE -e PGCHANNELBINDING ${IMAGE} pg_dump %*\r\n`);
  process.env.BACKUP_PG_DUMP_PATH = wrapper;

  // 2) local storage + throwaway key (memory only)
  const key = randomBytes(32).toString("base64");
  process.env.BACKUP_ENCRYPTION_KEY = key;
  const storeDir = path.join(work, "backups");
  const storage = new LocalDirBackupStorage(storeDir);

  // 3) source counts immediately before dumping, then the real run
  const before = await snapshot(srcQ);
  const runs: { status: string; sizeBytes?: number; objectKey?: string; verified?: boolean; prunedCount?: number; error?: string }[] = [];
  const memRecorder: BackupRecorder = { start: async () => "drill-run", finish: async (_id, r) => void runs.push(r) };
  const t0 = Date.now();
  const res = await runLogicalBackup({ dump: pgDumpSource(), storage, key: () => parseKey(process.env.BACKUP_ENCRYPTION_KEY), record: memRecorder }, "drill");
  const backupMs = Date.now() - t0;
  if (res.status !== "success" || !res.objectKey) throw new Error(`backup failed: ${redact(res.error ?? "unknown")}`);
  const after = await snapshot(srcQ);
  const manifest = JSON.parse((await storage.get(res.objectKey.replace(/\.dump\.enc$/, ".manifest.json"))).toString());
  const blob = await storage.get(res.objectKey);
  const plain = decryptBackup(blob, parseKey(key));
  Object.assign(report, { backupSeconds: secs(backupMs), encryptedBytes: blob.length, plainBytes: plain.length, manifestKeys: Object.keys(manifest), verified: runs[0]?.verified, prunedCount: runs[0]?.prunedCount, dumpAgeAtRestoreStartSeconds: 0 });
  if (sha256Hex(blob) !== manifest.sha256 || sha256Hex(plain) !== manifest.plaintextSha256) throw new Error("manifest checksum mismatch");

  // 4) restore into a capped scratch container
  const tR = Date.now();
  sh("docker", ["run", "-d", "--name", container, "--memory", "768m", "-e", `POSTGRES_PASSWORD=${pgPassword}`, "-e", "POSTGRES_DB=drill", IMAGE]);
  started = true;
  for (let i = 0; ; i++) {
    try { sh("docker", ["exec", container, "psql", "-U", "postgres", "-d", "drill", "-tAc", "select 1"]); break; } catch { if (i > 60) throw new Error("scratch postgres did not become ready"); await new Promise((r) => setTimeout(r, 1000)); }
  }
  // placeholder roles referenced by GRANT / POLICY (pg_dump -Fc has no globals)
  const roles = await srcQ(`select r.rolname||'|'||r.rolbypassrls from pg_roles r where r.rolname !~ '^(pg_|postgres$)' and (r.rolname in (select (aclexplode(relacl)).grantee::regrole::text from pg_class where relacl is not null) or r.rolname in (select (aclexplode(proacl)).grantee::regrole::text from pg_proc where proacl is not null) or r.oid in (select unnest(polroles) from pg_policy) or r.rolname in ('app_user','platform_analytics_role','neon_superuser','neondb_owner'))`);
  for (const r of roles) {
    const [name, bypass] = r.split("|");
    if (!/^[a-z_][a-z0-9_]*$/i.test(name)) continue;
    sh("docker", ["exec", container, "psql", "-U", "postgres", "-d", "drill", "-c", `CREATE ROLE "${name}" NOLOGIN${bypass === "true" ? " BYPASSRLS" : ""}`]);
  }
  report.placeholderRoles = roles.map((r) => r.split("|")[0]);
  // decrypt with the project helper, stream into pg_restore inside the container
  const restore = spawn("docker", ["exec", "-i", container, "pg_restore", "-U", "postgres", "-d", "drill", "--no-owner"], { stdio: ["pipe", "ignore", "pipe"] });
  let stderr = "";
  restore.stderr.on("data", (d: Buffer) => (stderr += d.toString()));
  restore.stdin.end(decryptBackup(await storage.get(res.objectKey), parseKey(key)));
  const code: number = await new Promise((r) => restore.on("close", (c) => r(c ?? -1)));
  const restoreMs = Date.now() - tR;
  const errLines = stderr.split("\n").filter((l) => /error/i.test(l)).map((l) => redact(l).slice(0, 220));
  Object.assign(report, { restoreSeconds: secs(restoreMs), pgRestoreExit: code, pgRestoreErrors: errLines.length, firstErrors: errLines.slice(0, 8) });

  // 5) verify
  const restored = await snapshot(dockerQ);
  const cmp = TABLES.map((t) => ({ table: t, source: before.counts[t], sourceAfter: after.counts[t], restored: restored.counts[t] }));
  const fpDiff = Object.keys(FP).filter((k) => JSON.stringify(after.fp[k]) !== JSON.stringify(restored.fp[k]));
  report.counts = cmp;
  report.fingerprintMismatches = fpDiff;
  report.restored = { tables: restored.fp.tables[0], policies: restored.fp.policies[0], indexes: restored.fp.indexes[0], secdef: restored.fp.secdef[0] };
  report.source = { tables: after.fp.tables[0], policies: after.fp.policies[0], indexes: after.fp.indexes[0], secdef: after.fp.secdef[0] };
  const VOLATILE = new Set(["AuditLog", "Session"]); // other agents write to the dev DB while the drill runs: tolerate small drift there only
  report.countsEqual = cmp.every((c) => (VOLATILE.has(c.table) ? Math.abs(Number(c.restored) - Number(c.source)) <= 10 : c.restored === c.sourceAfter && c.restored === c.source));
  report.rpoSecondsDumpToVerify = secs(Date.now() - t0 - restoreMs);
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = report.countsEqual && fpDiff.length === 0 ? 0 : 1;
} catch (e) {
  console.error("DRILL FAILED:", redact(e instanceof Error ? e.message : String(e)));
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = 1;
} finally {
  await pool.end().catch(() => undefined);
  if (!KEEP) {
    if (started) { try { sh("docker", ["rm", "-f", "-v", container]); } catch { /* already gone */ } }
    rmSync(work, { recursive: true, force: true });
  } else console.log(`kept: container ${container}, files in ${work}`);
}
