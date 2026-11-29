import { z } from "zod";
import { resolveIsoCountry } from "./country";
import { isValidGpsPin } from "./gps-pin";

// SF-B audit: zod 4 probes `new Function` (JIT) on first parse; the storefront CSP forbids eval, so /checkout fired a script-src
// violation report on every visit. jitless parsing is identical in behaviour and avoids the blocked probe.
z.config({ jitless: true });

// ============================================================================================
// Module 7.6 (SRS 4.3.4) — client-SAFE checkout contract (no Prisma / Redis import), shared by the
// /checkout page, the create-session route and the validate-discount route, so the form's inline
// validation and the server's authoritative validation can never disagree.
// ============================================================================================

/** The request header carrying the client-generated, per-checkout-ATTEMPT UUID. */
export const IDEMPOTENCY_HEADER = "Idempotency-Key";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function isValidIdempotencyKey(v: unknown): v is string {
  return typeof v === "string" && UUID_PATTERN.test(v);
}

export const APPLICATOR_LICENSE_MAX_LENGTH = 100;

/**
 * Shipping address collected on /checkout. The customer profile (User) stores no address at all,
 * so every field is collected here; the validated object is what lands in Order.shippingAddress
 * (same field names as Module 6.5's manual-order address, plus the recipient's fullName).
 */
// A-010: NUL / control characters cannot be stored by PostgreSQL (a NUL inside a jsonb string is SQLSTATE 22P05 and surfaced as a 500
// "We couldn't start your payment"). They are also never legitimate in a one-line address field, so they are a field error.
const NO_CONTROL = /^[^\u0000-\u001f\u007f]*$/;
const noControl = (s: string) => NO_CONTROL.test(s);
const CONTROL_MSG = "Remove special control characters.";

export const shippingAddressSchema = z.object({
  fullName: z.string().trim().min(1, "Enter the recipient's full name.").max(120, "Keep the name under 120 characters.").refine(noControl, CONTROL_MSG),
  phone: z
    .string()
    .trim()
    .min(1, "Enter a phone number so the courier can reach you.")
    .max(40, "That phone number is too long.")
    .regex(/^[0-9+()\-\s.]+$/, "Use digits, spaces and + ( ) - only.")
    // F-2408: "-" or "..." passed the character check; a real number has at least 7 digits.
    .refine((v) => v.replace(/\D/g, "").length >= 7, "Enter a phone number with at least 7 digits."),
  line1: z.string().trim().min(1, "Enter your street address or farm name.").max(200, "Keep this under 200 characters.").refine(noControl, CONTROL_MSG),
  line2: z.string().trim().max(200, "Keep this under 200 characters.").refine(noControl, CONTROL_MSG).optional().default(""),
  // F-1045: a farm address is often a village and a landmark, not a street: free-text directions the courier can follow.
  landmark: z.string().trim().max(200, "Keep this under 200 characters.").refine(noControl, CONTROL_MSG).optional(),
  // F-1045: optional GPS pin as "lat,lng" (filled by the "Use my location" button or typed).
  gpsPin: z.string().trim().max(40).refine((v) => v === "" || isValidGpsPin(v), "Use the format latitude,longitude, for example -1.28640,36.81720.").optional(),
  city: z.string().trim().min(1, "Enter your town or city.").max(100, "Keep this under 100 characters.").refine(noControl, CONTROL_MSG),
  region: z.string().trim().max(100, "Keep this under 100 characters.").refine(noControl, CONTROL_MSG).optional().default(""),
  postalCode: z.string().trim().max(20, "That postal code is too long.").refine(noControl, CONTROL_MSG).optional().default(""),
  // F-1046: must be a real country (name or ISO code) so tax and shipping rules never run on a typo such as "Keny".
  country: z.string().trim().min(1, "Enter your country.").max(100, "Keep this under 100 characters.").refine(noControl, CONTROL_MSG).refine((v) => resolveIsoCountry(v) !== null, "Choose your country from the list."),
});

export type ShippingAddress = z.infer<typeof shippingAddressSchema>;
export type ShippingAddressField = keyof ShippingAddress;
export type ShippingFieldErrors = Partial<Record<ShippingAddressField, string>>;

export const EMPTY_SHIPPING_ADDRESS: ShippingAddress = {
  fullName: "",
  phone: "",
  line1: "",
  line2: "",
  landmark: "",
  gpsPin: "",
  city: "",
  region: "",
  postalCode: "",
  country: "",
};

export function parseShippingAddress(
  raw: unknown
): { ok: true; data: ShippingAddress } | { ok: false; fieldErrors: ShippingFieldErrors } {
  const result = shippingAddressSchema.safeParse(raw ?? {});
  if (result.success) return { ok: true, data: result.data };
  const fieldErrors: ShippingFieldErrors = {};
  for (const issue of result.error.issues) {
    const field = issue.path[0] as ShippingAddressField | undefined;
    if (field && !fieldErrors[field]) fieldErrors[field] = issue.message;
  }
  return { ok: false, fieldErrors };
}

// ---- Per-item stock conflicts (create-session's 409 `insufficient_stock` body) ----------------

export type StockConflictItem = {
  productId: string;
  /** Current Product.stock at the moment of the request (0 for a product no longer sold). */
  available: number;
  /** The quantity the cart asked for. */
  requested: number;
  /** "unavailable" = archived/deactivated since it was added; absent = plain insufficient stock. */
  reason?: "unavailable" | "limit" | "min" | "step";
  /** For reason "step": the pack multiple the quantity must be a multiple of. */
  step?: number;
};

/** The per-line inline message (SRS 4.3.4's exact "Only 3 left — update quantity to continue"). */
export function stockConflictMessage(c: Pick<StockConflictItem, "available" | "reason">): string {
  if (c.reason === "limit") return `Limited to ${c.available} per order — update quantity to continue`; // F-1008
  if (c.reason === "min") return `Minimum order is ${c.available} — update quantity to continue`; // F-1015
  if (c.reason === "step") return `Sold in packs of ${c.available} — update quantity to continue`; // F-1015
  if (c.reason === "unavailable" || c.available <= 0) {
    return c.reason === "unavailable"
      ? "No longer available — remove it to continue"
      : "Out of stock — remove it to continue";
  }
  return `Only ${c.available} left — update quantity to continue`;
}

/** Successful create-session result (the ONLY shape the idempotency layer ever caches/replays). */
export type CheckoutSessionSuccess = { checkoutUrl: string; orderId: string };

/** Short human-facing order reference for the success page ("#A1B2C3D4"). */
export function orderReference(orderId: string): string {
  return `#${orderId.slice(-8).toUpperCase()}`;
}
