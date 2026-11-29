import { Prisma } from "@prisma/client";
import { mapLimit } from "@/lib/ai/resilience";
import { createProductInTx } from "@/lib/product-create";
import { logStockMovement } from "@/lib/stock";
import { pruneTiersForBasePrice } from "@/lib/pricing/volume-pricing";
import { reconcileLowStockCrossings } from "@/lib/orders/low-stock-crossing";
import { auditProductEvents } from "@/lib/audit/product-audit";
import { detectZeroToPositive, signalRestocked } from "@/lib/stock-watch/crossing";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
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
  await db.tenantTx(tenantId, (tx) =>
    tx.productImportRow.updateMany({
      where: { id: rowId, status: "pending" },
      data: { status: "failed", failureCode: f.code, failureReason: f.reason.slice(0, 1000), processedAt: new Date() },
    }),
  );
}

/** F-2177: an existing, non-archived product with the same name (case and spacing ignored) in the same category. */
export async function findSameNameInCategory(tenantId: string, name: string, categoryId: string): Promise<boolean> {
  const hit = await db.tenantTx(tenantId, (tx) =>
    tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Product" WHERE "tenantId" = ${tenantId} AND "categoryId" = ${categoryId} AND "archivedAt" IS NULL AND lower(btrim("name")) = lower(btrim(${name})) LIMIT 1`.then((r) => r[0] ?? null)
  );
  return hit !== null;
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
  /** SD-214: opt-in. A row whose SKU already exists updates that product (name, description, category, price, stock) instead of failing. Default false = create-only. */
  updateExisting?: boolean;
  /** F-2109: opt-in on top of updateExisting. Off by default: an update never overwrites live stock with the sheet's (possibly older) count. */
  updateStock?: boolean;
  /** F-2108: the user who started the job; price changes made by an import update are audited under them. */
  actorId?: string | null;
}

