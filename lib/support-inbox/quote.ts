// F-1016: a large buyer (cooperative, big farm) who needs more than one cart line can hold asks the store for a quote. The request is filed in the
// store's inbox with a fixed subject prefix so staff can find it. Pure helpers (no I/O).
export const QUOTE_PREFIX = "[Quote request]";
export const QUOTE_FIELD_MAX = 120;
/** The cart line limit (lib/cart/cart.ts MAX_LINE_QUANTITY); at this quantity the cart offers a quote. */
export const QUOTE_OFFER_AT_QUANTITY = 999;

const oneLine = (v: unknown) => String(v ?? "").replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").trim().slice(0, QUOTE_FIELD_MAX);

/** True when the cart should offer "Request a quote" for a line of this quantity. */
export const shouldOfferQuote = (quantity: number): boolean => Number.isFinite(quantity) && quantity >= QUOTE_OFFER_AT_QUANTITY;

/** Keeps a wanted quantity as a positive whole number, or null when it is not one. */
export function parseWantedQuantity(v: unknown): number | null {
  const n = Number(String(v ?? "").trim());
  return Number.isInteger(n) && n >= 1 && n <= 10_000_000 ? n : null;
}

export function buildQuoteMessage(input: { product: unknown; quantity: unknown; message: string }): { subject: string; body: string } {
  const product = oneLine(input.product);
  const qty = parseWantedQuantity(input.quantity);
  const subject = `${QUOTE_PREFIX} ${product || "product"}${qty ? ` x ${qty}` : ""}`.slice(0, 150);
  const body = `Product: ${product || "(not given)"}\nQuantity wanted: ${qty ?? "(not given)"}\n\n${input.message}`;
  return { subject, body };
}

export const isQuoteSubject = (subject: string): boolean => subject.startsWith(QUOTE_PREFIX);

/** Link from the cart to the contact form with the quote topic and product filled in. */
export const quoteRequestHref = (product: string, quantity: number): string =>
  `/?topic=quote&product=${encodeURIComponent(oneLine(product))}&quantity=${encodeURIComponent(String(Math.max(1, Math.floor(quantity))))}#contact`;
