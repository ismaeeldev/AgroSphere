import { randomUUID } from "node:crypto";
import { DEMO_AI_CAP_MESSAGE } from "@/lib/demo/constants";
import type { Prisma } from "@prisma/client";
import {
  DIAGNOSIS_DISCLAIMER_VERSION,
  DIAGNOSIS_MESSAGES,
  KINDWISE_ESTIMATED_COST,
  PLATFORM_DIAGNOSIS_CONFIDENCE_THRESHOLD,
  confidenceLabel,
  type ConfidenceLabel,
} from "./config";
import { validateFileMeta, validateImageBytes } from "./image-validation";
import { findRecommendedProducts, type DiagnosisProductDTO } from "./match";
import type { KindwiseClient, KindwiseIdentification, KindwiseTreatment } from "./kindwise";
import type { DiagnosisIpRateLimiter, DiagnosisRateLimiter } from "./rate-limit";
import type { MonthlyReservation } from "./monthly-cap";
import { stripImageMetadataOrNull } from "./strip-metadata";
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
  /** Per-IP hour/day limit (tenant-scoped). Omitted = not enforced (tests). */
  ipRateLimit?: DiagnosisIpRateLimiter;
  costBudget: (tenantId: string, vendor: "kindwise", estimatedCost: number) => Promise<{ allowed: boolean }>;
  /** Module 15.4: demo tenant gets demo-specific cap copy (no upgrade framing). */
  isDemoTenant?: (tenantId: string) => Promise<boolean>;
  /** Optional give-back of the Kindwise reservation when no paid vendor call was (successfully) made. */
  releaseBudget?: (tenantId: string, vendor: "kindwise", estimatedCost: number) => Promise<void>;
  /** S111: atomic per-tenant, tenant-timezone-month cap on diagnosis requests (feature-matrix limit ai-diagnoses). Omitted = not enforced. */
  monthlyCap?: {
    reserve: (tenantId: string) => Promise<MonthlyReservation>;
    release: (key: string | null) => Promise<void>;
  };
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
  /** Client IP from the trusted proxy header (lib/rate-limit/ip.ts); null/unknown = IP limit skipped. */
  clientIp?: string | null;
}

export type DiagnosisTreatmentDTO = KindwiseTreatment;

/** F-2730: what a below-floor result carries instead of Kindwise's treatment text. */
export const EMPTY_TREATMENT: DiagnosisTreatmentDTO = { description: null, chemical: [], biological: [], prevention: [] };

