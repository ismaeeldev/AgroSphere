import { encodeFailure } from "./errors";
import { checkStorageQuota, getStorageQuotaStatus } from "@/lib/storage-quota";
import { destroyAuthenticated, uploadAuthenticated, type AuthenticatedUploadResult } from "@/lib/cloudinary/signed-delivery";
import { createDocumentRow, markFailed } from "./db";
import { enqueueDocumentProcessing } from "./enqueue";
import { sanitizeFileName, validateDocumentUpload } from "./validate-upload";
import { ALLOWED_DOCUMENT_TYPES, STORAGE_LIMIT_MESSAGE, UPLOADS_PER_HOUR, planLimits } from "./constants";
import { countDocuments, countRecentUploads, tenantPlan } from "./db";
import { inspectZip } from "./extract";
import { AI_POLICIES, callWithPolicy, withRetry } from "@/lib/ai/resilience";

export interface UploadDeps {
  checkQuota: (tenantId: string, bytes: number) => Promise<boolean>;
  quotaStatus: (tenantId: string, bytes: number) => Promise<{ usedBytes: number; capBytes: number }>;
  upload: (buf: Buffer, tenantId: string) => Promise<AuthenticatedUploadResult>;
  createRow: typeof createDocumentRow;
  enqueue: (tenantId: string, documentId: string) => Promise<void>;
  destroy: (url: string) => Promise<unknown>;
  markFailed: typeof markFailed;
  /** Plan + usage for the limit checks. */
  usage: (tenantId: string) => Promise<{ plan: string; documents: number; uploadsLastHour: number }>;
}

export const realUploadDeps: UploadDeps = {
  checkQuota: checkStorageQuota,
  quotaStatus: getStorageQuotaStatus,
  // resource_type raw: the file is stored byte-for-byte, never transformed or auto-previewed.
  upload: (buf, tenantId) =>
    callWithPolicy(AI_POLICIES.cloudinaryUpload, () => uploadAuthenticated(buf, { folder: `agrosphere/${tenantId}/ai-documents`, resourceType: "raw" })),
  createRow: createDocumentRow,
  enqueue: (t, d) => enqueueDocumentProcessing(t, d),
  destroy: (u) => withRetry(async () => { if (!(await destroyAuthenticated(u))) throw new Error("destroy failed"); }, { maxAttempts: 2, baseDelayMs: 300 }).catch(() => false),
  markFailed,
  usage: async (tenantId) => ({
    plan: await tenantPlan(tenantId),
    documents: await countDocuments(tenantId),
    uploadsLastHour: await countRecentUploads(tenantId, 3_600_000),
  }),
};

export type UploadOutcome =
  | { status: 201; body: { id: string; status: "processing" } }
  | { status: 400 | 409 | 413 | 429 | 502; body: { error: string; message: string; retryable: boolean } };

/** PDFs declare encryption in the trailer, which sits at the end (or in the first xref stream for linearized files). */
export function hasPdfEncryption(buf: Buffer): boolean {
  const tail = buf.subarray(Math.max(0, buf.length - 65536));
  return tail.includes("/Encrypt") || buf.subarray(0, 2048).includes("/Encrypt");
}

/** The validated (sniffed) type decides the extension, so a name without one still reaches the right extractor. */
export function withExtensionFor(mime: string, name: string): string {
  const ext = ALLOWED_DOCUMENT_TYPES[mime]?.ext;
  return !ext || name.toLowerCase().endsWith(`.${ext}`) ? name : `${name.slice(0, 190)}.${ext}`;
}

const fmtMb = (n: number) => `${(n / (1024 * 1024)).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;

/**
 * Order matters: validate type/size/magic bytes, THEN the storage quota, THEN Cloudinary. The
 * quota check must reject before any Cloudinary call is made.
 */
export async function handleDocumentUpload(
  input: { tenantId: string; userId: string; fileName: string; mime: string; bytes: Buffer },
  deps: UploadDeps = realUploadDeps,
): Promise<UploadOutcome> {
  const usage = await deps.usage(input.tenantId);
  const limits = planLimits(usage.plan);
  const v = validateDocumentUpload({ type: input.mime, size: input.bytes.length, name: input.fileName }, input.bytes.subarray(0, 8), limits.maxBytes);
  if (!v.ok) return { status: v.code === "file_too_large" ? 413 : 400, body: { error: v.code, message: v.message, retryable: false } };
  if (usage.uploadsLastHour >= UPLOADS_PER_HOUR) {
    return { status: 429, body: { error: "upload_rate_limited", message: `You can upload up to ${UPLOADS_PER_HOUR} documents per hour. Try again later.`, retryable: true } };
  }
  if (usage.documents >= limits.maxDocuments) {
    return { status: 409, body: { error: "document_limit", message: `Your plan allows ${limits.maxDocuments} documents. Delete one to upload another.`, retryable: false } };
  }
  if (v.mime === "application/pdf" && hasPdfEncryption(input.bytes)) {
    return { status: 400, body: { error: "encrypted", message: "This PDF is password-protected. Remove the password and upload it again.", retryable: false } };
  }
  if (v.mime.endsWith("wordprocessingml.document")) {
    const z = inspectZip(input.bytes);
    if (!z.ok) return { status: 400, body: { error: "unsafe_archive", message: "This file looks unsafe (its contents expand far beyond its size) and was rejected.", retryable: false } };
  }

  if (!(await deps.checkQuota(input.tenantId, input.bytes.length))) {
    const q = await deps.quotaStatus(input.tenantId, input.bytes.length);
    return {
      status: 409,
      body: {
        error: "storage_quota_exceeded",
        message: STORAGE_LIMIT_MESSAGE(fmtMb(q.usedBytes), fmtMb(q.capBytes)),
        retryable: false,
      },
    };
  }

  let stored: AuthenticatedUploadResult;
  try {
    stored = await deps.upload(input.bytes, input.tenantId);
  } catch (err) {
    console.error("Cloudinary upload failed:", err);
    return { status: 502, body: { error: "upload_failed", message: "Upload failed — check your connection and try again", retryable: true } };
  }

  let id: string;
  try {
    id = await deps.createRow(input.tenantId, {
      fileName: withExtensionFor(v.mime, sanitizeFileName(input.fileName)),
      fileUrl: stored.url,
      uploadedBy: input.userId,
      fileSizeBytes: stored.bytes || input.bytes.length,
    });
  } catch (err) {
    console.error("TenantDocument insert failed:", err);
    await deps.destroy(stored.url);
    return { status: 502, body: { error: "upload_failed", message: "Upload failed — please try again.", retryable: true } };
  }

  try {
    await deps.enqueue(input.tenantId, id);
  } catch (err) {
    console.error("Could not enqueue document processing:", err);
    // The file is stored; surface a failed row with a Retry action rather than a ghost "processing" row.
    await deps.markFailed(input.tenantId, id, encodeFailure("enqueue"));
  }
  return { status: 201, body: { id, status: "processing" } };
}
