// Module 14.5 (SRS 5.15.1) - data retention sweep. Five categories, each with its OWN mechanism (not a uniform delete):
//   ChatMessage / ChatSession   24 months  hard-delete (DocumentChunk is never touched)
//   DiagnosisRequest            24 months  Cloudinary image purge + ANONYMIZE the row (no delete)
//   AuditLog                    7 years    hard-delete
//   ImpersonationSession        7 years    hard-delete
// Deliberately NOT touched here: Order/OrderItem (never auto-purged; Module 10.5 erasure), TenantDocument/DocumentChunk
// (no auto-purge), StripeWebhookEvent (owned by Module 8.3's purgeExpiredStripeWebhookEvents - the single purge of that table).
//
// RLS: no new BYPASSRLS use. Tenant-scoped tables are swept one tenant at a time inside withTenantContext (RLS write
// policies apply as for any request); ImpersonationSession and null-tenant AuditLog rows use withPlatformContext, whose
// policies already allow it. Every delete runs in bounded batches (one transaction per batch), so an interrupted run
// simply resumes on the next call: selection is purely predicate-based and every category is idempotent.
import type { Prisma } from "@prisma/client";
import { withPlatformContext, withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";
import { anonymizeDiagnosisRows } from "./anonymize-diagnosis";

const log = createLogger({ job: "dataRetentionSweep" });

export const CHAT_RETENTION_MONTHS = 24;
export const DIAGNOSIS_RETENTION_MONTHS = 24;
export const AUDIT_RETENTION_YEARS = 7;
export const BATCH_SIZE = 1000;
export const MAX_BATCHES_PER_SCOPE = 200; // 200k rows per tenant per category per run; the rest continues tomorrow
export const STALE_RUN_MS = 3 * 3_600_000;
// Each category runs as ONE Inngest step (<= 300 s route ceiling). Stop STARTING new batches after this budget so a first run
// over a large backlog resumes tomorrow instead of timing out mid-batch and re-doing the same batch forever.
export const CATEGORY_BUDGET_MS = 200_000;
export const PURGE_CONCURRENCY = 8; // bounded parallel Cloudinary purges inside one batch (1000 sequential calls would exceed the step ceiling)

export const RETENTION_CATEGORIES = ["ChatMessage", "ChatSession", "DiagnosisRequest", "AuditLog", "ImpersonationSession"] as const;
export type RetentionCategory = (typeof RETENTION_CATEGORIES)[number];
export const CATEGORY_ACTION: Record<RetentionCategory, "deleted" | "anonymized"> = {
  ChatMessage: "deleted",
  ChatSession: "deleted",
  DiagnosisRequest: "anonymized",
  AuditLog: "deleted",
  ImpersonationSession: "deleted",
};

export interface CategoryResult {
  category: RetentionCategory;
  action: "deleted" | "anonymized";
  count: number; // rows actually changed (dry run: rows that WOULD change)
  status: "success" | "failed";
  batches: number;
  skipped?: number; // DiagnosisRequest rows left for the next run because the Cloudinary purge failed
  capped?: boolean; // hit MAX_BATCHES_PER_SCOPE; more remain for the next run
  error?: string;
}

export type ImagePurge = "purged" | "skipped" | "failed";
/** A purge may report the freed bytes (Cloudinary asset size) so the tenant storage counter can be decremented. */
export type ImagePurgeResult = ImagePurge | { status: ImagePurge; bytes?: number };
export interface SweepDeps {
  purgeImage: (url: string) => Promise<ImagePurgeResult>;
  listTenantIds: () => Promise<string[]>;
  /** Test seam, called before every batch. */
  onBatch?: (category: RetentionCategory, scope: string, batchIndex: number) => void | Promise<void>;
}
export interface SweepOptions {
  now?: Date;
  dryRun?: boolean;
  batchSize?: number;
  maxBatches?: number;
  /** Wall-clock budget for the whole category; no new batch starts after it (default CATEGORY_BUDGET_MS). */
  budgetMs?: number;
  deps?: Partial<SweepDeps>;
}

export function subtractMonths(d: Date, months: number): Date {
  const r = new Date(d.getTime());
  const day = r.getUTCDate();
  r.setUTCDate(1);
  r.setUTCMonth(r.getUTCMonth() - months);
  const lastDay = new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + 1, 0)).getUTCDate();
  r.setUTCDate(Math.min(day, lastDay));
  return r;
}
export const cutoffFor = (category: RetentionCategory, now: Date): Date =>
  category === "AuditLog" || category === "ImpersonationSession" ? subtractMonths(now, AUDIT_RETENTION_YEARS * 12) : subtractMonths(now, CHAT_RETENTION_MONTHS);

