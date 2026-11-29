import { EMBEDDING_MODEL } from "@/lib/rag/constants";
import {
  ALLOWED_DOCUMENT_TYPES,
  CHUNK_INSERT_BATCH,
  EMBED_BATCH_SIZE,
  EMBED_BATCH_TOKENS,
  MAX_CHUNKS_PER_DOCUMENT,
  MAX_EXTRACTED_CHARS,
  MODERATION_SAMPLE_CHARS,
  PIPELINE_STEPS,
  type PipelineStep,
} from "./constants";
import { chunkPages, estimateTokens } from "./chunking";
import { buildChunkMetadata } from "./metadata";
import { sniffDocumentMime } from "./validate-upload";
import * as db from "./db";
import { estimateEmbeddingCost, type Embedder } from "./embeddings";
import type { TextExtractor } from "./extract";
import { RagFailure, encodeFailure } from "./errors";
import { isAiError } from "@/lib/ai/resilience";

// Module 11.1 embedding pipeline (SRS 3.11.2), written against injected dependencies so the whole
// thing can be driven by tests with fakes (no Inngest, no OpenAI, no Cloudinary).
//
// Incremental persistence: every extract batch (PDF_PAGES_PER_BATCH pages) is extracted, chunked and
// INSERTed in its own step/transaction right away, with progress (pages done) recorded, so a crash
// loses at most one batch and memory stays flat (one batch of text at a time). Chunk indexes are
// batchNo * CHUNK_INDEX_STRIDE + i: deterministic regardless of Inngest's cache, so a cold retry
// re-inserts the same rows (ON CONFLICT DO NOTHING) and never duplicates or renumbers.
// Embedding then runs over rows WHERE embedding IS NULL in token-budgeted batches (one API call per
// step), persisting each batch's vectors at once. Two independent layers keep a retry from re-billing:
//   1. Inngest memoizes each completed step.run within one run.
//   2. APPLICATION-LEVEL resume: TenantDocument.lastProcessedStep + NULL-embedding selection.
// Chunks never span two extract batches (documented trade-off: at most one short chunk per 20 pages).

export const CHUNK_INDEX_STRIDE = 5000;

export interface StepApi {
  run<T>(id: string, fn: () => Promise<T>): Promise<T>;
}

export interface ClassifyFn {
  (text: string, context: "document", tenantId?: string): Promise<{ flagged: boolean; reason?: string; score: number }>;
}

export interface PipelineDeps {
  fetchFile: (storedUrl: string) => Promise<Buffer>;
  extractor: TextExtractor;
  embedder: Embedder;
  classify: ClassifyFn;
  reserveBudget: (tenantId: string, estimatedCost: number) => Promise<{ allowed: boolean }>;
  /** Optional give-back of a reservation when the embedding call failed before spending (11.2 R2.16 parity). */
  releaseBudget?: (tenantId: string, estimatedCost: number) => Promise<void>;
}

export interface PipelineResult {
  skipped?: "not_processing" | "missing" | "claimed_elsewhere";
  startedAfter: PipelineStep | null;
  finalStatus?: string;
  chunks?: number;
}

export function mimeFromFileName(fileName: string): string | null {
  const ext = fileName.split(".").pop()?.toLowerCase();
  const hit = Object.entries(ALLOWED_DOCUMENT_TYPES).find(([, v]) => v.ext === ext);
  return hit ? hit[0] : null;
}

/** Index of the first phase that still has to run, given what the last run recorded as done. */
export function firstPhaseToRun(last: PipelineStep | null): number {
  if (!last) return 0;
  // Extraction is free and chunk inserts are idempotent, so "extractText" alone restarts at the top.
  if (last === "extractText") return 0;
  return PIPELINE_STEPS.indexOf(last) + 1;
}

// One downloaded file is reused across the batch steps of a run (single entry, short TTL), so a
// 500-page document is not re-downloaded 25 times. A cold start simply downloads again.
let fileCache: { url: string; buf: Buffer; at: number } | null = null;
/** Test seam / manual reset. */
export function clearFileCache() {
  fileCache = null;
}
async function fetchCached(deps: PipelineDeps, url: string): Promise<Buffer> {
  if (fileCache && fileCache.url === url && Date.now() - fileCache.at < 120_000) return fileCache.buf;
  const buf = await deps.fetchFile(url);
  fileCache = { url, buf, at: Date.now() };
  return buf;
}

