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

export type ConfidenceLabel = "High confidence" | "Moderate confidence";

export function confidenceLabel(confidence: number): ConfidenceLabel {
  return confidence >= HIGH_CONFIDENCE_BAND ? "High confidence" : "Moderate confidence";
}

export const DIAGNOSIS_ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const DIAGNOSIS_MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const DIAGNOSIS_MAX_IMAGES = 1;
/** Hard ceiling on the whole multipart request (one photo + form overhead); checked from Content-Length before parsing. */
export const DIAGNOSIS_MAX_BODY_BYTES = DIAGNOSIS_MAX_IMAGE_BYTES + 1024 * 1024;

/** Per session (userId | anonymousId): 5 diagnoses per 10 minutes. Fairness pacing; the tenant daily cap is the real cost backstop. */
export const DIAGNOSIS_RATE_LIMIT = { max: 5, windowSeconds: 10 * 60 } as const;

/** Estimated vendor cost units handed to checkAndReserveAiCostBudget (one Kindwise identification credit). */
export const KINDWISE_ESTIMATED_COST = 1;

/** Outcome join window: a checkout within this many days of a diagnosis can be attributed to it. */
export const OUTCOME_LOOKBACK_DAYS = 7;

export const DIAGNOSIS_MESSAGES = {
  disclaimerRequired: "Please read and accept the advice disclaimer before scanning a photo.",
  rateLimited: (minutes: number) =>
    `You've scanned several photos in a row. Please wait about ${minutes} minute${minutes === 1 ? "" : "s"} before scanning another.`,
  dailyCap: "Photo diagnosis is unavailable for this store right now (daily usage limit reached). Please try again tomorrow or talk to a field officer.",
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
  "Photo diagnosis is an automated estimate and is not a substitute for professional agronomic advice. Results can be wrong. Consult a licensed applicator or field officer before applying any product.";

/** sessionStorage key: the disclaimer is shown before the FIRST diagnosis of a browser session, then not again. */
export const DIAGNOSIS_DISCLAIMER_STORAGE_KEY = "agrosphere.diagnosis.disclaimer.v1";