/** Above the floor: carries the (banded) confidence and the products. The ONLY shape that has either. */
export interface DiagnosisAboveResponse {
  status: "complete";
  requestId: string;
  belowConfidenceThreshold: false;
  /** True when the photo shows a healthy plant: the UI shows a reassurance card, never a disease or products. */
  healthy?: boolean;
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
  /** ISO instant the monthly cap resets (monthly_cap_reached only). */
  resetsAt?: string;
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

/** F-2736: the top two different suggestions are within this probability of each other, so the result is "could be A or B", not a confident single answer. */
export const AMBIGUOUS_MARGIN = 0.15;
export function isAmbiguousTop(snapshot: Record<string, unknown> | undefined): boolean {
  const list = Array.isArray(snapshot?.suggestions) ? (snapshot!.suggestions as { name?: unknown; probability?: unknown }[]) : [];
  const ok = list
    .filter((s) => typeof s?.probability === "number" && Number.isFinite(s.probability) && typeof s.name === "string" && !/^healthy( plant)?$/i.test(s.name.trim()))
    .map((s) => ({ name: (s.name as string).trim().toLowerCase(), p: s.probability as number }))
    .sort((a, b) => b.p - a.p);
  if (ok.length < 2) return false;
  const second = ok.find((s, i) => i > 0 && s.name !== ok[0].name);
  return !!second && ok[0].p - second.p < AMBIGUOUS_MARGIN;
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
  const original = Buffer.from(await file.arrayBuffer());
  const bytesCheck = validateImageBytes(file.type, original);
  if (!bytesCheck.ok) return fail(bytesCheck.status, bytesCheck.error, bytesCheck.message);
  // S100 privacy: drop EXIF/GPS/XMP before the photo is stored or sent to the vendor (orientation is preserved).
  // F-3318: fail closed. A photo whose metadata cannot be removed is refused, never stored with its location.
  const stripped = stripImageMetadataOrNull(original, bytesCheck.mimeType);
  if (!stripped) return fail(422, "photo_unreadable", "We could not remove the location data from this photo, so it was not uploaded. Please try another photo.", { retryable: true });
  const buffer = stripped;

  const rl = await deps.rateLimit(identityKey);
  if (!rl.allowed) {
    const minutes = Math.max(1, Math.ceil(rl.retryAfterSeconds / 60));
    return {
      ...fail(429, "rate_limited", DIAGNOSIS_MESSAGES.rateLimited(minutes), { retryAfterSeconds: rl.retryAfterSeconds }),
      headers: { "Retry-After": String(rl.retryAfterSeconds) },
    };
  }

  if (deps.ipRateLimit) {
    const ip = await deps.ipRateLimit(tenantId, input.clientIp);
    if (!ip.allowed) {
      return {
        ...fail(429, "rate_limited", DIAGNOSIS_MESSAGES.ipRateLimited(ip.retryAfterSeconds), { retryAfterSeconds: ip.retryAfterSeconds }),
        headers: { "Retry-After": String(ip.retryAfterSeconds) },
      };
    }
  }

  // Monthly request cap (S111): one atomic reservation per scan, BEFORE the daily cost cap and any vendor call.
  let monthlyKey: string | null = null;
  if (deps.monthlyCap) {
    const m = await deps.monthlyCap.reserve(tenantId);
    if (!m.allowed) {
      const retryAfterSeconds = Math.max(1, Math.ceil((m.resetsAt.getTime() - now.getTime()) / 1000));
      return {
        ...fail(429, "monthly_cap_reached", DIAGNOSIS_MESSAGES.monthlyCap(m.cap ?? 0, m.resetDateLabel), { retryable: false, retryAfterSeconds, resetsAt: m.resetsAt.toISOString() }),
        headers: { "Retry-After": String(retryAfterSeconds) },
      };
    }
    monthlyKey = m.key;
  }
  const giveBackMonthly = () => Promise.resolve(deps.monthlyCap?.release(monthlyKey)).catch(() => undefined);

  // Tenant daily cost cap: reserved BEFORE any vendor call (and before the upload, so a capped store stores nothing).
  const budget = await deps.costBudget(tenantId, "kindwise", KINDWISE_ESTIMATED_COST);
  if (!budget.allowed) {
    await giveBackMonthly();
    const demo = deps.isDemoTenant ? await deps.isDemoTenant(tenantId).catch(() => false) : false;
    return fail(503, "daily_cap_reached", demo ? DEMO_AI_CAP_MESSAGE : DIAGNOSIS_MESSAGES.dailyCap, { retryable: false });
  }

  const giveBack = async () => {
    await Promise.resolve(deps.releaseBudget?.(tenantId, "kindwise", KINDWISE_ESTIMATED_COST)).catch(() => undefined);
    await giveBackMonthly();
  };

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
    disclaimerVersion: DIAGNOSIS_DISCLAIMER_VERSION,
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
    // F-2738: no identification was made, so the photo is not kept (row without image, stored file removed).
    await deps
      .withTenant(tenantId, (tx) =>
        tx.diagnosisRequest.create({
          data: { ...base, imageUrl: null, status: "failed", kindwiseResponse: { error: "vendor_error", status: vendorStatus(err) } },
        }),
      )
      .catch((e) => console.error("[diagnose] failed-row write failed", e));
    await cleanupOrphan();
    const ra = retryAfterOf(err);
    return {
      ...fail(502, "diagnosis_unavailable", DIAGNOSIS_MESSAGES.vendorFailure, ra ? { retryAfterSeconds: ra } : {}),
      ...(ra ? { headers: { "Retry-After": String(ra) } } : {}),
    };
  }

  if (!result.isPlant) {
    // F-2738: a photo that is not a plant is not kept. The row records the outcome without the image, and the stored file is removed.
    await deps
      .withTenant(tenantId, (tx) =>
        tx.diagnosisRequest.create({ data: { ...base, imageUrl: null, status: "failed", kindwiseResponse: { ...result.snapshot, reason: "not_a_plant" } as Prisma.InputJsonValue } }),
      )
      .catch((e) => console.error("[diagnose] not-plant row write failed", e));
    await cleanupOrphan();
    return fail(422, "not_a_plant", DIAGNOSIS_MESSAGES.notAPlant, { retryable: false });
  }

  const disease = result.disease;
  const confidence = disease?.confidence ?? null;

  // ---- CONFIDENCE FLOOR: decided here, server-side, BEFORE any product lookup runs. ---------------
  if (isBelowFloor(confidence, threshold) || isAmbiguousTop(result.snapshot)) {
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
      disease: { name: result.healthy ? null : (disease?.name ?? null) },
      // F-2730: below the confidence floor NO treatment advice of any kind is shown; the farmer is routed to a field officer.
      treatment: EMPTY_TREATMENT,
    };
    return { httpStatus: 200, body };
  }

  // Above the floor (disease and confidence are non-null here).
  const d = disease!;
  const { row, products } = await deps
    .withTenant(tenantId, async (tx) => {
    // A healthy plant has nothing to treat: never run the product match (the `unknown` role tag would recommend arbitrary products).
    const found = result.healthy ? [] : await findRecommendedProducts(tx, tenantId, d.categoryId);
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
    ...(result.healthy ? { healthy: true } : {}),
    disease: { name: d.name, category: d.categoryId },
    confidence: { label: confidenceLabel(d.confidence), percent: Math.floor(d.confidence * 100 + 1e-9) },
    // F-2742: the vendor's chemical names are not country-checked (an ingredient may be banned where the store sells), so they are never shown;
    // chemical choices come only from the store's own catalogue (the product cards) and the field-officer route.
    treatment: { ...result.treatment, chemical: [] },
    recommendedProductIds: products.map((p) => p.id),
    products,
  };
  return { httpStatus: 200, body };
}