/** Maps vendor/AiError failures: retryable ones stay plain Errors (Inngest retries); the rest are final. */
export function mapEmbeddingError(err: unknown): Error {
  if (err instanceof RagFailure) return err;
  if (isAiError(err)) {
    if (err.code === "ai_budget_exhausted") return new RagFailure(/trial/i.test(err.message) ? "trial_budget" : "budget", err.message);
    if (err.retryable || err.code === "ai_circuit_open") return new Error(encodeFailure("ai_unavailable", err.code));
    return new RagFailure("ai_rejected", err.code);
  }
  return err instanceof Error ? err : new Error(String(err));
}

export async function runDocumentPipeline(
  step: StepApi,
  deps: PipelineDeps,
  input: { tenantId: string; documentId: string },
): Promise<PipelineResult> {
  const { tenantId, documentId } = input;

  const doc = await step.run("load-document", async () => {
    const d = await db.getDocument(tenantId, documentId);
    return d
      ? { status: d.status, fileUrl: d.fileUrl, fileName: d.fileName, last: d.lastProcessedStep as PipelineStep | null }
      : null;
  });
  if (!doc) return { skipped: "missing", startedAfter: null };
  if (doc.status !== "processing") return { skipped: "not_processing", startedAfter: doc.last };

  const start = firstPhaseToRun(doc.last);
  const nameMime = mimeFromFileName(doc.fileName);

  // (a)+(b) extractText + chunkText, one persisted step per page-range batch.
  if (start <= PIPELINE_STEPS.indexOf("chunkText")) {
    let from = 1;
    let batchNo = 0;
    let chars = 0;
    for (;;) {
      const fromPage = from;
      const n = batchNo;
      const r = await step.run(`extractText:${n}`, async () => {
        const buf = await fetchCached(deps, doc.fileUrl);
        const mime = sniffDocumentMime(buf.subarray(0, 8)) ?? nameMime; // content wins over the name
        if (!mime) throw new RagFailure("unsupported", "unknown content type");
        const batch = await deps.extractor.extractBatch(buf, mime, fromPage);
        const batchChars = (batch.pages ?? []).reduce((a, p) => a + p.text.length, 0) || batch.text.length;
        const pages = batch.pages?.length ? batch.pages : [{ page: fromPage, text: batch.text }];
        const chunks = chunkPages(pages);
        let inserted = 0;
        for (let i = 0; i < chunks.length; i += CHUNK_INSERT_BATCH) {
          inserted += await db.insertChunkBatch(
            tenantId,
            documentId,
            chunks.slice(i, i + CHUNK_INSERT_BATCH).map((c, k) => ({
              index: n * CHUNK_INDEX_STRIDE + i + k,
              content: c.content,
              pageStart: c.pageStart,
              pageEnd: c.pageEnd,
              sectionTitle: c.sectionTitle,
              hash: c.hash,
              tokenCount: c.tokenCount,
              metadata: buildChunkMetadata({ fileName: doc.fileName, content: c.content, sectionTitle: c.sectionTitle }), // rg1: title + crop/product keywords
            })),
          );
        }
        const pagesDone = batch.nextPage === null ? batch.totalPages : batch.nextPage - 1;
        await db.setProgress(tenantId, documentId, { pagesTotal: batch.totalPages, pagesDone });
        const total = (await db.countChunks(tenantId, documentId)).total;
        if (total > MAX_CHUNKS_PER_DOCUMENT) throw new RagFailure("too_many_chunks", `${total} chunks`);
        return { nextPage: batch.nextPage, chars: batchChars, inserted, total };
      });
      chars += r.chars;
      if (chars > MAX_EXTRACTED_CHARS) throw new RagFailure("too_much_text", `${chars} chars`);
      if (r.nextPage === null) {
        if (r.total === 0) throw new RagFailure("no_text", "no text layer (scanned or image-only)");
        await step.run("chunkText:done", async () => {
          await db.setLastStep(tenantId, documentId, "extractText");
          await db.setLastStep(tenantId, documentId, "chunkText");
        });
        break;
      }
      from = r.nextPage;
      batchNo++;
    }
  }

  // (c) embedChunks: only NULL-embedding rows are sent; one token-budgeted API call per step.
  if (start <= PIPELINE_STEPS.indexOf("embedChunks")) {
    for (let i = 0; ; i++) {
      const left = await step.run(`embedChunks:${i}`, async () => {
        // CLAIM (not just read) the rows: a re-queued/concurrent run for this document gets different rows or none.
        const pending = [...(await db.claimPendingChunks(tenantId, documentId, EMBED_BATCH_SIZE))].sort((a, b) => a.chunkIndex - b.chunkIndex);
        const take: typeof pending = [];
        let tokens = 0;
        for (const p of pending) {
          const t = estimateTokens(p.content);
          if (take.length && tokens + t > EMBED_BATCH_TOKENS) break;
          take.push(p);
          tokens += t;
        }
        if (take.length < pending.length) await db.releaseChunkClaims(tenantId, documentId, pending.slice(take.length).map((p) => p.id));
        if (!take.length) {
          const c = await db.countChunks(tenantId, documentId);
          return { left: c.unembedded, blocked: c.unembedded > 0 };
        }
        if (take.length) {
          const inputs = take.map((p) => p.content);
          // Budget is reserved BEFORE any spend. Exhausted -> final "budget" failure; every finished
          // batch is already persisted, so Retry resumes without re-billing.
          const cost = estimateEmbeddingCost(inputs);
          const budget = await deps.reserveBudget(tenantId, cost);
          if (!budget.allowed) {
            await db.releaseChunkClaims(tenantId, documentId, take.map((p) => p.id)).catch(() => undefined);
            throw new RagFailure("budget", "daily AI budget reached");
          }
          let vectors: number[][];
          try {
            vectors = await deps.embedder.embed(inputs, { tenantId });
          } catch (err) {
            // Nothing was embedded or stored: give the reservation back so a vendor outage (and every Inngest
            // step retry that re-reserves) cannot drain the tenant's daily budget. Best effort, never masks the error.
            await deps.releaseBudget?.(tenantId, cost).catch(() => undefined);
            await db.releaseChunkClaims(tenantId, documentId, take.map((p) => p.id)).catch(() => undefined);
            throw mapEmbeddingError(err);
          }
          try {
            if (vectors.length !== take.length) throw new Error(encodeFailure("ai_unavailable", "embedding count mismatch"));
            await db.saveEmbeddings(tenantId, documentId, take.map((p, k) => ({ id: p.id, vector: vectors[k] })));
          } catch (err) {
            await db.releaseChunkClaims(tenantId, documentId, take.map((p) => p.id)).catch(() => undefined);
            throw err;
          }
        }
        return { left: (await db.countChunks(tenantId, documentId)).unembedded, blocked: false };
      });
      // Every remaining chunk is under another run's live claim: that run owns the (single) paid call and will finish
      // the document; if it died, the lease expires and the stuck-document sweeper re-queues us. Never embed twice.
      if (left.blocked) return { skipped: "claimed_elsewhere", startedAfter: doc.last };
      if (left.left === 0) break;
      if (i >= MAX_CHUNKS_PER_DOCUMENT) throw new Error(encodeFailure("unknown", "embedding loop did not converge"));
    }
    await step.run("embedChunks:mark", () => db.setLastStep(tenantId, documentId, "embedChunks"));
  }

  // (d) storeChunks: commit point proving every chunk has its vector before the document can become retrievable.
  let total = 0;
  if (start <= PIPELINE_STEPS.indexOf("storeChunks")) {
    total = await step.run("storeChunks", async () => {
      const c = await db.countChunks(tenantId, documentId);
      if (c.total === 0 || c.unembedded > 0) {
        throw new Error(encodeFailure("unknown", `Storage check failed: ${c.unembedded} of ${c.total} sections have no embedding.`));
      }
      await db.setLastStep(tenantId, documentId, "storeChunks");
      await db.stampEmbeddingModel(tenantId, documentId, EMBEDDING_MODEL); // R-12: each document records the model its vectors came from
      return c.total;
    });
  }

  // (e) moderationScan: classify first (outside any lock), then decide under SELECT ... FOR UPDATE.
  const decision = await step.run("moderationScan", async () => {
    const text = await db.sampleDocumentText(tenantId, documentId, MODERATION_SAMPLE_CHARS);
    const scan = await deps.classify(text, "document", tenantId);
    return db.decideModerationStatus(tenantId, documentId, scan);
  });

  return { startedAfter: doc.last, finalStatus: decision?.status, chunks: total || undefined };
}

/** Called once retries are exhausted (Inngest onFailure) or on a non-retriable error. Always lands in `failed`. */
export async function handlePipelineFailure(tenantId: string, documentId: string, error: unknown): Promise<void> {
  const message = error instanceof Error ? error.message : String(error);
  await db.markFailed(tenantId, documentId, /^[a-z_]+::/.test(message) ? message : encodeFailure("unknown", message));
}
