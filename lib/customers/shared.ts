// Module 9.4 (SRS 3.9) - pure, client-safe constants/types/parsers for Customer Management.
import { zonedMidnightUtc } from "@/lib/tz";

export const CUSTOMERS_PATH = "/dashboard/customers";
export const SUPPORT_SETTINGS_PATH = "/dashboard/settings/support";

/** Orders whose money the tenant KEPT. Excludes cancelled, payment_failed, refunded and
 *  payment_confirmed_oversold (resolution pending), per the 9.4 spec. */
export const SPEND_STATUSES = ["payment_confirmed", "processing", "shipped", "delivered"] as const;

export const ORDER_TIERS = ["0", "1-4", "5+"] as const;
export type OrderTier = (typeof ORDER_TIERS)[number];
export const SPEND_TIERS = ["0", "1-2500", "2500+"] as const;
export type SpendTier = (typeof SPEND_TIERS)[number];
export const SPEND_TIER_BOUNDARY = 2500;

export const ORDER_TIER_LABELS: Record<OrderTier, string> = { "0": "No orders", "1-4": "1 to 4 orders", "5+": "5+ orders" };
export const SPEND_TIER_LABELS: Record<SpendTier, string> = { "0": "$0", "1-2500": "$1 - $2,500", "2500+": "$2,500+" };

/** Every role that makes a User a staff/platform account rather than a storefront customer. */
export const NON_CUSTOMER_ROLES = [
  "platform_owner",
  "platform_staff",
  "tenant_owner",
  "tenant_admin",
  "order_manager",
  "finance_manager",
  "product_manager",
  "content_manager",
  "field_officer",
] as const;

export const LIST_LIMIT = 500;
export const EXPORT_LIMIT = 10_000;
export const MAX_QUERY_LENGTH = 100;

export interface CustomerFilters {
  q: string;
  orderTier: OrderTier | null;
  spendTier: SpendTier | null;
  from: Date | null; // inclusive, UTC start of day
  to: Date | null; // inclusive, UTC end of day
}

export interface CustomerRowDTO {
  id: string;
  name: string;
  email: string;
  joinDate: string;
  orderCount: number;
  totalSpend: number;
  lastOrderDate: string | null;
  isBlocked: boolean;
}

export type ParsedFilters = { ok: true; filters: CustomerFilters } | { ok: false; message: string };

/** Audit C-005: the from/to day is the TENANT-LOCAL calendar day (the date picker is rendered in Tenant.timezone), like the orders list. */
function parseDay(raw: string, end: boolean, tz: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const check = new Date(`${raw}T00:00:00.000Z`);
  // Reject roll-over dates (V8 turns 2026-02-31 into 2026-03-03): the ISO date must round-trip.
  if (Number.isNaN(check.getTime()) || check.toISOString().slice(0, 10) !== raw) return null;
  const [y, m, d] = raw.split("-").map(Number);
  return end ? new Date(zonedMidnightUtc(y, m, d + 1, tz).getTime() - 1) : zonedMidnightUtc(y, m, d, tz);
}

/** One parser for the list route AND the export route, so the two can never disagree. */
export function parseCustomerFilters(sp: URLSearchParams, tz: string = "UTC"): ParsedFilters {
  const q = (sp.get("q") ?? "").trim();
  if (q.length > MAX_QUERY_LENGTH) return { ok: false, message: `Search is limited to ${MAX_QUERY_LENGTH} characters.` };
  const ot = sp.get("orderTier");
  const st = sp.get("spendTier");
  if (ot && ot !== "all" && !(ORDER_TIERS as readonly string[]).includes(ot)) return { ok: false, message: "Unknown order-count tier." };
  if (st && st !== "all" && !(SPEND_TIERS as readonly string[]).includes(st)) return { ok: false, message: "Unknown total-spend tier." };
  const fromRaw = sp.get("from");
  const toRaw = sp.get("to");
  const from = fromRaw ? parseDay(fromRaw, false, tz) : null;
  const to = toRaw ? parseDay(toRaw, true, tz) : null;
  if (fromRaw && !from) return { ok: false, message: "Invalid 'from' date." };
  if (toRaw && !to) return { ok: false, message: "Invalid 'to' date." };
  if (from && to && from > to) return { ok: false, message: "The 'from' date must be on or before the 'to' date." };
  return {
    ok: true,
    filters: {
      q,
      orderTier: ot && ot !== "all" ? (ot as OrderTier) : null,
      spendTier: st && st !== "all" ? (st as SpendTier) : null,
      from,
      to,
    },
  };
}

export function formatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

// ---- Support channel (SRS 3.9.1) ----
export const SUPPORT_PHONE_MAX = 40;
export const SUPPORT_HOURS_MAX = 200;
const EMAIL_RE = /^[^\s@<>()[\]\,;:"]+@[^\s@<>()[\]\,;:"]+\.[^\s@<>()[\]\,;:".]{2,}$/;

export interface SupportInput {
  supportEmail: string | null;
  supportPhone: string | null;
  supportHours: string | null;
}

export type SupportParse = { ok: true; data: SupportInput } | { ok: false; field: string; message: string };

export function parseSupportInput(body: unknown): SupportParse {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, field: "", message: "Invalid request." };
  const b = body as Record<string, unknown>;
  const known = new Set(["supportEmail", "supportPhone", "supportHours"]);
  for (const k of Object.keys(b)) if (!known.has(k)) return { ok: false, field: k, message: `Unknown field '${k}'.` };
  const str = (k: string): string | null | undefined => {
    const v = b[k];
    if (v === undefined || v === null) return null;
    return typeof v === "string" ? v.trim() : undefined;
  };
  const email = str("supportEmail");
  const phone = str("supportPhone");
  const hours = str("supportHours");
  if (email === undefined) return { ok: false, field: "supportEmail", message: "Support email must be text." };
  if (phone === undefined) return { ok: false, field: "supportPhone", message: "Phone must be text." };
  if (hours === undefined) return { ok: false, field: "supportHours", message: "Hours must be text." };
  if (!email) return { ok: false, field: "supportEmail", message: "Enter a support email address." };
  if (email.length > 254 || !EMAIL_RE.test(email)) return { ok: false, field: "supportEmail", message: "Enter a valid email address, like help@yourstore.com." };
  if (phone && (phone.length > SUPPORT_PHONE_MAX || !/^[0-9+()\-.\s]{5,}$/.test(phone) || phone.replace(/\D/g, "").length < 5)) {
    return { ok: false, field: "supportPhone", message: "Enter a valid phone number (digits, spaces, + ( ) - . only)." };
  }
  if (hours && hours.length > SUPPORT_HOURS_MAX) return { ok: false, field: "supportHours", message: `Hours can be at most ${SUPPORT_HOURS_MAX} characters.` };
  if (hours && /[\r\n]/.test(hours)) return { ok: false, field: "supportHours", message: "Hours must be a single line." };
  return { ok: true, data: { supportEmail: email, supportPhone: phone || null, supportHours: hours || null } };
}