async function defaultPurgeImage(url: string): Promise<ImagePurgeResult> {
  const [{ parseAuthenticatedUrl, destroyAuthenticated, authenticatedAssetBytes }, { callWithPolicy }, { VENDOR_POLICIES }] = await Promise.all([
    import("@/lib/cloudinary/signed-delivery"),
    import("@/lib/ai/resilience"),
    import("@/lib/ai/vendor-policies"),
  ]);
  if (!parseAuthenticatedUrl(url)) return "skipped"; // not a Cloudinary authenticated asset: nothing to purge
  try {
    const bytes = await authenticatedAssetBytes(url); // read the real size BEFORE the asset is gone (0 if unknown)
    const ok = await callWithPolicy(VENDOR_POLICIES.cloudinary, () => destroyAuthenticated(url), { maxAttempts: 1 });
    return ok ? { status: "purged", bytes } : "failed";
  } catch {
    return "failed";
  }
}

const defaultDeps: SweepDeps = {
  purgeImage: defaultPurgeImage,
  listTenantIds: async () => (await prisma.tenant.findMany({ select: { id: true }, orderBy: { id: "asc" } })).map((t) => t.id),
};

interface Ctx {
  now: Date;
  cutoff: Date;
  dryRun: boolean;
  batchSize: number;
  maxBatches: number;
  deadline: number;
  deps: SweepDeps;
}
interface Acc {
  count: number;
  batches: number;
  skipped: number;
  capped: boolean;
}

/** Runs `batch` until it reports no more rows (or the per-scope cap). `batch` returns {n, more}. */
async function loopBatches(ctx: Ctx, category: RetentionCategory, scope: string, acc: Acc, batch: (i: number) => Promise<{ n: number; more: boolean }>) {
  for (let i = 0; ; i++) {
    if (i >= ctx.maxBatches || Date.now() >= ctx.deadline) {
      acc.capped = true;
      return;
    }
    await ctx.deps.onBatch?.(category, scope, i);
    const { n, more } = await batch(i);
    acc.batches++;
    acc.count += n;
    if (!more) return;
  }
}

// ---- tenant-scoped categories -------------------------------------------------------------------------------------

async function sweepChatMessages(ctx: Ctx, tenantId: string, acc: Acc) {
  const where: Prisma.ChatMessageWhereInput = { createdAt: { lt: ctx.cutoff }, chatSession: { tenantId } };
  if (ctx.dryRun) {
    acc.count += await withTenantContext(tenantId, (tx) => tx.chatMessage.count({ where }));
    return;
  }
  await loopBatches(ctx, "ChatMessage", tenantId, acc, () =>
    withTenantContext(tenantId, async (tx) => {
      const ids = (await tx.chatMessage.findMany({ where, select: { id: true }, orderBy: { id: "asc" }, take: ctx.batchSize })).map((r) => r.id);
      if (ids.length === 0) return { n: 0, more: false };
      const r = await tx.chatMessage.deleteMany({ where: { id: { in: ids } } });
      return { n: r.count, more: ids.length === ctx.batchSize };
    }),
  );
}

async function sweepChatSessions(ctx: Ctx, tenantId: string, acc: Acc) {
  // A session is removed only when it is old AND holds no message at all (a newer message in an old session keeps it).
  // Dry run cannot know the messages are about to go, so it counts "old session with no message newer than the cutoff".
  const where: Prisma.ChatSessionWhereInput = ctx.dryRun
    ? { tenantId, createdAt: { lt: ctx.cutoff }, messages: { none: { createdAt: { gte: ctx.cutoff } } } }
    : { tenantId, createdAt: { lt: ctx.cutoff }, messages: { none: {} } };
  if (ctx.dryRun) {
    acc.count += await withTenantContext(tenantId, (tx) => tx.chatSession.count({ where }));
    return;
  }
  await loopBatches(ctx, "ChatSession", tenantId, acc, () =>
    withTenantContext(tenantId, async (tx) => {
      const ids = (await tx.chatSession.findMany({ where, select: { id: true }, orderBy: { id: "asc" }, take: ctx.batchSize })).map((r) => r.id);
      if (ids.length === 0) return { n: 0, more: false };
      const r = await tx.chatSession.deleteMany({ where: { id: { in: ids } } });
      return { n: r.count, more: ids.length === ctx.batchSize };
    }),
  );
}

