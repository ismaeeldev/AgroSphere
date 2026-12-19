// SF2 (requirements added by decision): pure, client-safe rules for the tenant's shipping and policy settings, the return window,
// return reasons and the minimum order. No I/O, so the same code runs in the dashboard form, the API route and the tests.

import { zonedMidnightUtc } from "@/lib/tz";
import { resolveIsoCountry } from "@/lib/checkout/country";

export const POLICY_TEXT_MAX = 2000;
export const LEAD_TIME_MAX = 120;
export const TAX_ID_MAX = 40;
export const LEGAL_NAME_MAX = 120;
export const LEGAL_ADDRESS_MAX = 300;
export const DEALER_LICENCE_NO_MAX = 60;
export const DEALER_LICENCE_ISSUER_MAX = 100;
export const RETURN_WINDOW_MAX_DAYS = 365;
export const MIN_ORDER_MAX = 1_000_000;
/** Window used when the tenant sets a returns policy but no window of its own. */
export const DEFAULT_RETURN_WINDOW_DAYS = 14;

export type StorePolicies = {
  deliveryLeadTime: string | null;
  minimumOrderAmount: number | null;
  shippingPolicy: string | null;
  returnsPolicy: string | null;
  returnWindowDays: number | null;
  /** F-245: false = a customer cannot cancel an order themselves once it is paid (Stripe keeps its fee on a refund); returns still work. */
  customerCancelAfterPayment: boolean;
  /** F-237: true = new customer reviews wait for staff approval (created hidden). */
  holdNewReviews: boolean;
  /** F-1668: ISO 3166-1 alpha-2 store country; locked once a Stripe Connect account exists. */
  country: string | null;
  taxId: string | null;
  /** F-1052: legal entity name and registered address, printed with the tax ID on invoices and credit notes. */
  legalName: string | null;
  legalAddress: string | null;
  /** F-1379: the store's dealer licence (number, issuer, expiry as YYYY-MM-DD). */
  dealerLicenceNo: string | null;
  dealerLicenceIssuer: string | null;
  dealerLicenceExpiry: string | null;
  /** SF-C: announcement bar (shown while announcementEndsAt is empty or in the future), closed notice (non-empty = closed to checkout), own privacy/terms text. */
  announcementText: string | null;
  announcementLink: string | null;
  /** ISO string (JSON-safe for unstable_cache and the settings API). */
  announcementEndsAt: string | null;
  /** M4: visual variant of the announcement bar. null = the original look (info). Cleared together with the text. */
  announcementVariant: AnnouncementVariant | null;
  storeClosedMessage: string | null;
  privacyPolicy: string | null;
  termsPolicy: string | null;
};

export const ANNOUNCEMENT_MAX = 160;
export const ANNOUNCEMENT_VARIANTS = ["info", "offer", "warning"] as const;
export type AnnouncementVariant = (typeof ANNOUNCEMENT_VARIANTS)[number];
export function isAnnouncementVariant(v: unknown): v is AnnouncementVariant {
  return typeof v === "string" && (ANNOUNCEMENT_VARIANTS as readonly string[]).includes(v);
}
export const CLOSED_MESSAGE_MAX = 300;

export const EMPTY_POLICIES: StorePolicies = { deliveryLeadTime: null, minimumOrderAmount: null, shippingPolicy: null, returnsPolicy: null, returnWindowDays: null, customerCancelAfterPayment: true, holdNewReviews: false, country: null, taxId: null, legalName: null, legalAddress: null, dealerLicenceNo: null, dealerLicenceIssuer: null, dealerLicenceExpiry: null, announcementText: null, announcementLink: null, announcementEndsAt: null, announcementVariant: null, storeClosedMessage: null, privacyPolicy: null, termsPolicy: null };

export type PolicyParse = { ok: true; data: StorePolicies } | { ok: false; field: string; message: string };

