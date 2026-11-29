// F-214: a licence reference must at least look like one - 4 to 40 characters, letters/digits plus space . - / # _ , containing at least one
// letter or digit pair... Format only: whether it is genuine is the staff check (F-1378) before the order is processed.
export const LICENCE_MIN_LENGTH = 4;
export function licenceFormatProblem(raw: string): string | null {
  const v = raw.trim();
  if (v.length < LICENCE_MIN_LENGTH) return `The licence reference must be at least ${LICENCE_MIN_LENGTH} characters.`;
  if (!/^[A-Za-z0-9][A-Za-z0-9 .\-/#_,]*$/.test(v)) return "The licence reference can use letters, digits, spaces and . - / # _ , only.";
  if (!/\d/.test(v)) return "The licence reference must contain at least one digit (your licence number).";
  if (/^(.)\1+$/.test(v.replace(/[\s.\-/#_,]/g, ""))) return "Enter your real licence number.";
  return null;
}

// F-214: optional structured licence fields. Issuer is free text (max 80); expiry is a YYYY-MM-DD date that must not be in the past.
export function parseLicenceDetails(
  issuerRaw: unknown,
  expiryRaw: unknown,
  now: Date = new Date()
): { ok: true; issuer: string | null; expiry: Date | null } | { ok: false; message: string } {
  const issuer = typeof issuerRaw === "string" ? issuerRaw.trim() : "";
  if (issuer.length > 80) return { ok: false, message: "The licence issuer can be at most 80 characters." };
  const e = typeof expiryRaw === "string" ? expiryRaw.trim() : "";
  if (!e) return { ok: true, issuer: issuer || null, expiry: null };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e)) return { ok: false, message: "Enter the licence expiry as a date." };
  const d = new Date(`${e}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== e) return { ok: false, message: "Enter a real licence expiry date." };
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (d.getTime() < today.getTime()) return { ok: false, message: "This licence has expired. A valid licence is required to buy restricted-use products." };
  return { ok: true, issuer: issuer || null, expiry: d };
}
