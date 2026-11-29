// Module 7.6 (SRS 4.3.4) — CLIENT-side Idempotency-Key lifecycle for the /checkout page.
//
// One UUID per checkout ATTEMPT. An attempt is identified by its "fingerprint" — the cart contents
// (productId:quantity for every line) plus the applied discount code. The rules:
//   * Same fingerprint  -> SAME key. A double-click, a retry after a network drop, or a reload of the
//     page mid-request all resend the same key, so the server's success-cache / DB unique index
//     returns the first attempt's result instead of creating a second order/Stripe session.
//   * Fingerprint changed (the farmer adjusted a quantity to resolve a stock conflict, removed a
//     line, applied/removed a code) -> a NEW key. Reusing the old key across a cart change is the
//     client-side bug SRS 4.3.4 forbids: the server would (correctly) replay the old success.
//   * Success -> the stored key is cleared (clearAttemptKey), so returning to /checkout later always
//     starts a fresh attempt.
// Persisted in sessionStorage (per tab) so a reload keeps the attempt; every access is try/catch'd
// (private mode / blocked storage just falls back to an in-memory key for this page view).

const STORAGE_KEY = "agrosphere.checkout-attempt";

let memory: { fingerprint: string; key: string } | null = null;

function uuidV4(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function checkoutFingerprint(
  lines: { productId: string; quantity: number }[],
  discountCode: string | null,
  /** Module 12.3 bundle lines: part of the cart, so a changed bundle quantity must start a NEW attempt too. */
  bundles: { bundleId: string; quantity: number }[] = []
): string {
  const cart = lines
    .map((l) => `${l.productId}:${l.quantity}`)
    .sort()
    .join("|");
  // Appended only when present, so a product-only cart keeps exactly the fingerprint it always had.
  const bundleKey = bundles.length
    ? `~${bundles
        .map((b) => `${b.bundleId}:${b.quantity}`)
        .sort()
        .join("|")}`
    : "";
  return `${cart}#${discountCode ?? ""}${bundleKey}`;
}

export function attemptKeyFor(fingerprint: string): string {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    const stored = raw ? (JSON.parse(raw) as { fingerprint?: string; key?: string }) : null;
    if (stored?.fingerprint === fingerprint && typeof stored.key === "string") return stored.key;
  } catch {
    if (memory?.fingerprint === fingerprint) return memory.key;
  }
  if (memory?.fingerprint === fingerprint) return memory.key;
  const key = uuidV4();
  memory = { fingerprint, key };
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(memory));
  } catch {
    /* in-memory only */
  }
  return key;
}

export function clearAttemptKey(): void {
  memory = null;
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    /* nothing stored */
  }
}
