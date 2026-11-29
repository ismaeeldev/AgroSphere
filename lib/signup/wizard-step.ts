// F-111: the wizard step lives in the URL (?step=3) so reload and the browser Back button behave. Pure helpers (no DOM).
export const WIZARD_TOTAL_STEPS = 4;

interface StepFields { companyName?: string; desiredSubdomain?: string; ownerName?: string; ownerEmail?: string; businessCategory?: string; businessRegistrationNumber?: string }

/** The first step whose required fields are not filled in yet (4 when steps 1-3 are complete). */
export function firstIncompleteStep(f: StepFields): number {
  const ok = (v?: string, min = 1) => typeof v === "string" && v.trim().length >= min;
  if (!ok(f.companyName, 2) || !ok(f.desiredSubdomain, 3)) return 1;
  if (!ok(f.ownerName, 2) || !ok(f.ownerEmail, 3) || !f.ownerEmail!.includes("@")) return 2;
  if (!ok(f.businessCategory) || !ok(f.businessRegistrationNumber, 4)) return 3;
  return 4;
}

export function parseStepParam(raw: string | null | undefined): number | null {
  if (!raw || !/^[1-9]$/.test(raw)) return null;
  const n = Number(raw);
  return n >= 1 && n <= WIZARD_TOTAL_STEPS ? n : null;
}

/** A requested step is honoured only up to the first incomplete step (no skipping ahead over missing data). */
export function resolveStep(requested: number | null, f: StepFields): number {
  if (requested === null) return 1;
  return Math.min(requested, firstIncompleteStep(f));
}
