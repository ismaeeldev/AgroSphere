import { Prisma } from "@prisma/client";
import { withTenantContext } from "@/lib/auth-db";
import { mapLimit } from "@/lib/ai/resilience";
import { createProductInTx } from "@/lib/product-create";
import { IMPORT_LIMITS } from "./constants";
import * as db from "./db";
import { fetchFailure, REASONS, RowFailure } from "./failures";
import { extractRecord, type ColumnMapping } from "./mapping";
import { IMAGE_TYPES, LABEL_TYPES } from "./media";
import { fetchPublicFile, type FetchDeps, type FetchedFile } from "./safe-fetch";
import { finalizeInput, prepareRow, type RowContext } from "./row-validate";
import { assetPublicId, realStorage, type ImportStorage } from "./storage";

// Module 12.1 - the import engine. processNextBatch() is what each Inngest step runs; it is safe to
// run any number of times for the same job (replays, sweeper re-queues, retries):
//   * only rows still `pending` are selected;
//   * each row's Product INSERT and its imported/failed flip happen in ONE transaction, guarded by
//     `WHERE status = 'pending'`, so a row can be committed at most once and a crash can never leave a
//     product without its row marked (or the reverse);
//   * Cloudinary public ids are derived from (job, row, slot), so a retried upload overwrites;
//   * job counters are recomputed from the rows after every batch (a crash loses at most one batch of
//     counter progress, never correctness).

export interface EngineDeps {
  fetchFile: (url: string, target: "image" | "label") => Promise<FetchedFile>;
  storage: ImportStorage;
  onRowDone?: (rowNumber: number, ok: boolean) => void;
}

export function realDeps(fetchDeps: FetchDeps = {}): EngineDeps {
  return {
    storage: realStorage,
    fetchFile: (url, target) =>
      fetchPublicFile(
        url,
        {
          target,
          maxBytes: target === "image" ? IMPORT_LIMITS.maxImageBytes : IMPORT_LIMITS.maxLabelBytes,
          allowed: target === "image" ? IMAGE_TYPES : LABEL_TYPES,
          timeoutMs: IMPORT_LIMITS.fetchTimeoutMs,
          maxRedirects: IMPORT_LIMITS.maxRedirects,
        },
        fetchDeps,
      ),
  };
}

interface Uploaded {
  url: string;
  kind: "image" | "label";
  reserved: number;
}

async function rollbackAssets(deps: EngineDeps, tenantId: string, assets: Uploaded[]) {
  for (const a of assets) {
    await deps.storage.destroy(a.url, a.kind).catch(() => undefined);
    await deps.storage.release(tenantId, a.reserved).catch(() => undefined);
  }
}

/** Quota guard for ONE upload: fresh read, then an atomic reservation (the true boundary under concurrency). */
async function reserveQuota(deps: EngineDeps, tenantId: string, bytes: number) {
  if (!(await deps.storage.hasRoom(tenantId, bytes)) || !(await deps.storage.reserve(tenantId, bytes))) {
    throw new RowFailure("quota_exceeded", REASONS.quota_exceeded());
  }
}

async function uploadOne(deps: EngineDeps, tenantId: string, kind: "image" | "label", file: FetchedFile, publicId: string, uploaded: Uploaded[]): Promise<string> {
  await reserveQuota(deps, tenantId, file.bytes.length);
  try {
    const res = kind === "image" ? await deps.storage.uploadImage(tenantId, file.bytes, publicId) : await deps.storage.uploadLabel(tenantId, file.bytes, publicId);
    // Correct the reservation to what Cloudinary actually stored.
    const delta = res.bytes - file.bytes.length;
    if (delta > 0) await deps.storage.reserve(tenantId, delta).catch(() => false);
    else if (delta < 0) await deps.storage.release(tenantId, -delta).catch(() => undefined);
    uploaded.push({ url: res.url, kind, reserved: res.bytes > 0 ? res.bytes : file.bytes.length });
    return res.url;
  } catch (err) {
    await deps.storage.release(tenantId, file.bytes.length).catch(() => undefined);
    if (err instanceof RowFailure) throw err;
    console.error("[product-import] upload failed:", (err as Error)?.name);
    throw new RowFailure("upload_failed", REASONS.upload_failed());
  }
}

async function markFailed(tenantId: string, rowId: string, f: RowFailure) {
  await withTenantContext(tenantId, (tx) =>
    tx.productImportRow.updateMany({
      where: { id: rowId, status: "pending" },
      data: { status: "failed", failureCode: f.code, failureReason: f.reason.slice(0, 1000), processedAt: new Date() },
    }),
  );
}

export interface RowRef {
  id: string;
  rowNumber: number;
  cells: string[];
}

export interface BatchEnv {
  tenantId: string;
  jobId: string;
  mapping: ColumnMapping;
  ctx: RowContext;
}

