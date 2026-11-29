// Module 11.1 shared constants. The pipeline step names are persisted in
// TenantDocument.lastProcessedStep (DB CHECK constraint mirrors this list).
export const PIPELINE_STEPS = ["extractText", "chunkText", "embedChunks", "storeChunks", "moderationScan"] as const;
export type PipelineStep = (typeof PIPELINE_STEPS)[number];

export const DOCUMENTS_PATH = "/dashboard/ai/documents";
export const CHAT_LOGS_PATH = "/dashboard/ai/chat-logs";
export const DOCUMENT_EVENT_NAME = "rag/document.process.v1";

export const AI_DOCUMENT_ROLES = ["tenant_owner", "tenant_admin"] as const;

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024; // legacy default (Startup tier); real cap comes from planLimits()
export const ALLOWED_DOCUMENT_TYPES: Record<string, { ext: string; label: string }> = {
  "application/pdf": { ext: "pdf", label: "PDF" },
  "application/msword": { ext: "doc", label: "DOC" },
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": { ext: "docx", label: "DOCX" },
  // F-3019: plain text and CSV (a price list or a label note saved as text). Scanned PDFs (OCR) and spreadsheets (xlsx) are not supported.
  "text/plain": { ext: "txt", label: "TXT" },
  "text/csv": { ext: "csv", label: "CSV" },
};

export const PDF_PAGES_PER_BATCH = 20;
export const CHUNK_TARGET_TOKENS = 650; // target 500-800, spec band 500-1000
export const CHUNK_MAX_TOKENS = 800;
export const CHUNK_OVERLAP_TOKENS = 80; // ~12%
export const TOKEN_SAFETY_MARGIN = 0.15; // chars/4 * 1.15
export const CHUNK_INSERT_BATCH = 100;
export const EMBED_BATCH_SIZE = 64; // max inputs per OpenAI call
export const EMBED_BATCH_TOKENS = 12_000; // token budget per call (API hard cap is 300k/request, 8191/input)
export const MAX_CHUNKS_PER_DOCUMENT = 5000;
export const MAX_PAGES_PER_DOCUMENT = 500;
export const MAX_EXTRACTED_CHARS = 5_000_000;
export const MAX_DOCX_UNCOMPRESSED_BYTES = 100 * 1024 * 1024;
export const MAX_DOCX_RATIO = 100;
export const UPLOADS_PER_HOUR = 20;
export const TENANT_PROCESSING_CONCURRENCY = 2;
export const GLOBAL_PROCESSING_CONCURRENCY = 10;
export const STUCK_AFTER_MINUTES = 15; // no progress heartbeat -> sweeper re-queues
export const STUCK_FAIL_AFTER_MINUTES = 120; // still no progress -> failed(stalled)
export const DOCUMENTS_PAGE_SIZE = 50;
export const CHAT_LOGS_PAGE_SIZE = 50;
export const EMBEDDING_MODEL = "text-embedding-3-small"; // 1536 dims, matches vector(1536)
export const EMBEDDING_DIMS = 1536;
export const EMBEDDING_COST_PER_1K_TOKENS = 0.00002;
export const MODERATION_SAMPLE_CHARS = 30_000;

export const STORAGE_LIMIT_MESSAGE = (used: string, cap: string) =>
  `Storage limit reached (${used}/${cap}) — upgrade your plan or remove unused files to continue`;

// Per-plan upload limits (RAG is Business-gated, lower tiers are defined so a plan change cannot
// leave an undefined cap). Enforced server-side in the upload route.
export const PLAN_LIMITS = {
  startup: { maxBytes: 10 * 1024 * 1024, maxDocuments: 10 },
  standard: { maxBytes: 25 * 1024 * 1024, maxDocuments: 50 },
  business: { maxBytes: 50 * 1024 * 1024, maxDocuments: 200 },
} as const;
export type LimitedPlan = keyof typeof PLAN_LIMITS;
export function planLimits(plan: string | null | undefined) {
  return PLAN_LIMITS[typeof plan === "string" && Object.hasOwn(PLAN_LIMITS, plan) ? (plan as LimitedPlan) : "startup"];
}
export const mbText = (bytes: number) => `${Math.round(bytes / (1024 * 1024))} MB`;