const diagnosisWhere = (tenantId: string, cutoff: Date): Prisma.DiagnosisRequestWhereInput => ({
  tenantId,
  createdAt: { lt: cutoff },
  // Candidate = anything not yet fully anonymized. An already-erased row (image gone, userId null, erased tombstone)
  // is excluded, so a re-run (or a row Module 10.5 already unlinked AND whose image is gone) is never re-processed or re-counted.
  OR: [{ imageUrl: { not: null } }, { userId: { not: null } }, { NOT: { anonymousId: { startsWith: "erased-" } } }],
});

/** RAG-2: guided follow-up rows are short-lived (they expire within hours); clear the ones that expired over 14 days ago. Bounded, uncounted housekeeping. */
export const FOLLOWUP_GRACE_DAYS = 14;
async function sweepExpiredFollowups(ctx: Ctx, tenantId: string) {
  const before = new Date(Date.now() - FOLLOWUP_GRACE_DAYS * 86_400_000);
  for (let i = 0; i < 5; i++) {
    const n = await withTenantContext(tenantId, async (tx) => {
      const ids = (await tx.diagnosisFollowup.findMany({ where: { tenantId, expiresAt: { lt: before } }, select: { id: true }, take: ctx.batchSize })).map((r) => r.id);
      if (!ids.length) return 0;
      return (await tx.diagnosisFollowup.deleteMany({ where: { id: { in: ids } } })).count;
    });
    if (n < ctx.batchSize) break;
  }
}

async function sweepDiagnosis(ctx: Ctx, tenantId: string, acc: Acc) {
  const where = diagnosisWhere(tenantId, ctx.cutoff);
  if (!ctx.dryRun) await sweepExpiredFollowups(ctx, tenantId).catch((e) => log.warn?.("followup housekeeping failed", { err: String(e) }));
  if (ctx.dryRun) {
    acc.count += await withTenantContext(tenantId, (tx) => tx.diagnosisRequest.count({ where }));
    return;
  }
  let cursor: string | undefined; // id cursor: rows whose image purge failed stay candidates but must not be re-read this run
  await loopBatches(ctx, "DiagnosisRequest", tenantId, acc, async () => {
    const after = cursor;
    const rows = await withTenantContext(tenantId, (tx) =>
      tx.diagnosisRequest.findMany({
        where: after ? { AND: [where, { id: { gt: after } }] } : where,
        select: { id: true, imageUrl: true },
        orderBy: { id: "asc" },
        take: ctx.batchSize,
      }),
    );
    if (rows.length === 0) return { n: 0, more: false };
    cursor = rows[rows.length - 1].id;
    // Cloudinary calls happen OUTSIDE any DB transaction. A row is anonymized only after its image is confirmed gone,
    // so a vendor failure never loses the reference to an image that still exists.
    const ok: string[] = [];
    let freedBytes = 0;
    const purged: ImagePurgeResult[] = [];
    for (let at = 0; at < rows.length; at += PURGE_CONCURRENCY) {
      purged.push(...(await Promise.all(rows.slice(at, at + PURGE_CONCURRENCY).map((r) => (r.imageUrl ? ctx.deps.purgeImage(r.imageUrl) : ("skipped" as ImagePurgeResult))))));
    }
    for (const [idx, r] of rows.entries()) {
      const raw: ImagePurgeResult = purged[idx];
      const res = typeof raw === "string" ? raw : raw.status;
      if (res === "failed") acc.skipped++;
      else {
        ok.push(r.id);
        if (res === "purged" && typeof raw === "object" && raw.bytes) freedBytes += raw.bytes;
      }
    }
    const n = ok.length
      ? await withTenantContext(tenantId, async (tx) => {
          const changed = await anonymizeDiagnosisRows(tx, ok, { clearImage: true });
          // 14.5: give the freed Cloudinary bytes back to the tenant's storage counter (floored at 0), same transaction.
          if (freedBytes > 0) await tx.$executeRaw`UPDATE "Tenant" SET "storageUsedBytes" = GREATEST(0, "storageUsedBytes" - ${freedBytes}::bigint) WHERE "id" = ${tenantId}`;
          return changed;
        })
      : 0;
    return { n, more: rows.length === ctx.batchSize };
  });
}

