// SD-408/409: backup retries transient dump failures, fails loudly when exhausted, stores an encrypted asset manifest.
// Run: npx tsx tests/audit/audit-r-backup-retry.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { runLogicalBackup, type BackupDeps, type BackupRecorder } from "../../lib/backup/run";
import { MemoryBackupStorage } from "../../lib/backup/storage";
import { logicalBackupHandler } from "../../lib/inngest/functions/logical-backup";

const rec: BackupRecorder = { start: async () => "r1", finish: async () => undefined };
const key = randomBytes(32);
function deps(dump: () => Promise<Buffer>, extra: Partial<BackupDeps> = {}) {
  const alerts: string[] = [];
  const storage = new MemoryBackupStorage();
  const d: BackupDeps = { dump, storage, key: () => key, record: rec, backoffMs: 0, alert: async (s) => { alerts.push(s); }, ...extra };
  return { d, alerts, storage };
}
describe("backup retry", () => {
  it("transient dump failure is retried and succeeds", async () => {
    let n = 0;
    const { d, alerts } = deps(async () => { if (++n < 3) throw new Error("connection reset"); return Buffer.from("data"); });
    const r = await runLogicalBackup(d);
    assert.equal(r.status, "success"); assert.equal(n, 3); assert.equal(alerts.length, 0);
  });
  it("exhausted retries: failed + alert, and the Inngest handler throws", async () => {
    let n = 0;
    const { d, alerts } = deps(async () => { n++; throw new Error("pg_dump is not available on this host"); });
    const r = await runLogicalBackup(d);
    assert.equal(r.status, "failed"); assert.equal(n, 3); assert.equal(alerts.length, 1);
    await assert.rejects(() => logicalBackupHandler({ step: { run: (_i, fn) => fn() } }, async () => d), /logical backup failed/);
  });
  it("asset manifest is stored encrypted; its failure alerts but keeps the DB backup", async () => {
    const ok = deps(async () => Buffer.from("data"), { assetManifest: async () => Buffer.from('{"assets":[]}') });
    assert.equal((await runLogicalBackup(ok.d)).status, "success");
    assert.ok([...ok.storage.objects.keys()].some((k) => k.endsWith(".assets.enc")));
    const bad = deps(async () => Buffer.from("data"), { assetManifest: async () => { throw new Error("cloudinary 500"); } });
    assert.equal((await runLogicalBackup(bad.d)).status, "success");
    assert.equal(bad.alerts.length, 1);
  });
});
