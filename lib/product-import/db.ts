import { createHash } from "node:crypto";
import { Prisma, type ProductImportStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { IMPORT_LIMITS } from "./constants";
import type { ColumnMapping } from "./mapping";

// Module 12.1 - persistence for import jobs and rows. Every call runs under withTenantContext (RLS).

/**
 * Every statement here is idempotent or atomic (an expired interactive tx rolls back whole), so when the remote
 * DB is slow enough to expire the 15 s transaction (P2028) or conflicts (P2034) we retry with back-off instead
 * of failing the batch. Keep the work inside each tx small (one statement or one 500-row INSERT).
 */
export async function retryTxExpiry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      const code = (e as { code?: string })?.code;
      if (i >= attempts || (code !== "P2028" && code !== "P2034")) throw e;
      await new Promise((r) => setTimeout(r, 250 * i));
    }
  }
}

export const tenantTx: typeof withTenantContext = (tenantId, fn) => retryTxExpiry(() => withTenantContext(tenantId, fn));

export class ActiveImportError extends Error {
  constructor() {
    super("An import is already running for this store.");
    this.name = "ActiveImportError";
  }
}

export interface ImportJobDTO {
  id: string;
  status: ProductImportStatus;
  fileName: string;
  fileSizeBytes: number;
  headers: string[];
  mapping: ColumnMapping | null;
  totalRows: number;
  processedCount: number;
  importedCount: number;
  failedCount: number;
  failureCode: string | null;
  failureMessage: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  heartbeatAt: string;
}

type JobRow = Prisma.ProductImportJobGetPayload<object>;

export function toJobDto(j: JobRow): ImportJobDTO {
  return {
    id: j.id,
    status: j.status,
    fileName: j.fileName,
    fileSizeBytes: j.fileSizeBytes,
    headers: j.headers as string[],
    mapping: (j.mapping as ColumnMapping | null) ?? null,
    totalRows: j.totalRows,
    processedCount: j.processedCount,
    importedCount: j.importedCount,
    failedCount: j.failedCount,
    failureCode: j.failureCode,
    failureMessage: j.failureMessage,
    createdAt: j.createdAt.toISOString(),
    startedAt: j.startedAt?.toISOString() ?? null,
    completedAt: j.completedAt?.toISOString() ?? null,
    heartbeatAt: j.heartbeatAt.toISOString(),
  };
}

export const rowHash = (cells: readonly string[]) => createHash("sha256").update(JSON.stringify(cells)).digest("hex");

const ACTIVE: ProductImportStatus[] = ["queued", "processing"];

export async function findActiveJob(tenantId: string) {
  return tenantTx(tenantId, (tx) => tx.productImportJob.findFirst({ where: { tenantId, status: { in: ACTIVE } } }));
}

/** Persists a freshly parsed upload. Any earlier un-started upload of this tenant is discarded. */
export async function createUploadedJob(
  tenantId: string,
  userId: string | null,
  meta: { fileName: string; fileSizeBytes: number; fileHash: string; headers: string[] },
  rows: string[][],
): Promise<ImportJobDTO> {
  return tenantTx(tenantId, async (tx) => {
    const active = await tx.productImportJob.findFirst({ where: { tenantId, status: { in: ACTIVE } }, select: { id: true } });
    if (active) throw new ActiveImportError();
    await tx.productImportJob.deleteMany({ where: { tenantId, status: "uploaded" } });
    const job = await tx.productImportJob.create({
      data: {
        tenantId,
        createdById: userId,
        fileName: meta.fileName,
        fileSizeBytes: meta.fileSizeBytes,
        fileHash: meta.fileHash,
        headers: meta.headers,
        totalRows: rows.length,
      },
    });
    for (let i = 0; i < rows.length; i += 500) {
      await tx.productImportRow.createMany({
        data: rows.slice(i, i + 500).map((cells, k) => ({
          jobId: job.id,
          tenantId,
          rowNumber: i + k + 1,
          cells,
          rowHash: rowHash(cells),
        })),
      });
    }
    return toJobDto(job);
  });
}

export async function getJob(tenantId: string, jobId: string) {
  return tenantTx(tenantId, (tx) => tx.productImportJob.findFirst({ where: { id: jobId, tenantId } }));
}

export async function getLatestJob(tenantId: string) {
  return tenantTx(tenantId, (tx) => tx.productImportJob.findFirst({ where: { tenantId }, orderBy: { createdAt: "desc" } }));
}

export async function previewRows(tenantId: string, jobId: string, take = 10): Promise<string[][]> {
  const rows = await tenantTx(tenantId, (tx) =>
    tx.productImportRow.findMany({ where: { jobId, tenantId }, orderBy: { rowNumber: "asc" }, take, select: { cells: true } }),
  );
  return rows.map((r) => r.cells as string[]);
}

export async function discardUploadedJob(tenantId: string, jobId: string): Promise<boolean> {
  const r = await tenantTx(tenantId, (tx) => tx.productImportJob.deleteMany({ where: { id: jobId, tenantId, status: "uploaded" } }));
  return r.count > 0;
}

