// F-1057: a farmer who has a problem AFTER using a product (crop damage, injury, a suspected fake) can say so on the store's contact form. The message is
// filed in the store's inbox with a fixed subject prefix, carries the product name and lot number, and staff are e-mailed at once. Pure helpers (no I/O).
export const INCIDENT_PREFIX = "[Product incident]";
export const INCIDENT_FIELD_MAX = 120;

const oneLine = (v: unknown) => String(v ?? "").replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").trim().slice(0, INCIDENT_FIELD_MAX);

/** Builds the stored subject and body for an incident report; the farmer's own words stay untouched after the structured header lines. */
export function buildIncidentMessage(input: { product: unknown; lot: unknown; message: string }): { subject: string; body: string } {
  const product = oneLine(input.product);
  const lot = oneLine(input.lot);
  const subject = `${INCIDENT_PREFIX} ${product || "product problem"}`.slice(0, 150);
  const body = `Product: ${product || "(not given)"}\nLot / batch number: ${lot || "(not given)"}\n\n${input.message}`;
  return { subject, body };
}

export const isIncidentSubject = (subject: string): boolean => subject.startsWith(INCIDENT_PREFIX);
