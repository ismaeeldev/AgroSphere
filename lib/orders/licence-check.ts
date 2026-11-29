// F-1378: an order that carries an applicator licence (restricted-use goods) must have that licence checked by staff before it is processed.
export function licenceCheckRequired(o: { applicatorCredentialRef: string | null; credentialVerifiedAt: Date | string | null }): boolean {
  return !!o.applicatorCredentialRef?.trim() && !o.credentialVerifiedAt;
}
export const LICENCE_UNVERIFIED_MESSAGE = "This order contains restricted-use products. Check the buyer's applicator licence and record it as verified before processing.";
