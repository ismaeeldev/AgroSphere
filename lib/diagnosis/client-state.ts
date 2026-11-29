import { DIAGNOSIS_ALLOWED_IMAGE_TYPES, DIAGNOSIS_MAX_IMAGE_BYTES, DIAGNOSIS_MESSAGES } from "./config";

// Pure helpers for the /diagnose client (kept out of the component so they are unit-testable).

/** The disclaimer is required until it has been acknowledged once in this browser session. */
export function shouldShowDisclaimer(stored: string | null | undefined): boolean {
  return stored !== "1";
}

/** Client-side pre-check mirroring the server rules (the server re-validates everything). */
export function validateClientFile(file: { type: string; size: number }): string | null {
  if (!(DIAGNOSIS_ALLOWED_IMAGE_TYPES as readonly string[]).includes(file.type)) return DIAGNOSIS_MESSAGES.badType;
  if (file.size === 0) return DIAGNOSIS_MESSAGES.noImage;
  if (file.size > DIAGNOSIS_MAX_IMAGE_BYTES) return DIAGNOSIS_MESSAGES.tooLarge;
  return null;
}

export const DIAGNOSIS_NETWORK_MESSAGE = "We could not reach the server. Check your connection and try again.";
export const DIAGNOSIS_TIMEOUT_MESSAGE = "The scan is taking too long. Please try again in a moment.";

/** Error copy for a non-complete /api/diagnose response: the server's message wins; edge/proxy replies without JSON map by status. */
export function diagnoseFailureMessage(status: number, body: { message?: unknown } | null): string {
  if (typeof body?.message === "string" && body.message.trim()) return body.message;
  if (status === 413) return DIAGNOSIS_MESSAGES.tooLarge;
  if (status === 429) return "You're sending requests too quickly. Please wait a moment and try again.";
  return DIAGNOSIS_MESSAGES.vendorFailure;
}

/** Message for a thrown fetch error: our own timeout is distinct from a dropped connection. */
export function diagnoseThrownMessage(err: unknown): string {
  return (err as { name?: string } | null)?.name === "TimeoutError" ? DIAGNOSIS_TIMEOUT_MESSAGE : DIAGNOSIS_NETWORK_MESSAGE;
}

export const ANALYZING_STAGES = ["Uploading your photo securely...", "Checking the image...", "Matching against known crop diseases..."] as const;

export interface ScanAbort {
  signal: AbortSignal;
  /** Caller-initiated cancel (unmount): never reported as a timeout. */
  cancel: () => void;
  /** Stop the timer once the request settled. */
  done: () => void;
  timedOut: () => boolean;
}

/**
 * Cancellation for one scan: our own deadline plus an external cancel, built on AbortController + setTimeout only.
 * AbortSignal.any / AbortSignal.timeout are missing on the older Android/Safari builds a farmer in the field may
 * have, where calling them throws and the scan could never start.
 */
export function createScanAbort(timeoutMs: number): ScanAbort {
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, timeoutMs);
  return { signal: ctrl.signal, cancel: () => { clearTimeout(timer); ctrl.abort(); }, done: () => clearTimeout(timer), timedOut: () => timedOut };
}

/** Message for a failed scan request: our deadline wins, anything else is a dropped connection. */
export function scanThrownMessage(scan: Pick<ScanAbort, "timedOut">, err: unknown): string {
  return scan.timedOut() ? DIAGNOSIS_TIMEOUT_MESSAGE : diagnoseThrownMessage(err);
}

/** Which error card to show: a photo that is not a plant, a limit/pause (rate, monthly or daily cap), or anything else. */
export type DiagnoseErrorKind = "not_plant" | "limit" | "generic";
export function diagnoseErrorKind(status: number, body: { error?: unknown } | null): DiagnoseErrorKind {
  const e = typeof body?.error === "string" ? body.error : "";
  if (e === "not_a_plant" || status === 422) return "not_plant";
  if (e === "rate_limited" || e === "monthly_cap_reached" || e === "daily_cap_reached" || status === 429) return "limit";
  return "generic";
}

/** Plain-language copy for the dedicated error cards (short sentences). */
export const DIAGNOSE_NOT_PLANT_COPY = { title: "This doesn't look like a plant leaf", body: "Try a clear close-up photo of the affected leaf. Hold the camera close. Use daylight." } as const;
export const DIAGNOSE_LIMIT_TITLE = "Scanning is paused for now";
