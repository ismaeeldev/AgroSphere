// Module 14.6 (SRS 5.12) - scheduled logical backup. dump -> encrypt -> upload (+ manifest) -> verify by re-download
// (checksum + decrypt + plaintext checksum) -> prune by retention -> record BackupRun -> alert staff on failure.
// Nothing here logs or returns a connection string, key or credential; errors are reduced to a safe message.
import { spawn } from "node:child_process";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { withPlatformContext } from "@/lib/auth-db";
import { createLogger } from "@/lib/logger";
import { decryptBackup, encryptBackup, parseKey, sha256Hex } from "./crypto";
import { storageFromEnv, type BackupStorage } from "./storage";

const log = createLogger({ job: "logicalBackup" });
export const BACKUP_PREFIX = "agrosphere/db/";
export const BACKUP_RETENTION_DAYS = 35;
export const BACKUP_MIN_KEEP = 7;
export const BACKUP_STALE_HOURS = 36;

export interface BackupRecorder {
  start(trigger: string): Promise<string>;
  finish(id: string, r: { status: "success" | "failed"; sizeBytes?: number; objectKey?: string; checksum?: string; verified?: boolean; prunedCount?: number; error?: string }): Promise<void>;
}
export interface BackupDeps {
  dump: () => Promise<Buffer>;
  storage: BackupStorage | null;
  key: () => Buffer;
  now?: () => Date;
  alert?: (subject: string, lines: string[]) => Promise<void>;
  record?: BackupRecorder;
  /** SD-409 optional Cloudinary asset manifest (best effort, never blocks the DB backup). */
  assetManifest?: () => Promise<Buffer | null>;
  /** Retry backoff in ms (tests pass 0). */
  backoffMs?: number;
}

/** SD-408: transient dump/upload failures (Neon reset, S3 5xx) are retried 3 times with backoff before the run is declared failed. */
export async function withRetry<T>(fn: () => Promise<T>, attempts = 3, backoffMs = 2000): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try { return await fn(); } catch (e) {
      last = e;
      if (i < attempts - 1 && backoffMs > 0) await new Promise((r) => setTimeout(r, backoffMs * 2 ** i));
    }
  }
  throw last;
}
export interface BackupResult { status: "success" | "failed"; objectKey?: string; sizeBytes?: number; error?: string }

const safeMsg = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, "[url]").slice(0, 200);

export const objectKeyFor = (d: Date) => `${BACKUP_PREFIX}${d.toISOString().replace(/[:.]/g, "-")}.dump.enc`;

/** Deletes backups older than the retention window, always keeping the newest BACKUP_MIN_KEEP. Returns deleted count. */
export async function pruneBackups(storage: BackupStorage, now: Date, days = BACKUP_RETENTION_DAYS, minKeep = BACKUP_MIN_KEEP): Promise<number> {
  const objs = (await storage.list(BACKUP_PREFIX)).filter((o) => o.key.endsWith(".dump.enc")).sort((a, b) => b.lastModified.getTime() - a.lastModified.getTime());
  const cutoff = now.getTime() - days * 86_400_000;
  let n = 0;
  for (const o of objs.slice(minKeep)) {
    if (o.lastModified.getTime() < cutoff) {
      await storage.delete(o.key);
      await storage.delete(o.key.replace(/\.dump\.enc$/, ".manifest.json")).catch(() => undefined);
      await storage.delete(o.key.replace(/\.dump\.enc$/, ".assets.enc")).catch(() => undefined);
      n++;
    }
  }
  return n;
}

