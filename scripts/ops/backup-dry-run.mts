// Module 14.6 - offline dry-run of the logical-backup pipeline. No database, no network, no secrets: fake dump, local-dir
// storage, throwaway key. Proves dump -> encrypt -> upload -> verify -> prune -> failure alert -> restore-decrypt all work.
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { decryptBackup, sha256Hex } from "../../lib/backup/crypto";
import { runLogicalBackup, pruneBackups, BACKUP_PREFIX, type BackupRecorder } from "../../lib/backup/run";
import { LocalDirBackupStorage, MemoryBackupStorage } from "../../lib/backup/storage";

let failed = 0;
const check = (name: string, ok: boolean) => { console.log(`${ok ? "PASS" : "FAIL"} ${name}`); if (!ok) failed++; };
const runs: Array<{ status: string; error?: string }> = [];
const record: BackupRecorder = { start: async () => "r1", finish: async (_id, r) => { runs.push(r); } };

const dir = await mkdtemp(path.join(tmpdir(), "backup-dry-"));
try {
  const key = randomBytes(32);
  const plain = randomBytes(4096);
  const storage = new LocalDirBackupStorage(dir);
  const alerts: string[] = [];
  const ok = await runLogicalBackup({ dump: async () => plain, storage, key: () => key, record, alert: async (s) => { alerts.push(s); } });
  check("success run", ok.status === "success" && !!ok.objectKey);
  check("restore decrypt roundtrip", ok.objectKey ? decryptBackup(await storage.get(ok.objectKey), key).equals(plain) : false);
  check("manifest checksum", ok.objectKey ? JSON.parse((await storage.get(ok.objectKey.replace(/\.dump\.enc$/, ".manifest.json"))).toString()).plaintextSha256 === sha256Hex(plain) : false);
  const bad = await runLogicalBackup({ dump: async () => { throw new Error("boom postgres://u:p@h/db"); }, storage, key: () => key, record, alert: async (s) => { alerts.push(s); } });
  check("failure recorded + alerted + url redacted", bad.status === "failed" && alerts.length === 1 && !/u:p@/.test(bad.error ?? ""));
  const nostore = await runLogicalBackup({ dump: async () => plain, storage: null, key: () => key, record });
  check("unconfigured storage fails loudly", nostore.status === "failed");
  const mem = new MemoryBackupStorage();
  for (let i = 0; i < 10; i++) { await mem.put(`${BACKUP_PREFIX}${i}.dump.enc`, Buffer.from("x")); mem.objects.get(`${BACKUP_PREFIX}${i}.dump.enc`)!.lastModified = new Date(Date.now() - (100 + i) * 86_400_000); }
  check("prune keeps newest 7", (await pruneBackups(mem, new Date())) === 3 && mem.objects.size === 7);
  await writeFile(path.join(dir, "ok.txt"), "x");
} finally { await rm(dir, { recursive: true, force: true }); }
console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
