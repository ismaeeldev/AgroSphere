import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import {
  DIAGNOSIS_MESSAGES,
  KINDWISE_ESTIMATED_COST,
  PLATFORM_DIAGNOSIS_CONFIDENCE_THRESHOLD,
  confidenceLabel,
  type ConfidenceLabel,
} from "./config";
import { validateFileMeta, validateImageBytes } from "./image-validation";
import { findRecommendedProducts, type DiagnosisProductDTO } from "./match";
import type { KindwiseClient, KindwiseIdentification, KindwiseTreatment } from "./kindwise";
import type { DiagnosisRateLimiter } from "./rate-limit";
import { classifyVendorError, idempotencyKey } from "@/lib/ai/resilience";

// Module 11.3 - the diagnosis pipeline as a pure, dependency-injected function (route = thin HTTP shell).
// ORDER (load-bearing): disclaimer -> image validation -> per-session rate limit -> tenant daily cost cap
// -> storage quota -> authenticated upload -> Kindwise -> CONFIDENCE FLOOR -> (only above floor) product match.

export interface DiagnosisIdentity {
  userId: string | null;
  anonymousId: string | null;
}

export interface DiagnosisDeps {
  kindwise: KindwiseClient;
  rateLimit: DiagnosisRateLimiter;
  costBudget: (tenantId: string, vendor: "kindwise", estimatedCost: number) => Promise<{ allowed: boolean }>;
  /** Optional give-back of the Kindwise reservation when no paid vendor call was (successfully) made. */
  releaseBudget?: (tenantId: string, vendor: "kindwise", estimatedCost: number) => Promise<void>;
  checkQuota: (tenantId: string, bytes: number) => Promise<boolean>;
  /** `opts.idempotencyKey` is stable per logical request: retried uploads overwrite the same asset instead of duplicating it. */
  uploadImage: (buffer: Buffer, folder: string, opts?: { idempotencyKey?: string }) => Promise<{ url: string; bytes: number }>;
  addStorageBytes: (tenantId: string, bytes: number) => Promise<void>;
  /** Best-effort removal of a stored photo (used when the result row could not be written). */
  destroyImage?: (url: string) => Promise<unknown>;
  withTenant: <T>(tenantId: string, fn: (tx: Prisma.TransactionClient) => Promise<T>) => Promise<T>;
  now?: () => Date;
  threshold?: number;
}

export interface DiagnosisInput {
  tenantId: string;
  identity: DiagnosisIdentity;
  disclaimerAcknowledged: boolean;
  files: File[];
  /** Client-supplied idempotency token (header); a fresh id is generated when absent. */
  requestId?: string;
}

export type DiagnosisTreatmentDTO = KindwiseTreatment;

/** Above the floor: carries the (banded) confidence and the products. The ONLY shape that has either. */
export interface DiagnosisAboveResponse {
  status: "complete";
  requestId: string;
  belowConfidenceThreshold: false;
  disease: { name: string; category: string };
  confidence: { label: ConfidenceLabel; percent: number };
  treatment: DiagnosisTreatmentDTO;
  recommendedProductIds: string[];
  products: DiagnosisProductDTO[];
}

/** At/below the floor: NO confidence of any kind, NO product keys at all (not even empty). */
export interface DiagnosisBelowResponse {
  status: "complete";
  requestId: string;
  belowConfidenceThreshold: true;
  disease: { name: string | null };
  treatment: DiagnosisTreatmentDTO;
}

export interface DiagnosisErrorResponse {
  status: "error";
  error: string;
  message: string;
  retryable: boolean;
  retryAfterSeconds?: number;
}

export type DiagnosisResult =
  | { httpStatus: 200; body: DiagnosisAboveResponse | DiagnosisBelowResponse }
  | { httpStatus: number; body: DiagnosisErrorResponse; headers?: Record<string, string> };

const fail = (httpStatus: number, error: string, message: string, extra: Partial<DiagnosisErrorResponse> = {}): DiagnosisResult => ({
  httpStatus,
  body: { status: "error", error, message, retryable: httpStatus >= 500 || httpStatus === 429, ...extra },
});

/** Retry-After (whole seconds) from a classified vendor error, when the vendor gave one. */
function retryAfterOf(err: unknown): number | undefined {
  const ms = classifyVendorError(err).retryAfterMs;
  return ms === undefined ? undefined : Math.max(1, Math.ceil(ms / 1000));
}

