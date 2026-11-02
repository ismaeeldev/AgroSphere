import { z } from "zod";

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
export const shippingAddressSchema = z.object({
  fullName: z.string().trim().min(1, "Enter the recipient's full name.").max(120, "Keep the name under 120 characters."),
  phone: z
    .string()
    .trim()
    .min(1, "Enter a phone number so the courier can reach you.")
    .max(40, "That phone number is too long.")
    .regex(/^[0-9+()\-\s.]+$/, "Use digits, spaces and + ( ) - only."),
  line1: z.string().trim().min(1, "Enter your street address or farm name.").max(200, "Keep this under 200 characters."),
  line2: z.string().trim().max(200, "Keep this under 200 characters.").optional().default(""),
  city: z.string().trim().min(1, "Enter your town or city.").max(100, "Keep this under 100 characters."),
  region: z.string().trim().max(100, "Keep this under 100 characters.").optional().default(""),
  postalCode: z.string().trim().max(20, "That postal code is too long.").optional().default(""),
  country: z.string().trim().min(1, "Enter your country.").max(100, "Keep this under 100 characters."),
});

export type ShippingAddress = z.infer<typeof shippingAddressSchema>;
export type ShippingAddressField = keyof ShippingAddress;
export type ShippingFieldErrors = Partial<Record<ShippingAddressField, string>>;

export const EMPTY_SHIPPING_ADDRESS: ShippingAddress = {
  fullName: "",
  phone: "",
  line1: "",
  line2: "",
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
  reason?: "unavailable";
};

/** The per-line inline message (SRS 4.3.4's exact "Only 3 left — update quantity to continue"). */
export function stockConflictMessage(c: Pick<StockConflictItem, "available" | "reason">): string {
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