/** Processes one row to a terminal state (imported or failed). Never throws. */
export async function processRow(row: RowRef, env: BatchEnv, deps: EngineDeps): Promise<"imported" | "failed" | "skipped"> {
  const { tenantId } = env;
  const uploaded: Uploaded[] = [];
  try {
    const prepared = prepareRow(extractRecord(row.cells, env.mapping), env.ctx);

    // Cheap SKU pre-check BEFORE any download (the insert re-checks and the unique index is the backstop).
    if (prepared.draft.sku) {
      const dup = await withTenantContext(tenantId, (tx) => tx.product.findFirst({ where: { tenantId, sku: prepared.draft.sku! }, select: { id: true } }));
      if (dup) throw new RowFailure("duplicate_sku", REASONS.duplicate_sku(prepared.draft.sku));
    }

    // 1. Download everything first (no Cloudinary spend for a row that is going to fail anyway).
    const images = await mapLimit(prepared.imageUrls, IMPORT_LIMITS.imageConcurrency, (u) => deps.fetchFile(u, "image"));
    const label = prepared.labelUrl ? await deps.fetchFile(prepared.labelUrl, "label") : null;

    // 2. Upload sequentially, quota re-read + reserved before EACH upload.
    const imageUrls: string[] = [];
    for (let i = 0; i < images.length; i++) {
      imageUrls.push(await uploadOne(deps, tenantId, "image", images[i], assetPublicId(env.jobId, row.rowNumber, `img${i}`), uploaded));
    }
    const labelUrl = label ? await uploadOne(deps, tenantId, "label", label, assetPublicId(env.jobId, row.rowNumber, "label"), uploaded) : null;

    // 3. Final validation with the real URLs, then insert + flip the row in ONE transaction.
    const input = finalizeInput(prepared, imageUrls, labelUrl);
    await withTenantContext(tenantId, async (tx) => {
      const product = await createProductInTx(tx, tenantId, input);
      const flipped = await tx.productImportRow.updateMany({
        where: { id: row.id, status: "pending" },
        data: { status: "imported", productId: product.id, processedAt: new Date(), failureCode: null, failureReason: null },
      });
      if (flipped.count !== 1) throw new RowFailure("internal_error", "row already processed"); // rolls the insert back
    });
    deps.onRowDone?.(row.rowNumber, true);
    return "imported";
  } catch (err) {
    await rollbackAssets(deps, tenantId, uploaded);
    let failure: RowFailure;
    if (err instanceof RowFailure) {
      failure = err;
    } else if (err instanceof Error && (err as { code?: string }).code === "DUPLICATE_SKU") {
      failure = new RowFailure("duplicate_sku", REASONS.duplicate_sku(extractRecord(row.cells, env.mapping).sku));
    } else if (err instanceof Error && (err as { code?: string }).code === "INVALID_CATEGORY") {
      failure = new RowFailure("unknown_category", REASONS.unknown_category(extractRecord(row.cells, env.mapping).category));
    } else if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      failure = new RowFailure("duplicate_sku", REASONS.duplicate_sku(extractRecord(row.cells, env.mapping).sku));
    } else {
      console.error("[product-import] row error:", err instanceof Error ? err.name : "unknown");
      failure = new RowFailure("internal_error", REASONS.internal_error());
    }
    if (failure.message === "row already processed") {
      deps.onRowDone?.(row.rowNumber, false);
      return "skipped";
    }
    await markFailed(tenantId, row.id, failure);
    deps.onRowDone?.(row.rowNumber, false);
    return "failed";
  }
}

export function buildRowContext(categories: { id: string; name: string }[], defaultCurrency: string): RowContext {
  return {
    categoryByName: new Map(categories.map((c) => [c.name.trim().replace(/\s+/g, " ").toLowerCase(), c.id])),
    categoryIds: new Set(categories.map((c) => c.id)),
    defaultCurrency,
  };
}

export interface BatchResult {
  processed: number;
  remaining: number;
  done: boolean;
}

/** One persisted batch. Called by the Inngest step; also by tests (with fake deps) at every boundary. */
export async function processNextBatch(
  tenantId: string,
  jobId: string,
  deps: EngineDeps,
  opts: { batchSize?: number; rowConcurrency?: number } = {},
): Promise<BatchResult> {
  const job = await db.getJob(tenantId, jobId);
  if (!job || (job.status !== "queued" && job.status !== "processing")) return { processed: 0, remaining: 0, done: true };
  await db.markProcessing(tenantId, jobId);
  const mapping = job.mapping as ColumnMapping | null;
  if (!mapping) throw new Error("job has no mapping");

  const rows = await db.pendingRows(tenantId, jobId, opts.batchSize ?? IMPORT_LIMITS.batchSize);
  if (rows.length === 0) {
    const c = await db.syncCounters(tenantId, jobId);
    return { processed: 0, remaining: c.pending, done: c.pending === 0 };
  }
  const [categories, currency] = await Promise.all([db.categoriesForTenant(tenantId), db.tenantCurrency(tenantId)]);
  const env: BatchEnv = { tenantId, jobId, mapping, ctx: buildRowContext(categories, currency) };

  await mapLimit(rows, opts.rowConcurrency ?? IMPORT_LIMITS.rowConcurrency, (r) =>
    processRow({ id: r.id, rowNumber: r.rowNumber, cells: r.cells as string[] }, env, deps),
  );
  const c = await db.syncCounters(tenantId, jobId);
  return { processed: rows.length, remaining: c.pending, done: c.pending === 0 };
}

export { fetchFailure };
