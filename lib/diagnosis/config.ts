// Module 11.3 - platform-wide diagnosis constants. The confidence floor is a HARD PLATFORM RULE (SRS 3.12.2 /
// 5.14.2): one constant, optionally overridden by the DIAGNOSIS_CONFIDENCE_THRESHOLD environment variable at
// deploy time, never a Tenant column and never reachable from any tenant-facing API or setting.
// Confidence is a probability in [0, 1].

const DEFAULT_THRESHOLD = 0.7;

export function parseThreshold(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") return DEFAULT_THRESHOLD;
  const n = Number(raw);
  // A mistyped env var must never silently weaken the floor: out-of-range or non-numeric values fall
  // back to the default, and the floor can never be configured below 0.5.
  if (!Number.isFinite(n) || n < 0.5 || n > 0.99) return DEFAULT_THRESHOLD;
  return n;
}

export const PLATFORM_DIAGNOSIS_CONFIDENCE_THRESHOLD: number = parseThreshold(process.env.DIAGNOSIS_CONFIDENCE_THRESHOLD);

/** "High" at >= 0.85, otherwise "Moderate" (the floor itself is the lower bound of Moderate). Above-threshold only. */
export const HIGH_CONFIDENCE_BAND = 0.85;

export type ConfidenceLabel = "High confidence" | "Possible match";

export function confidenceLabel(confidence: number): ConfidenceLabel {
  return confidence >= HIGH_CONFIDENCE_BAND ? "High confidence" : "Possible match";
}

export const DIAGNOSIS_ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const DIAGNOSIS_MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const DIAGNOSIS_MAX_IMAGES = 1;
/** Hard ceiling on the whole multipart request (one photo + form overhead); checked from Content-Length before parsing. */
export const DIAGNOSIS_MAX_BODY_BYTES = DIAGNOSIS_MAX_IMAGE_BYTES + 1024 * 1024;

/** Per session (userId | anonymousId): 5 diagnoses per 10 minutes. Fairness pacing; the tenant daily cap is the real cost backstop. */
export const DIAGNOSIS_RATE_LIMIT = { max: 5, windowSeconds: 10 * 60 } as const;

/**
 * Per client IP (tenant-scoped key), on top of the per-session limit above: a visitor who clears cookies gets a fresh
 * anonymousId but not a fresh IP. 60 per hour and 200 per day (F-2745: many phone users share one carrier NAT address,
 * so the old 10/hour blocked whole villages; the per-session limit and the tenant daily cap still bound abuse).
 * Documented in docs/RATE-LIMIT-COVERAGE.md.
 */
export const DIAGNOSIS_IP_RATE_LIMITS = {
  hour: { max: 60, windowSeconds: 60 * 60 },
  day: { max: 200, windowSeconds: 24 * 60 * 60 },
} as const;

/** The /api/diagnose function ceiling (SRS 5.9a.1); app/api/diagnose/route.ts exports the same literal as maxDuration. */
export const DIAGNOSIS_MAX_DURATION_SECONDS = 45;

/**
 * Per-request vendor time budget. The shared vendor policies allow minutes of retries (Cloudinary 60s x4, Kindwise
 * 25s x3), far beyond the 45s function ceiling: the platform would kill the function mid-request, leaving a reserved
 * budget unit, a stored photo and NO result row. Worst case here: 8s x2 upload + 12s x2 Kindwise + backoff = 42s.
 */
export const DIAGNOSIS_VENDOR_BUDGET = {
  upload: { timeoutMs: 8_000, maxAttempts: 2 },
  kindwise: { timeoutMs: 12_000, maxAttempts: 2 },
} as const;

/** Estimated vendor cost units handed to checkAndReserveAiCostBudget (one Kindwise identification credit). */
export const KINDWISE_ESTIMATED_COST = 1;

/** Outcome join window: a checkout within this many days of a diagnosis can be attributed to it. */
export const OUTCOME_LOOKBACK_DAYS = 7;

/** "12 minutes" / "3 hours": whole units, never 0, for plain-language wait times. */
export function humanWait(seconds: number): string {
  const mins = Math.max(1, Math.ceil(seconds / 60));
  if (mins < 90) return `${mins} minute${mins === 1 ? "" : "s"}`;
  const hrs = Math.ceil(mins / 60);
  return `${hrs} hour${hrs === 1 ? "" : "s"}`;
}

export const DIAGNOSIS_MESSAGES = {
  disclaimerRequired: "Please read and accept the advice disclaimer before scanning a photo.",
  rateLimited: (minutes: number) =>
    `You've scanned several photos in a row. Please wait about ${minutes} minute${minutes === 1 ? "" : "s"} before scanning another.`,
  dailyCap: "Photo diagnosis is unavailable for this store right now (daily usage limit reached). Please try again tomorrow or talk to a field officer.",
  monthlyCap: (cap: number, resetDate: string) =>
    `This store has used all ${cap} photo diagnoses included this month. Scanning opens again on ${resetDate}. Until then, please talk to a field officer.`,
  monthlyCapBanner: (resetDate: string) => `Photo scans are paused for this month. They open again on ${resetDate}. Please talk to a field officer in the meantime.`,
  ipRateLimited: (retryAfterSeconds: number) =>
    `Too many photos were scanned from this connection. Please try again in about ${humanWait(retryAfterSeconds)}, or talk to a field officer.`,
  vendorFailure: "We couldn't process this image — try again or talk to a field officer.",
  notAPlant: "We couldn't find a plant in this photo. Take a clear, close-up photo of the affected leaf or crop and try again.",
  noImage: "Please choose a photo to scan.",
  tooManyImages: "Please upload one photo at a time.",
  badType: "Only JPEG, PNG or WEBP photos are supported.",
  tooLarge: "That photo is larger than 5 MB. Please choose a smaller one.",
  quota: "This store can't accept new photos right now. Please talk to a field officer.",
  uploadFailed: "We couldn't upload your photo — check your connection and try again.",
  lowConfidence: "This diagnosis has lower confidence — we recommend talking to a field officer before taking action",
  noMatch: "We don't have a specific product match for this in our catalog",
} as const;

export const DIAGNOSIS_DISCLAIMER_TEXT =
  "Photo diagnosis is an automated estimate and is not a substitute for professional agronomic advice. Results can be wrong. Consult a licensed applicator or field officer before applying any product. Your photo is sent to an outside plant-health service (Kindwise) and to our image host to identify the problem.";

/** sessionStorage key: the disclaimer is shown before the FIRST diagnosis of a browser session, then not again. */
export const DIAGNOSIS_DISCLAIMER_STORAGE_KEY = "agrosphere.diagnosis.disclaimer.v1";

/** F-239: stored with every acknowledgement so a later wording change never rewrites what an earlier user agreed to. Tag + FNV-1a hash of the text (client-safe, no node:crypto). */
export function disclaimerVersionOf(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `v1-${h.toString(16).padStart(8, "0")}`;
}
export const DIAGNOSIS_DISCLAIMER_VERSION = disclaimerVersionOf(DIAGNOSIS_DISCLAIMER_TEXT);