/** uploaded -> queued. The partial unique index turns a second concurrent start into ActiveImportError. */
export async function queueJob(tenantId: string, jobId: string, mapping: ColumnMapping, actor: { id: string; name: string }) {
  try {
    return await tenantTx(tenantId, async (tx) => {
      const res = await tx.productImportJob.updateMany({
        where: { id: jobId, tenantId, status: "uploaded" },
        data: { status: "queued", mapping: mapping as unknown as Prisma.InputJsonValue, queuedAt: new Date(), heartbeatAt: new Date(), attempt: { increment: 1 } },
      });
      if (res.count === 0) return null;
      const job = await tx.productImportJob.findFirstOrThrow({ where: { id: jobId, tenantId } });
      await tx.auditLog.create({
        data: {
          actorUserId: actor.id,
          actorNameSnapshot: actor.name,
          tenantId,
          action: AUDIT_ACTIONS.PRODUCT_IMPORT_STARTED,
          targetType: "ProductImportJob",
          targetId: jobId,
          metadata: { fileName: job.fileName, totalRows: job.totalRows },
        },
      });
      return job;
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw new ActiveImportError();
    throw err;
  }
}

export async function heartbeat(tenantId: string, jobId: string) {
  await tenantTx(tenantId, (tx) =>
    tx.productImportJob.updateMany({ where: { id: jobId, tenantId, status: { in: ACTIVE } }, data: { heartbeatAt: new Date() } }),
  );
}

export async function markProcessing(tenantId: string, jobId: string) {
  await tenantTx(tenantId, (tx) =>
    tx.$executeRaw`UPDATE "ProductImportJob" SET "status" = 'processing', "startedAt" = COALESCE("startedAt", now()), "heartbeatAt" = now() WHERE "id" = ${jobId} AND "tenantId" = ${tenantId} AND "status" IN ('queued', 'processing')`,
  );
}

export async function pendingRows(tenantId: string, jobId: string, take: number) {
  return tenantTx(tenantId, (tx) =>
    tx.productImportRow.findMany({ where: { jobId, tenantId, status: "pending" }, orderBy: { rowNumber: "asc" }, take }),
  );
}

export async function countPending(tenantId: string, jobId: string): Promise<number> {
  return tenantTx(tenantId, (tx) => tx.productImportRow.count({ where: { jobId, tenantId, status: "pending" } }));
}

/** Recomputes the counters FROM THE ROWS (the source of truth), so a replayed batch can never double count. */
export async function syncCounters(tenantId: string, jobId: string) {
  return tenantTx(tenantId, async (tx) => {
    const groups = await tx.productImportRow.groupBy({ by: ["status"], where: { jobId, tenantId }, _count: { _all: true } });
    const n = (s: string) => groups.find((g) => g.status === s)?._count._all ?? 0;
    const importedCount = n("imported");
    const failedCount = n("failed");
    await tx.productImportJob.updateMany({
      where: { id: jobId, tenantId },
      data: { importedCount, failedCount, processedCount: importedCount + failedCount, heartbeatAt: new Date() },
    });
    return { importedCount, failedCount, pending: n("pending") };
  });
}

export async function completeJob(tenantId: string, jobId: string) {
  await syncCounters(tenantId, jobId);
  await tenantTx(tenantId, async (tx) => {
    const res = await tx.productImportJob.updateMany({
      where: { id: jobId, tenantId, status: { in: ACTIVE } },
      data: { status: "completed", completedAt: new Date(), failureCode: null, failureMessage: null },
    });
    if (res.count === 0) return;
    const job = await tx.productImportJob.findFirstOrThrow({ where: { id: jobId, tenantId } });
    await tx.auditLog.create({
      data: {
        actorUserId: job.createdById,
        actorNameSnapshot: "Bulk product import",
        tenantId,
        action: AUDIT_ACTIONS.PRODUCT_IMPORT_COMPLETED,
        targetType: "ProductImportJob",
        targetId: jobId,
        metadata: { totalRows: job.totalRows, imported: job.importedCount, failed: job.failedCount },
      },
    });
  });
}

/**
 * The background service could not be reached right after queueing: nothing has run, so put the job back to
 * "uploaded" (preview step) instead of failing it. The user can then press Import again; failing it would make
 * every retry answer "already started".
 */
export async function unqueueJob(tenantId: string, jobId: string) {
  await tenantTx(tenantId, (tx) =>
    tx.productImportJob.updateMany({
      where: { id: jobId, tenantId, status: "queued" },
      data: { status: "uploaded", queuedAt: null },
    }),
  );
}

export async function failJob(tenantId: string, jobId: string, code: string, message: string) {
  await syncCounters(tenantId, jobId).catch(() => undefined);
  await tenantTx(tenantId, (tx) =>
    tx.productImportJob.updateMany({
      where: { id: jobId, tenantId, status: { in: ["queued", "processing", "uploaded"] } },
      data: { status: "failed", completedAt: new Date(), failureCode: code, failureMessage: message },
    }),
  );
}

/** Rejected rows in row order, keyset-paginated so a 2000-row report never loads at once. */
export async function failedRowsAfter(tenantId: string, jobId: string, afterRowNumber: number, take: number) {
  return tenantTx(tenantId, (tx) =>
    tx.productImportRow.findMany({
      where: { jobId, tenantId, status: "failed", rowNumber: { gt: afterRowNumber } },
      orderBy: { rowNumber: "asc" },
      take,
      select: { rowNumber: true, cells: true, failureReason: true },
    }),
  );
}

export async function categoriesForTenant(tenantId: string) {
  return tenantTx(tenantId, (tx) => tx.category.findMany({ where: { tenantId }, select: { id: true, name: true } }));
}

export async function tenantCurrency(tenantId: string): Promise<string> {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { defaultCurrency: true } });
  return t?.defaultCurrency ?? "USD";
}

export const BATCH_SIZE = IMPORT_LIMITS.batchSize;
