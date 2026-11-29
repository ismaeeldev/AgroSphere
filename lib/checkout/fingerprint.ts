import { createHash } from "node:crypto";

// Module 8.2 hardening - server-side checkout-attempt fingerprints. The CLIENT attempt key
// (attempt-key.ts) only covers cart contents + coupon code, so an address edit re-sends the SAME
// Idempotency-Key. These hashes let the server notice and refuse to replay a stale attempt.

/** JSON with object keys sorted recursively, so equal data always serialises identically. */
export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v === undefined ? null : v);
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .sort()
    .filter((k) => o[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`)
    .join(",")}}`;
}

export function sha256Hex(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

/** Structure of a cart / order: address + merged product lines + bundle lines (order independent). */
export function checkoutStructure(input: {
  address: unknown;
  lines: { productId: string; quantity: number }[];
  bundles: { bundleId: string; quantity: number }[];
}): string {
  const merged = new Map<string, number>();
  for (const l of input.lines) merged.set(l.productId, (merged.get(l.productId) ?? 0) + l.quantity);
  const lines = [...merged].map(([p, q]) => `${p}:${q}`).sort();
  const bundles = input.bundles.map((b) => `${b.bundleId}:${b.quantity}`).sort();
  return stableStringify({ a: normaliseAddress(input.address), l: lines, b: bundles });
}

function normaliseAddress(a: unknown): unknown {
  if (a === null || typeof a !== "object" || Array.isArray(a)) return a ?? null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(a as Record<string, unknown>)) out[k] = typeof v === "string" ? v.trim() : v;
  return out;
}

/** The fingerprint stored in Stripe Session metadata and compared on every retry. */
// F-2402: the customer's tax ID is part of the request, so a corrected ID is a new attempt (the open Session is retired, not reused).
export function checkoutFingerprint(structure: string, discountId: string | undefined, licenseRef: string | undefined, taxId?: string): string {
  return sha256Hex(`${structure}|${discountId ?? ""}|${licenseRef ?? ""}|${(taxId ?? "").trim().toUpperCase()}`).slice(0, 32);
}

/** Request-body hash used to scope the route's Redis success replay (address / code / license changes). */
export function requestBodyHash(body: Record<string, unknown> | null): string {
  if (!body) return "none";
  return sha256Hex(
    stableStringify({
      a: normaliseAddress(body.shippingAddress),
      d: typeof body.discountCode === "string" ? body.discountCode.trim() : "",
      l: typeof body.applicatorLicenseRef === "string" ? body.applicatorLicenseRef.trim() : "",
      g: body.groupOrderMembers ?? null,
      t: typeof body.customerTaxId === "string" ? body.customerTaxId.trim().toUpperCase() : "", // F-2402
    })
  ).slice(0, 32);
}
