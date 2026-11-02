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

export const ANALYZING_STAGES = ["Uploading your photo securely...", "Checking the image...", "Matching against known crop diseases..."] as const;