function vendorStatus(err: unknown): number | null {
  const e = err as { status?: number; cause?: { status?: number } } | null;
  return e?.status ?? e?.cause?.status ?? null;
}

/** The single place the floor is decided. Strictly below the floor is "below"; the floor value itself clears it. */
export function isBelowFloor(confidence: number | null | undefined, threshold = PLATFORM_DIAGNOSIS_CONFIDENCE_THRESHOLD): boolean {
  return confidence == null || !Number.isFinite(confidence) || confidence < threshold;
}

export async function runDiagnosis(input: DiagnosisInput, deps: DiagnosisDeps): Promise<DiagnosisResult> {
  const { tenantId, identity } = input;
  const now = (deps.now ?? (() => new Date()))();
  const threshold = deps.threshold ?? PLATFORM_DIAGNOSIS_CONFIDENCE_THRESHOLD;
  const identityKey = identity.userId ?? identity.anonymousId;
  if (!identityKey || (identity.userId && identity.anonymousId)) return fail(400, "identity_required", "Could not identify this session.");

  if (!input.disclaimerAcknowledged) return fail(400, "disclaimer_required", DIAGNOSIS_MESSAGES.disclaimerRequired);

  const metaError = validateFileMeta(input.files);
  if (metaError) return fail(metaError.status, metaError.error, metaError.message);
  const file = input.files[0];
  const buffer = Buffer.from(await file.arrayBuffer());
  const bytesCheck = validateImageBytes(file.type, buffer);
  if (!bytesCheck.ok) return fail(bytesCheck.status, bytesCheck.error, bytesCheck.message);

  const rl = await deps.rateLimit(identityKey);
  if (!rl.allowed) {
    const minutes = Math.max(1, Math.ceil(rl.retryAfterSeconds / 60));
    return {
      ...fail(429, "rate_limited", DIAGNOSIS_MESSAGES.rateLimited(minutes), { retryAfterSeconds: rl.retryAfterSeconds }),
      headers: { "Retry-After": String(rl.retryAfterSeconds) },
    };
  }

  // Tenant daily cost cap: reserved BEFORE any vendor call (and before the upload, so a capped store stores nothing).
  const budget = await deps.costBudget(tenantId, "kindwise", KINDWISE_ESTIMATED_COST);
  if (!budget.allowed) return fail(503, "daily_cap_reached", DIAGNOSIS_MESSAGES.dailyCap, { retryable: false });

  const giveBack = () => Promise.resolve(deps.releaseBudget?.(tenantId, "kindwise", KINDWISE_ESTIMATED_COST)).catch(() => undefined);

  if (!(await deps.checkQuota(tenantId, buffer.length))) {
    await giveBack(); // no paid call was made
    return fail(409, "storage_quota_exceeded", DIAGNOSIS_MESSAGES.quota, { retryable: false });
  }

  let uploaded: { url: string; bytes: number };
  try {
    uploaded = await deps.uploadImage(buffer, `agrosphere/${tenantId}/diagnosis`, {
      idempotencyKey: idempotencyKey("diagnosis-upload", tenantId, input.requestId ?? randomUUID()),
    });
  } catch (err) {
    console.error("[diagnose] image upload failed", classifyVendorError(err, { vendor: "cloudinary" }).code);
    await giveBack(); // failed before Kindwise was called
    const ra = retryAfterOf(err);
    return {
      ...fail(502, "upload_failed", DIAGNOSIS_MESSAGES.uploadFailed, ra ? { retryAfterSeconds: ra } : {}),
      ...(ra ? { headers: { "Retry-After": String(ra) } } : {}),
    };
  }
  await deps.addStorageBytes(tenantId, uploaded.bytes).catch((e) => console.error("[diagnose] storage accounting failed", e));

  // If the result row cannot be written, the just-stored photo would be an orphan nobody can ever see or delete.
  const cleanupOrphan = async (): Promise<void> => {
    await Promise.resolve(deps.destroyImage?.(uploaded.url)).catch(() => undefined);
    await deps.addStorageBytes(tenantId, -uploaded.bytes).catch(() => undefined);
  };

  const base = {
    tenantId,
    userId: identity.userId,
    anonymousId: identity.userId ? null : identity.anonymousId,
    imageUrl: uploaded.url,
    disclaimerAcknowledgedAt: now,
  };

  let result: KindwiseIdentification;
  try {
    result = await deps.kindwise.identify({ buffer, mimeType: bytesCheck.mimeType });
  } catch (err) {
    // A genuine vendor failure is recorded as `failed` and surfaced as its own error - never dressed up as a
    // low-confidence result.
    const kc = classifyVendorError(err, { vendor: "kindwise" });
    console.error("[diagnose] kindwise failure", kc.code);
    // Vendor down / rate limited / timed out / key rejected: no identification credit was consumed. An unparseable 200
    // or other unknown failure may have been billed, so that reservation stays counted (conservative over-count).
    if (kc.retryable || kc.code === "ai_misconfigured") await giveBack();
    await deps
      .withTenant(tenantId, (tx) =>
        tx.diagnosisRequest.create({
          data: { ...base, status: "failed", kindwiseResponse: { error: "vendor_error", status: vendorStatus(err) } },
        }),
      )
      .catch((e) => console.error("[diagnose] failed-row write failed", e));
    const ra = retryAfterOf(err);
    return {
      ...fail(502, "diagnosis_unavailable", DIAGNOSIS_MESSAGES.vendorFailure, ra ? { retryAfterSeconds: ra } : {}),
      ...(ra ? { headers: { "Retry-After": String(ra) } } : {}),
    };
  }

  if (!result.isPlant) {
    await deps
      .withTenant(tenantId, (tx) => tx.diagnosisRequest.create({ data: { ...base, status: "failed", kindwiseResponse: { ...result.snapshot, reason: "not_a_plant" } as Prisma.InputJsonValue } }))
      .catch((e) => console.error("[diagnose] not-plant row write failed", e));
    return fail(422, "not_a_plant", DIAGNOSIS_MESSAGES.notAPlant, { retryable: false });
  }

  const disease = result.disease;
  const confidence = disease?.confidence ?? null;

  // ---- CONFIDENCE FLOOR: decided here, server-side, BEFORE any product lookup runs. ---------------
  if (isBelowFloor(confidence, threshold)) {
    const row = await deps
      .withTenant(tenantId, (tx) =>
        tx.diagnosisRequest.create({
          data: {
            ...base,
            status: "complete",
            kindwiseResponse: result.snapshot as Prisma.InputJsonValue,
            detectedDisease: disease?.name ?? null,
            diseaseCategory: disease?.categoryId ?? null,
            confidence: confidence ?? null,
            belowConfidenceThreshold: true,
            recommendedProductIds: [],
          },
          select: { id: true },
        }),
      )
      .catch(async (e) => {
        await cleanupOrphan();
        throw e;
      });
    // Deliberately a freshly built literal: no spread of `result`, no `confidence`, no product keys.
    const body: DiagnosisBelowResponse = {
      status: "complete",
      requestId: row.id,
      belowConfidenceThreshold: true,
      disease: { name: disease?.name ?? null },
      treatment: result.treatment,
    };
    return { httpStatus: 200, body };
  }

  // Above the floor (disease and confidence are non-null here).
  const d = disease!;
  const { row, products } = await deps
    .withTenant(tenantId, async (tx) => {
    const found = await findRecommendedProducts(tx, tenantId, d.categoryId);
    const created = await tx.diagnosisRequest.create({
      data: {
        ...base,
        status: "complete",
        kindwiseResponse: result.snapshot as Prisma.InputJsonValue,
        detectedDisease: d.name,
        diseaseCategory: d.categoryId,
        confidence: d.confidence,
        belowConfidenceThreshold: false,
        recommendedProductIds: found.map((p) => p.id),
      },
      select: { id: true },
    });
    return { row: created, products: found };
    })
    .catch(async (e) => {
      await cleanupOrphan();
      throw e;
    });

  const body: DiagnosisAboveResponse = {
    status: "complete",
    requestId: row.id,
    belowConfidenceThreshold: false,
    disease: { name: d.name, category: d.categoryId },
    confidence: { label: confidenceLabel(d.confidence), percent: Math.floor(d.confidence * 100 + 1e-9) },
    treatment: result.treatment,
    recommendedProductIds: products.map((p) => p.id),
    products,
  };
  return { httpStatus: 200, body };
}