export function parsePolicyInput(body: unknown, timeZone: string = "UTC"): PolicyParse {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, field: "", message: "Invalid request." };
  const b = body as Record<string, unknown>;
  const known = new Set(Object.keys(EMPTY_POLICIES));
  for (const k of Object.keys(b)) if (!known.has(k)) return { ok: false, field: k, message: `Unknown field '${k}'.` };
  const text = (k: string, max: number, multiline: boolean): string | null | undefined => {
    const v = b[k];
    if (v === undefined || v === null || v === "") return null;
    if (typeof v !== "string") return undefined;
    const t = v.trim();
    if (!t) return null;
    if (t.length > max) return undefined;
    if (!multiline && /[\r\n]/.test(t)) return undefined;
    return t;
  };
  const lead = text("deliveryLeadTime", LEAD_TIME_MAX, false);
  if (lead === undefined) return { ok: false, field: "deliveryLeadTime", message: `Delivery time must be one line of at most ${LEAD_TIME_MAX} characters.` };
  const shipping = text("shippingPolicy", POLICY_TEXT_MAX, true);
  if (shipping === undefined) return { ok: false, field: "shippingPolicy", message: `Shipping policy can be at most ${POLICY_TEXT_MAX} characters.` };
  const returns = text("returnsPolicy", POLICY_TEXT_MAX, true);
  if (returns === undefined) return { ok: false, field: "returnsPolicy", message: `Returns policy can be at most ${POLICY_TEXT_MAX} characters.` };
  // F-1668: optional store country; accepts a name or an ISO code, stored as the 2-letter code.
  const rawCountry = typeof b.country === "string" ? b.country.trim() : "";
  const country = rawCountry === "" ? null : resolveIsoCountry(rawCountry);
  if (rawCountry !== "" && country === null) return { ok: false, field: "country", message: "Enter your country as a name or a 2-letter code (for example Kenya or KE)." };
  const taxId = text("taxId", TAX_ID_MAX, false);
  if (taxId === undefined || (taxId && !/^[A-Za-z0-9][A-Za-z0-9 .\-\/]*$/.test(taxId))) {
    return { ok: false, field: "taxId", message: "Tax ID can use letters, digits, spaces and . - / only (max 40)." };
  }
  const legalName = text("legalName", LEGAL_NAME_MAX, false);
  if (legalName === undefined) return { ok: false, field: "legalName", message: `Legal name must be one line of at most ${LEGAL_NAME_MAX} characters.` };
  const legalAddress = text("legalAddress", LEGAL_ADDRESS_MAX, true);
  if (legalAddress === undefined) return { ok: false, field: "legalAddress", message: `Legal address can be at most ${LEGAL_ADDRESS_MAX} characters.` };
  const licNo = text("dealerLicenceNo", DEALER_LICENCE_NO_MAX, false);
  if (licNo === undefined || (licNo && !/^[A-Za-z0-9][A-Za-z0-9 .\-/#_,]*$/.test(licNo))) return { ok: false, field: "dealerLicenceNo", message: `Licence number can use letters, digits, spaces and . - / # _ , only (max ${DEALER_LICENCE_NO_MAX}).` };
  const licIssuer = text("dealerLicenceIssuer", DEALER_LICENCE_ISSUER_MAX, false);
  if (licIssuer === undefined) return { ok: false, field: "dealerLicenceIssuer", message: `Issuer must be one line of at most ${DEALER_LICENCE_ISSUER_MAX} characters.` };
  let licExpiry: string | null = null;
  const rawLicExp = b.dealerLicenceExpiry;
  if (rawLicExp !== undefined && rawLicExp !== null && rawLicExp !== "") {
    if (typeof rawLicExp !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(rawLicExp) || Number.isNaN(new Date(rawLicExp + "T00:00:00Z").getTime())) return { ok: false, field: "dealerLicenceExpiry", message: "Enter the licence expiry date as YYYY-MM-DD." };
    licExpiry = rawLicExp;
  }
  if (licExpiry && !licNo) return { ok: false, field: "dealerLicenceNo", message: "Enter the licence number that this expiry date belongs to." };
  const ann = text("announcementText", ANNOUNCEMENT_MAX, false);
  if (ann === undefined) return { ok: false, field: "announcementText", message: `Announcement must be one line of at most ${ANNOUNCEMENT_MAX} characters.` };
  const closed = text("storeClosedMessage", CLOSED_MESSAGE_MAX, false);
  if (closed === undefined) return { ok: false, field: "storeClosedMessage", message: `Closed message must be one line of at most ${CLOSED_MESSAGE_MAX} characters.` };
  const privacy = text("privacyPolicy", POLICY_TEXT_MAX * 4, true);
  if (privacy === undefined) return { ok: false, field: "privacyPolicy", message: `Privacy policy can be at most ${POLICY_TEXT_MAX * 4} characters.` };
  const terms = text("termsPolicy", POLICY_TEXT_MAX * 4, true);
  if (terms === undefined) return { ok: false, field: "termsPolicy", message: `Terms can be at most ${POLICY_TEXT_MAX * 4} characters.` };
  const link = text("announcementLink", 300, false);
  if (link === undefined || (link && !isSafeAnnouncementLink(link))) return { ok: false, field: "announcementLink", message: "Link must be a path starting with / or an https:// address." };
  let variant: AnnouncementVariant | null = null;
  if (b.announcementVariant !== undefined && b.announcementVariant !== null && b.announcementVariant !== "") {
    if (!isAnnouncementVariant(b.announcementVariant)) return { ok: false, field: "announcementVariant", message: "Variant must be info, offer or warning." };
    variant = b.announcementVariant;
  }
  let endsAt: string | null = null;
  const rawEnd = b.announcementEndsAt;
  if (rawEnd !== undefined && rawEnd !== null && rawEnd !== "") {
    const d = typeof rawEnd === "string" ? new Date(rawEnd) : null;
    if (!d || Number.isNaN(d.getTime())) return { ok: false, field: "announcementEndsAt", message: "Enter a valid end date." };
    // A bare date ("2026-12-31", what the date picker sends) means "through the END of that day IN THE STORE'S TIMEZONE": the last millisecond before the next local midnight.
    const ymd = typeof rawEnd === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(rawEnd.trim()) : null;
    endsAt = ymd ? new Date(zonedMidnightUtc(Number(ymd[1]), Number(ymd[2]), Number(ymd[3]) + 1, timeZone).getTime() - 1).toISOString() : d.toISOString();
  }
  let min: number | null = null;
  const rawMin = b.minimumOrderAmount;
  if (rawMin !== undefined && rawMin !== null && rawMin !== "") {
    const n = typeof rawMin === "number" ? rawMin : typeof rawMin === "string" && /^\d{1,7}(\.\d{1,2})?$/.test(rawMin.trim()) ? Number(rawMin) : NaN;
    if (!Number.isFinite(n) || n < 0 || n > MIN_ORDER_MAX) return { ok: false, field: "minimumOrderAmount", message: "Minimum order must be a positive amount with at most 2 decimals." };
    min = n > 0 ? Math.round(n * 100) / 100 : null;
  }
  let days: number | null = null;
  const rawDays = b.returnWindowDays;
  if (rawDays !== undefined && rawDays !== null && rawDays !== "") {
    const n = typeof rawDays === "number" ? rawDays : typeof rawDays === "string" && /^\d{1,3}$/.test(rawDays.trim()) ? Number(rawDays) : NaN;
    if (!Number.isInteger(n) || n < 0 || n > RETURN_WINDOW_MAX_DAYS) return { ok: false, field: "returnWindowDays", message: `Return window must be a whole number of days from 0 to ${RETURN_WINDOW_MAX_DAYS} (0 turns return requests off).` };
    days = n;
  }
  return { ok: true, data: { deliveryLeadTime: lead, minimumOrderAmount: min, shippingPolicy: shipping, returnsPolicy: returns, returnWindowDays: days, country, holdNewReviews: b.holdNewReviews === true || b.holdNewReviews === "yes" || b.holdNewReviews === "true", customerCancelAfterPayment: !(b.customerCancelAfterPayment === false || b.customerCancelAfterPayment === "no" || b.customerCancelAfterPayment === "false"), taxId, legalName, legalAddress, dealerLicenceNo: licNo, dealerLicenceIssuer: licIssuer, dealerLicenceExpiry: licExpiry, announcementText: ann, announcementLink: ann ? link : null, announcementEndsAt: ann ? endsAt : null, announcementVariant: ann ? variant : null, storeClosedMessage: closed, privacyPolicy: privacy, termsPolicy: terms } };
}

/** Customer-facing minimum order check on the pre-tax net total. */
export function belowMinimumOrder(net: number, minimum: number | null | undefined): { below: boolean; shortBy: number } {
  if (!minimum || minimum <= 0) return { below: false, shortBy: 0 };
  const short = Math.round((minimum - net) * 100) / 100;
  return short > 0 ? { below: true, shortBy: short } : { below: false, shortBy: 0 };
}

export function minimumOrderMessage(minimum: number, shortBy: number, money: (n: number) => string): string {
  return `This store's minimum order is ${money(minimum)}, counted after discounts and before tax. Add ${money(shortBy)} more to check out.`; // F-261: the rule is stated
}

// ---- Returns ----------------------------------------------------------------------------------------------------------------
export const RETURN_REASONS = [
  { code: "damaged", label: "Arrived damaged or leaking" },
  { code: "wrong_item", label: "Received the wrong item" },
  { code: "not_as_described", label: "Not as described" },
  { code: "expired", label: "Expired or near expiry" },
  { code: "no_longer_needed", label: "No longer needed" },
  { code: "other", label: "Something else" },
] as const;
export type ReturnReasonCode = (typeof RETURN_REASONS)[number]["code"];
export const RETURN_REASON_LABELS: Record<string, string> = Object.fromEntries(RETURN_REASONS.map((r) => [r.code, r.label]));
export const RETURN_NOTE_MAX = 1000;
export const RETURN_STAFF_NOTE_MAX = 1000;
export const RETURN_STATUSES = ["new", "approved", "rejected", "refunded"] as const;
export type ReturnStatus = (typeof RETURN_STATUSES)[number];
export const RETURN_STATUS_LABELS: Record<ReturnStatus, string> = { new: "New", approved: "Approved", rejected: "Rejected", refunded: "Refunded" };

/** A staff-allowed move. refunded is set by the refund flow's follow-up; staff can approve/reject a new request and mark an approved one refunded. */
export const RETURN_TRANSITIONS: Record<ReturnStatus, ReturnStatus[]> = { new: ["approved", "rejected"], approved: ["refunded", "rejected"], rejected: [], refunded: [] };

/** Statuses from which a customer may still ask for a return (the order was delivered or at least paid and sent). */
export const RETURNABLE_ORDER_STATUSES = ["shipped", "delivered"] as const;

/** F-223: after this many rejected requests on one order the customer must contact the store instead of re-submitting. */
export const MAX_REJECTED_RETURNS_PER_ORDER = 3;

export type ReturnEligibility = { ok: true; daysLeft: number } | { ok: false; reason: "disabled" | "status" | "window" | "open_exists" | "rejected_limit" };

/**
 * Eligibility for a new return request. The window counts from the order date (Order has no delivered-at column); a tenant that has
 * not configured a window gets DEFAULT_RETURN_WINDOW_DAYS only when it wrote a returns policy, otherwise requests are off (0 = off).
 */
export function returnEligibility(input: { status: string; createdAt: Date; deliveredAt?: Date | null; now: Date; windowDays: number | null; hasPolicy: boolean; hasOpenRequest: boolean; rejectedCount?: number }): ReturnEligibility {
  const window = input.windowDays ?? (input.hasPolicy ? DEFAULT_RETURN_WINDOW_DAYS : 0);
  if (window <= 0) return { ok: false, reason: "disabled" };
  if (!(RETURNABLE_ORDER_STATUSES as readonly string[]).includes(input.status)) return { ok: false, reason: "status" };
  if (input.hasOpenRequest) return { ok: false, reason: "open_exists" };
  if ((input.rejectedCount ?? 0) >= MAX_REJECTED_RETURNS_PER_ORDER) return { ok: false, reason: "rejected_limit" };
  // SD-232: the window starts at delivery; orders never delivered (or delivered before deliveredAt existed) fall back to creation.
  const windowStart = input.deliveredAt ?? input.createdAt;
  const ageDays = (input.now.getTime() - windowStart.getTime()) / 86_400_000;
  if (ageDays > window) return { ok: false, reason: "window" };
  return { ok: true, daysLeft: Math.max(0, Math.ceil(window - ageDays)) };
}

export function parseReturnInput(body: unknown): { ok: true; reason: ReturnReasonCode; note: string } | { ok: false; field: string; message: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const reason = typeof b.reason === "string" ? b.reason : "";
  if (!RETURN_REASONS.some((r) => r.code === reason)) return { ok: false, field: "reason", message: "Choose a reason for the return." };
  const note = typeof b.note === "string" ? b.note.trim() : "";
  if (note.length > RETURN_NOTE_MAX) return { ok: false, field: "note", message: `Keep the note under ${RETURN_NOTE_MAX} characters.` };
  if (reason === "other" && note.length < 5) return { ok: false, field: "note", message: "Please tell us a little more." };
  return { ok: true, reason: reason as ReturnReasonCode, note };
}

/** Announcement links: an internal path ("/products") or an https URL. Protocol-relative ("//x") and every other scheme are refused. */
export function isSafeAnnouncementLink(v: string): boolean {
  // Any control character, space or backslash is refused: browsers delete tabs / newlines inside a URL, so "/<TAB>/evil.com" would become "//evil.com".
  if (/[\u0000-\u0020\u007f\\]/.test(v)) return false;
  if (v.startsWith("/")) return !v.startsWith("//");
  try {
    return new URL(v).protocol === "https:";
  } catch {
    return false;
  }
}

export type StoreNotice = { kind: "closed" | "announcement"; text: string; link: string | null; endsAt: string | null; variant?: AnnouncementVariant | null };

/** The ONE notice the bar shows: a closed notice always wins; an announcement only while it has not ended. Pure, so it is unit-tested. */
export function resolveStoreNotice(p: Pick<StorePolicies, "announcementText" | "announcementLink" | "announcementEndsAt" | "storeClosedMessage"> & { announcementVariant?: AnnouncementVariant | null }, now: Date): StoreNotice | null {
  if (p.storeClosedMessage) return { kind: "closed", text: p.storeClosedMessage, link: null, endsAt: null };
  if (!p.announcementText) return null;
  if (p.announcementEndsAt && new Date(p.announcementEndsAt).getTime() <= now.getTime()) return null;
  return { kind: "announcement", text: p.announcementText, link: p.announcementLink && isSafeAnnouncementLink(p.announcementLink) ? p.announcementLink : null, endsAt: p.announcementEndsAt, variant: p.announcementVariant ?? null };
}

/** Minimum order amount for display: currency formatted when the store's currency is known, else the plain 2-decimal number (never a guessed currency). */
export function formatMinimumOrder(amount: number, currency: string | null | undefined): string {
  if (currency) {
    try {
      return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amount);
    } catch {
      /* unknown code: fall through */
    }
  }
  return amount.toFixed(2);
}

/** F-1080: one line for the product page: how long a customer has to ask for a return. Null when the store does not take online return requests (or has no returns policy). */
export function returnWindowSummary(p: { returnWindowDays: number | null; returnsPolicy: string | null }): string | null {
  const days = p.returnWindowDays ?? (p.returnsPolicy && p.returnsPolicy.trim() ? DEFAULT_RETURN_WINDOW_DAYS : null);
  if (days === null || days <= 0) return null;
  return `Returns: you can ask for a return within ${days} ${days === 1 ? "day" : "days"} of delivery. See the store's returns policy for what is accepted.`;
}