async function sweepAuditLogs(ctx: Ctx, tenantId: string | null, acc: Acc) {
  const where: Prisma.AuditLogWhereInput = { tenantId, createdAt: { lt: ctx.cutoff } };
  const run = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) => (tenantId ? withTenantContext(tenantId, fn) : withPlatformContext(fn));
  if (ctx.dryRun) {
    acc.count += await run((tx) => tx.auditLog.count({ where }));
    return;
  }
  await loopBatches(ctx, "AuditLog", tenantId ?? "(platform)", acc, () =>
    run(async (tx) => {
      // 13.5: AuditLog is append-only at the DB level (trigger audit_log_immutable); this transaction-local flag is the ONE delete path.
      await tx.$executeRaw`SELECT set_config('app.audit_retention', 'on', true)`;
      const ids = (await tx.auditLog.findMany({ where, select: { id: true }, orderBy: { id: "asc" }, take: ctx.batchSize })).map((r) => r.id);
      if (ids.length === 0) return { n: 0, more: false };
      const r = await tx.auditLog.deleteMany({ where: { id: { in: ids } } });
      return { n: r.count, more: ids.length === ctx.batchSize };
    }),
  );
}

async function sweepImpersonation(ctx: Ctx, acc: Acc) {
  const where: Prisma.ImpersonationSessionWhereInput = { startedAt: { lt: ctx.cutoff } }; // the table has no createdAt; startedAt is its creation time
  if (ctx.dryRun) {
    acc.count += await withPlatformContext((tx) => tx.impersonationSession.count({ where }));
    return;
  }
  await loopBatches(ctx, "ImpersonationSession", "(platform)", acc, () =>
    withPlatformContext(async (tx) => {
      const ids = (await tx.impersonationSession.findMany({ where, select: { id: true }, orderBy: { id: "asc" }, take: ctx.batchSize })).map((r) => r.id);
      if (ids.length === 0) return { n: 0, more: false };
      const r = await tx.impersonationSession.deleteMany({ where: { id: { in: ids } } }); // Session.impersonationSessionId is ON DELETE SET NULL
      return { n: r.count, more: ids.length === ctx.batchSize };
    }),
  );
}

// ---- public API ---------------------------------------------------------------------------------------------------

/** Runs ONE category across all scopes. Never throws: a failure is recorded on the result and other scopes still run. */
export async function runRetentionCategory(category: RetentionCategory, opts: SweepOptions = {}): Promise<CategoryResult> {
  const deps: SweepDeps = { ...defaultDeps, ...(opts.deps ?? {}) };
  const now = opts.now ?? new Date();
  const ctx: Ctx = { now, cutoff: cutoffFor(category, now), dryRun: opts.dryRun ?? false, batchSize: opts.batchSize ?? BATCH_SIZE, maxBatches: opts.maxBatches ?? MAX_BATCHES_PER_SCOPE, deadline: Date.now() + (opts.budgetMs ?? CATEGORY_BUDGET_MS), deps };
  const acc: Acc = { count: 0, batches: 0, skipped: 0, capped: false };
  const errors: string[] = [];
  const guard = async (scope: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`${scope}: ${msg}`.slice(0, 300));
      log.error("retention_scope_failed", { category, scope, error: msg });
    }
  };
  if (category === "ImpersonationSession") {
    await guard("platform", () => sweepImpersonation(ctx, acc));
  } else {
    let tenantIds: string[] = [];
    await guard("tenant-list", async () => {
      tenantIds = await deps.listTenantIds();
    });
    for (const id of tenantIds) {
      if (category === "ChatMessage") await guard(id, () => sweepChatMessages(ctx, id, acc));
      else if (category === "ChatSession") await guard(id, () => sweepChatSessions(ctx, id, acc));
      else if (category === "DiagnosisRequest") await guard(id, () => sweepDiagnosis(ctx, id, acc));
      else await guard(id, () => sweepAuditLogs(ctx, id, acc));
    }
    if (category === "AuditLog") await guard("platform", () => sweepAuditLogs(ctx, null, acc)); // tenantId IS NULL rows
  }
  // A Cloudinary purge that kept failing must be visible (not silently skipped for weeks): the rows stay candidates and are retried next run.
  if (acc.skipped) errors.push(`${acc.skipped} image purge(s) failed; rows left unanonymized and will be retried`);
  const result: CategoryResult = {
    category,
    action: CATEGORY_ACTION[category],
    count: acc.count,
    status: errors.length ? "failed" : "success",
    batches: acc.batches,
    ...(acc.skipped ? { skipped: acc.skipped } : {}),
    ...(acc.capped ? { capped: true } : {}),
    ...(errors.length ? { error: errors.slice(0, 3).join(" | ").slice(0, 500) } : {}),
  };
  log.info("retention_category_done", { ...result, dryRun: ctx.dryRun });
  return result;
}

