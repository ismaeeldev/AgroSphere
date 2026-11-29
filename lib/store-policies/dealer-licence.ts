// F-1379/F-1112: the store's dealer licence as one display line, and the expiry rule. Pure.
export interface DealerLicence { no: string | null; issuer: string | null; expiry: Date | string | null }

export function dealerLicenceExpired(expiry: Date | string | null | undefined, now: Date = new Date()): boolean {
  if (!expiry) return false;
  const d = typeof expiry === "string" ? expiry.slice(0, 10) : expiry.toISOString().slice(0, 10);
  return d < now.toISOString().slice(0, 10);
}

export function dealerLicenceLine(l: DealerLicence): string | null {
  if (!l.no?.trim()) return null;
  const parts = ["Dealer licence " + l.no.trim()];
  if (l.issuer?.trim()) parts.push("issued by " + l.issuer.trim());
  const exp = l.expiry ? (typeof l.expiry === "string" ? l.expiry.slice(0, 10) : l.expiry.toISOString().slice(0, 10)) : null;
  if (exp) parts.push("valid until " + exp);
  return parts.join(", ");
}

/** F-2770: the store's business registration number and tax ID as one footer line (null when neither is on file). */
export function storeRegistrationLine(l: { registrationNumber?: string | null; taxId?: string | null }): string | null {
  const parts: string[] = [];
  if (l.registrationNumber?.trim()) parts.push("Registration no. " + l.registrationNumber.trim());
  if (l.taxId?.trim()) parts.push("Tax ID " + l.taxId.trim());
  return parts.length ? parts.join(" · ") : null;
}

// F-1747: a store may only switch restricted-use products on once its own dealer / seller licence is on file and not expired.
export const LICENCE_REQUIRED_MESSAGE = "Add your dealer licence (number and expiry) in Settings > Store policies before activating restricted-use products.";
export const LICENCE_EXPIRED_MESSAGE = "Your dealer licence has expired. Update it in Settings > Store policies before activating restricted-use products.";
/** The reason a restricted product cannot be ACTIVE for this licence state, or null when it can. */
export function restrictedLicenceProblem(licenceNo: string | null | undefined, licenceExpiry: Date | string | null | undefined, now: Date = new Date()): string | null {
  if (!licenceNo || !licenceNo.trim()) return LICENCE_REQUIRED_MESSAGE;
  if (dealerLicenceExpired(licenceExpiry, now)) return LICENCE_EXPIRED_MESSAGE;
  return null;
}