export async function runLogicalBackup(deps: BackupDeps, trigger = "cron"): Promise<BackupResult> {
  const now = deps.now ?? (() => new Date());
  const rec = deps.record ?? dbRecorder;
  // 14.6 R64: a recorder that cannot start (DB down) must not turn into an unhandled throw with NO alert; the run
  // continues untracked-and-failing below (the dump itself needs the DB too) and the failure path alerts staff.
  let id: string | null = null;
  let startError: unknown = null;
  try {
    id = await rec.start(trigger);
  } catch (e) {
    startError = e;
  }
  try {
    if (startError) throw new Error(`backup run could not be recorded: ${safeMsg(startError)}`);
    if (!deps.storage) throw new Error("backup storage is not configured (BACKUP_S3_* env missing)");
    const key = deps.key();
    const plain = await withRetry(() => deps.dump(), 3, deps.backoffMs ?? 2000);
    if (plain.length === 0) throw new Error("dump produced no data");
    const blob = encryptBackup(plain, key);
    const checksum = sha256Hex(blob);
    const objectKey = objectKeyFor(now());
    const storage = deps.storage;
    await withRetry(() => storage.put(objectKey, blob), 3, deps.backoffMs ?? 2000);
    await deps.storage.put(
      objectKey.replace(/\.dump\.enc$/, ".manifest.json"),
      Buffer.from(JSON.stringify({ createdAt: now().toISOString(), sizeBytes: blob.length, sha256: checksum, plaintextSha256: sha256Hex(plain), format: "pg_dump -Fc, AES-256-GCM (AGB1)" })),
    );
    if (deps.assetManifest) {
      try {
        const m = await deps.assetManifest();
        if (m) await storage.put(objectKey.replace(/\.dump\.enc$/, ".assets.enc"), encryptBackup(m, key));
      } catch (e) {
        log.error("asset_manifest_failed", { error: safeMsg(e) });
        await deps.alert?.("Cloudinary asset manifest FAILED", [`The DB backup succeeded but the Cloudinary asset manifest failed: ${safeMsg(e)}`]).catch(() => undefined);
      }
    }
    const back = await deps.storage.get(objectKey);
    if (sha256Hex(back) !== checksum) throw new Error("verification failed: uploaded checksum mismatch");
    if (sha256Hex(decryptBackup(back, key)) !== sha256Hex(plain)) throw new Error("verification failed: decrypted content mismatch");
    const prunedCount = await pruneBackups(deps.storage, now()).catch((e) => {
      log.error("backup_prune_failed", { error: safeMsg(e) });
      return 0;
    });
    await rec.finish(id as string, { status: "success", sizeBytes: blob.length, objectKey, checksum, verified: true, prunedCount });
    log.info("backup_succeeded", { id, sizeBytes: blob.length, prunedCount });
    return { status: "success", objectKey, sizeBytes: blob.length };
  } catch (e) {
    const error = safeMsg(e);
    if (id) await rec.finish(id, { status: "failed", error }).catch(() => undefined);
    log.error("backup_failed", { id, error });
    await deps
      .alert?.("Logical backup FAILED", [`The scheduled logical backup failed: ${error}`, "See docs/backup-disaster-recovery.md and /super-admin/observability."])
      .catch((ae) => log.error("backup_alert_failed", { error: safeMsg(ae) }));
    return { status: "failed", error };
  }
}

/**
 * libpq does NOT expand a connection URL placed in PGDATABASE (found by the 2026-11-16 real drill: pg_dump fell back to the local
 * socket), so the URL is split into PGHOST/PGPORT/PGUSER/PGPASSWORD/PGDATABASE/PGSSLMODE/PGCHANNELBINDING. Env only, never argv.
 */