/** Claims the single 'running' slot (partial unique index). Returns null when another sweep is genuinely running. */
export async function startRetentionRun(opts: { dryRun?: boolean; trigger?: string; now?: Date } = {}): Promise<string | null> {
  const now = opts.now ?? new Date();
  try {
    return await withPlatformContext(async (tx) => {
      // A run that died without finishing must not block the sweep forever.
      await tx.dataRetentionRun.updateMany({ where: { status: "running", startedAt: { lt: new Date(now.getTime() - STALE_RUN_MS) } }, data: { status: "abandoned", finishedAt: now } });
      const row = await tx.dataRetentionRun.create({ data: { dryRun: opts.dryRun ?? false, trigger: opts.trigger ?? "cron", startedAt: now }, select: { id: true } });
      return row.id;
    });
  } catch (err) {
    if ((err as { code?: string }).code === "P2002") return null; // another sweep holds the lock
    throw err;
  }
}

export function summarizeStatus(results: CategoryResult[]): "success" | "partial_failure" | "failed" {
  const failed = results.filter((r) => r.status === "failed").length;
  if (results.length === 0) return "failed";
  return failed === 0 ? "success" : failed === results.length ? "failed" : "partial_failure";
}

/** Persists results, releases the lock and writes the (hidden) platform audit entry. */
export async function finishRetentionRun(runId: string, results: CategoryResult[], opts: { dryRun?: boolean } = {}) {
  const status = summarizeStatus(results);
  await withPlatformContext(async (tx) => {
    await tx.dataRetentionRun.update({ where: { id: runId }, data: { status, finishedAt: new Date(), results: results as unknown as Prisma.InputJsonValue } });
    if (!opts.dryRun) {
      await tx.auditLog.create({
        data: {
          actorUserId: null,
          actorNameSnapshot: "Data retention job",
          tenantId: null,
          action: AUDIT_ACTIONS.DATA_RETENTION_SWEEP,
          targetType: "DataRetentionRun",
          targetId: runId,
          metadata: { status, counts: Object.fromEntries(results.map((r) => [r.category, r.count])), failed: results.filter((r) => r.status === "failed").map((r) => r.category) },
        },
      });
    }
  });
  log[status === "success" ? "info" : "error"]("retention_run_finished", { runId, status, dryRun: opts.dryRun ?? false, tally: results.map((r) => `${r.category}=${r.count}`).join(" ") });
  return status;
}

/** Whole sweep in-process (used by tests and ad-hoc runs; the Inngest function runs the same pieces as separate steps). */
export async function runDataRetentionSweep(opts: SweepOptions & { trigger?: string } = {}) {
  const runId = await startRetentionRun({ dryRun: opts.dryRun, trigger: opts.trigger ?? "manual", now: opts.now });
  if (!runId) return { skipped: true as const, runId: null, results: [] as CategoryResult[], status: null };
  const results: CategoryResult[] = [];
  try {
    for (const c of RETENTION_CATEGORIES) results.push(await runRetentionCategory(c, opts));
  } catch (err) {
    log.error("retention_run_aborted", { runId, error: err instanceof Error ? err.message : String(err) });
  }
  const status = await finishRetentionRun(runId, results, { dryRun: opts.dryRun }).catch((e) => {
    log.error("retention_finish_failed", { runId, error: e instanceof Error ? e.message : String(e) });
    return null;
  });
  return { skipped: false as const, runId, results, status };
}