/** Processes one row to a terminal state (imported or failed). Never throws. */
export async function processRow(row: RowRef, env: BatchEnv, deps: EngineDeps): Promise<"imported" | "failed" | "skipped"> {
  const { tenantId } = env;
  const uploaded: Uploaded[] = [];
  try {
    const record = extractRecord(row.cells, env.mapping);
    if (env.updateExisting && record.sku.trim() !== "") {
      const existing = await db.tenantTx(tenantId, (tx) => tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Product" WHERE "tenantId" = ${tenantId} AND lower(btrim("sku")) = ${record.sku.trim().toLowerCase()} LIMIT 1`.then((r) => r[0] ?? null));
      if (existing) {
        // Update path: same schema validation as create, but images/label are not required (never touched) and the
        // regulatory class is never changed by an import update.
        const patched = { ...record, imageUrls: record.imageUrls.trim() === "" ? "https://placeholder.invalid/keep.png" : record.imageUrls, labelDocumentUrl: record.labelDocumentUrl.trim() === "" ? "https://placeholder.invalid/keep.pdf" : record.labelDocumentUrl };
        const up = prepareRow(patched, env.ctx);
        let backInStock: string[] = [];
        await db.tenantTx(tenantId, async (tx) => {
          // F-3622: the stock in the sheet is an absolute value that may be older than the live stock (sales since the export). The change is
          // taken under a row lock, bumps stockVersion and is written to the stock ledger (reason "count", with the old value), so it is visible
          // and reversible, and the previous number is never lost silently.
          const locked = await tx.$queryRaw<{ stock: number; price: Prisma.Decimal; name: string; priceBreaks: unknown }[]>`SELECT stock, price, name, "priceBreaks" FROM "Product" WHERE id = ${existing.id} AND "tenantId" = ${tenantId} FOR UPDATE`;
          const before = locked[0]?.stock;
          // F-2109: the sheet's stock is written only when the store opted in; otherwise the live count is kept.
          const stockTo = env.updateStock === true ? up.draft.stock : (before ?? up.draft.stock);
          // F-2108: same side effects as the product edit route: volume tiers at/above the new list price are dropped (dead data) and a price change is audited.
          const pruned = pruneTiersForBasePrice(locked[0]?.priceBreaks, Number(up.draft.price));
          const res = await tx.product.updateMany({
            where: { id: existing.id, tenantId },
            data: { name: up.draft.name, description: up.draft.description, categoryId: up.draft.categoryId, price: up.draft.price, stock: stockTo, stockVersion: { increment: 1 },
              ...(pruned.dropped > 0 ? { priceBreaks: pruned.kept.length ? (pruned.kept as unknown as Prisma.InputJsonValue) : Prisma.DbNull } : {}),
              // F-1730: registration / agronomy columns update only when the sheet gives a value (a blank never erases).
              ...(up.draft.registrationNumber ? { registrationNumber: up.draft.registrationNumber } : {}),
              ...(up.draft.registrationCountry ? { registrationCountry: up.draft.registrationCountry } : {}),
              ...(up.draft.activeIngredient ? { activeIngredient: up.draft.activeIngredient } : {}),
              ...(up.draft.formulation ? { formulation: up.draft.formulation } : {}) },
          });
          if (res.count !== 1) throw new RowFailure("internal_error", "product vanished");
          if (before !== undefined && before !== stockTo) {
            await logStockMovement(tx, { tenantId, productId: existing.id, delta: stockTo - before, balanceAfter: stockTo, reason: "count", note: `CSV import set stock from ${before} to ${stockTo}`, actorName: "CSV import" });
          }
          if (before !== undefined && before !== stockTo) {
            await reconcileLowStockCrossings(tx, tenantId, [existing.id], { source: "restock", previousStock: new Map([[existing.id, before]]) });
          }
          // F-2110: stock 0 -> positive through the sheet alerts back-in-stock watchers like every other restock path (signalled after commit).
          if (before !== undefined) backInStock = await detectZeroToPositive(tx, tenantId, new Map([[existing.id, before]]), [existing.id]);
          if (locked[0] && Number(locked[0].price) !== Number(up.draft.price) && env.actorId) {
            const actor = await tx.user.findFirst({ where: { id: env.actorId, tenantId }, select: { id: true, name: true, email: true } });
            if (actor) await auditProductEvents(tx, tenantId, actor, AUDIT_ACTIONS.PRODUCT_PRICE_CHANGED, [{ id: existing.id, name: up.draft.name, metadata: { oldPrice: Number(locked[0].price), newPrice: Number(up.draft.price), source: "csv_import" } }]);
          }
          const flipped = await tx.productImportRow.updateMany({
            where: { id: row.id, status: "pending" },
            data: { status: "imported", productId: existing.id, processedAt: new Date(), failureCode: null, failureReason: null },
          });
          if (flipped.count !== 1) throw new RowFailure("internal_error", "row already processed");
        });
        await signalRestocked(tenantId, backInStock);
        deps.onRowDone?.(row.rowNumber, true);
        return "imported";
      }
    }
    const prepared = prepareRow(record, env.ctx);

    // Cheap SKU pre-check BEFORE any download (the insert re-checks and the unique index is the backstop).
    if (prepared.draft.sku) {
      const dup = await db.tenantTx(tenantId, (tx) => tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Product" WHERE "tenantId" = ${tenantId} AND lower(btrim("sku")) = ${prepared.draft.sku!.trim().toLowerCase()} LIMIT 1`.then((r) => r[0] ?? null));
      if (dup) throw new RowFailure("duplicate_sku", REASONS.duplicate_sku(prepared.draft.sku));
    } else if (await findSameNameInCategory(tenantId, prepared.draft.name, prepared.draft.categoryId)) {
      throw new RowFailure("duplicate_name", REASONS.duplicate_name(prepared.draft.name));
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
    await db.tenantTx(tenantId, async (tx) => {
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
    } else if (err instanceof Error && (err as { code?: string }).code === "REGULATORY_REVIEW_PENDING") {
      failure = new RowFailure("invalid_regulatory_class", err.message);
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
  const env: BatchEnv = { tenantId, jobId, mapping, actorId: job.createdById, ctx: buildRowContext(categories, currency), updateExisting: (job.mapping as { __updateExisting?: boolean } | null)?.__updateExisting === true, updateStock: (job.mapping as { __updateStock?: boolean } | null)?.__updateStock === true };

  await mapLimit(rows, opts.rowConcurrency ?? IMPORT_LIMITS.rowConcurrency, (r) =>
    processRow({ id: r.id, rowNumber: r.rowNumber, cells: r.cells as string[] }, env, deps),
  );
  const c = await db.syncCounters(tenantId, jobId);
  return { processed: rows.length, remaining: c.pending, done: c.pending === 0 };
}

export { fetchFailure };
