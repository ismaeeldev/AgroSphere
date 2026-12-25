// Module 14.6 RTO measurement. Times the restore path of a logical backup: download -> verify checksum -> decrypt -> verify
// plaintext -> (optional) pg_restore. Prints seconds per phase and a total to record in docs/backup-disaster-recovery.md s4/s6.
//   Offline rehearsal (no DB/network/secrets):  npx tsx scripts/ops/backup-rto-measure.mts --dry-run [--size-mb=64]
//   Real latest backup (BACKUP_S3_* + BACKUP_ENCRYPTION_KEY set):  npx tsx --env-file=.env.local scripts/ops/backup-rto-measure.mts --latest [--pg-restore=<target url>]
// --pg-restore needs the pg_restore binary; its time is added so the total approximates declared-to-verified RTO.
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { decryptBackup, parseKey, sha256Hex } from "../../lib/backup/crypto";
import { runLogicalBackup, BACKUP_PREFIX, type BackupRecorder } from "../../lib/backup/run";
import { MemoryBackupStorage, storageFromEnv, type BackupStorage } from "../../lib/backup/storage";

const args = process.argv.slice(2);
const flag = (n: string) => args.find((a) => a === `--${n}` || a.startsWith(`--${n}=`));
const val = (n: string) => flag(n)?.split("=")[1];
const secs = (ms: number) => (ms / 1000).toFixed(2) + "s";

let storage: BackupStorage | null;
let key: Buffer;
let key0: string;
if (flag("dry-run")) {
  const mb = Math.max(1, Number(val("size-mb") ?? 64));
  key = randomBytes(32);
  const mem = new MemoryBackupStorage();
  const rec: BackupRecorder = { start: async () => "r", finish: async () => {} };
  const r = await runLogicalBackup({ dump: async () => randomBytes(mb * 1024 * 1024), storage: mem, key: () => key, record: rec });
  if (r.status !== "success") { console.error("FAIL: rehearsal backup failed"); process.exit(1); }
  storage = mem; key0 = "dry-run";
  console.log(`dry-run: synthetic ${mb} MB dump (rehearsal only, not a real RTO)`);
} else if (flag("latest")) {
  storage = storageFromEnv();
  if (!storage) { console.error("FAIL: BACKUP_S3_* not configured"); process.exit(2); }
  key = parseKey(process.env.BACKUP_ENCRYPTION_KEY); key0 = "real";
} else { console.error("usage: backup-rto-measure --dry-run [--size-mb=N] | --latest [--pg-restore=<url>]"); process.exit(2); }

const t0 = Date.now();
const objs = (await storage.list(BACKUP_PREFIX)).filter((o) => o.key.endsWith(".dump.enc")).sort((a, b) => b.lastModified.getTime() - a.lastModified.getTime());
if (!objs.length) { console.error("FAIL: no backups found"); process.exit(1); }
const latest = objs[0];
const manifestKey = latest.key.replace(/\.dump\.enc$/, ".manifest.json");
const manifest = JSON.parse((await storage.get(manifestKey)).toString()) as { sha256: string; plaintextSha256: string };
const tDl0 = Date.now();
const blob = await storage.get(latest.key);
const tDl = Date.now() - tDl0;
if (sha256Hex(blob) !== manifest.sha256) { console.error("FAIL: ciphertext checksum mismatch"); process.exit(1); }
const tDec0 = Date.now();
const plain = decryptBackup(blob, key);
if (sha256Hex(plain) !== manifest.plaintextSha256) { console.error("FAIL: plaintext checksum mismatch"); process.exit(1); }
const tDec = Date.now() - tDec0;

let tRestore = 0;
const target = val("pg-restore");
if (target && key0 === "real") {
  const dir = await mkdtemp(path.join(tmpdir(), "rto-"));
  try {
    const f = path.join(dir, "restore.dump");
    await writeFile(f, plain);
    const t = Date.now();
    const r = spawnSync("pg_restore", ["--no-owner", "--clean", "--if-exists", "-d", target, f], { stdio: "inherit" });
    tRestore = Date.now() - t;
    if (r.status !== 0) { console.error("FAIL: pg_restore exited " + r.status); process.exit(1); }
  } finally { await rm(dir, { recursive: true, force: true }); }
}
const total = Date.now() - t0;
console.log(`backup: ${latest.key} (${(latest.size / 1048576).toFixed(1)} MB encrypted)`);
console.log(`download ${secs(tDl)} | verify+decrypt ${secs(tDec)} | pg_restore ${target ? secs(tRestore) : "skipped"} | TOTAL ${secs(total)}`);
console.log(key0 === "dry-run" ? "Rehearsal only - run with --latest against the real bucket to record RTO." : `Record RTO in docs/backup-disaster-recovery.md s4/s6: ${secs(total)}${target ? "" : " (excludes pg_restore)"}`);