export function pgEnvFromUrl(url: string): Record<string, string> {
  const u = new URL(url);
  const out: Record<string, string> = { PGHOST: u.hostname, PGPORT: u.port || "5432", PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: decodeURIComponent(u.pathname.replace(/^\//, "")) };
  const ssl = u.searchParams.get("sslmode");
  if (ssl) out.PGSSLMODE = ssl;
  const cb = u.searchParams.get("channel_binding");
  if (cb) out.PGCHANNELBINDING = cb;
  return out;
}

/** Real dump: pg_dump -Fc against BACKUP_DATABASE_URL (dedicated read-only role; falls back to DIRECT_URL). Credentials go via PG* env, never argv. */
export function pgDumpSource(env: NodeJS.ProcessEnv = process.env): () => Promise<Buffer> {
  return () =>
    new Promise((resolve, reject) => {
      const url = env.BACKUP_DATABASE_URL || env.DIRECT_URL;
      if (!url) return reject(new Error("no database URL configured for backup"));
      const bin = env.BACKUP_PG_DUMP_PATH || "pg_dump";
      // Windows refuses to spawn .cmd/.bat wrappers (e.g. the Docker pg_dump wrapper) without a shell; the URL stays in env, never argv.
      const p = spawn(/*turbopackIgnore: true*/ bin, ["-Fc", "--no-owner"], { env: { ...process.env, ...pgEnvFromUrl(url) }, stdio: ["ignore", "pipe", "pipe"], shell: /\.(cmd|bat)$/i.test(bin) });
      const out: Buffer[] = [];
      let errLen = 0;
      p.stdout.on("data", (d: Buffer) => out.push(d));
      p.stderr.on("data", (d: Buffer) => { errLen += d.length; });
      p.on("error", () => reject(new Error("pg_dump is not available on this host")));
      p.on("close", (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(`pg_dump exited with code ${code} (${errLen} bytes of stderr suppressed)`))));
    });
}

export const dbRecorder: BackupRecorder = {
  async start(trigger) {
    const row = await withPlatformContext((tx) => tx.backupRun.create({ data: { trigger } }));
    return row.id;
  },
  async finish(id, r) {
    await withPlatformContext(async (tx) => {
      await tx.backupRun.update({
        where: { id },
        data: { status: r.status, finishedAt: new Date(), sizeBytes: r.sizeBytes ?? null, objectKey: r.objectKey ?? null, checksum: r.checksum ?? null, verified: r.verified ?? false, prunedCount: r.prunedCount ?? 0, error: r.error ?? null },
      });
      await tx.auditLog.create({
        data: { actorUserId: null, actorNameSnapshot: "Backup job", tenantId: null, action: AUDIT_ACTIONS.BACKUP_RUN, targetType: "BackupRun", targetId: id, metadata: { status: r.status, sizeBytes: r.sizeBytes ?? null } },
      });
    });
  },
};

export async function realDeps(env: NodeJS.ProcessEnv = process.env): Promise<BackupDeps> {
  const { sendIncidentStaffAlert } = await import("@/lib/observability/notify");
  const { cloudinaryLister, buildAssetManifest } = await import("./assets-manifest");
  const lister = cloudinaryLister();
  return { assetManifest: lister ? async () => { const m = await buildAssetManifest(lister); return Buffer.from(JSON.stringify({ createdAt: new Date().toISOString(), truncated: m.truncated, count: m.rows.length, assets: m.rows })); } : undefined, dump: pgDumpSource(), storage: storageFromEnv(env), key: () => parseKey(env.BACKUP_ENCRYPTION_KEY), alert: (subject, lines) => sendIncidentStaffAlert({ subject, lines }) };
}

export interface BackupSummary {
  lastSuccess: { at: string; sizeBytes: number | null } | null;
  lastRun: { status: string; at: string; error: string | null } | null;
  stale: boolean;
}
export async function getBackupSummary(now = new Date()): Promise<BackupSummary> {
  const [ok, last] = await withPlatformContext((tx) =>
    Promise.all([tx.backupRun.findFirst({ where: { status: "success" }, orderBy: { startedAt: "desc" } }), tx.backupRun.findFirst({ orderBy: { startedAt: "desc" } })]),
  );
  return {
    lastSuccess: ok ? { at: (ok.finishedAt ?? ok.startedAt).toISOString(), sizeBytes: ok.sizeBytes } : null,
    lastRun: last ? { status: last.status, at: last.startedAt.toISOString(), error: last.error } : null,
    stale: !ok || now.getTime() - (ok.finishedAt ?? ok.startedAt).getTime() > BACKUP_STALE_HOURS * 3_600_000,
  };
}
