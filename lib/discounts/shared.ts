// Module 6.6 (SRS 3.5.4) — client-SAFE discount helpers (no Prisma client import), shared by the
// /dashboard/discounts UI, the discounts API routes, and lib/discounts/validate.ts. Keeping the
// code normalization, the derived-status computation and the input rules in ONE place means the
// Dialog's live preview, the server's save path and the checkout-time lookup can never disagree.

export type DiscountTypeValue = "percentage" | "fixed";
export type DiscountScopeValue = "store_wide" | "products" | "categories";

export const DISCOUNT_CODE_MAX_LENGTH = 40;
// Letters (any script), digits, hyphen and underscore. No whitespace — a farmer types this code
// at checkout, so "HARVEST 10" vs "HARVEST10" ambiguity is designed out at creation time.
// F-2118: ASCII only, so a code cannot be built with look-alike Cyrillic/Greek letters.
const CODE_PATTERN = /^[A-Z0-9_-]+$/;

/**
 * The single normalization used EVERYWHERE a code is stored or looked up: trim + uppercase.
 * The live Dialog preview, the API save path and validateDiscountCode's lookup all call this.
 * Uniqueness itself is enforced by the DB's functional index on lower(code) (see the 6.6
 * migration), so even a row written some other way can't collide case-insensitively.
 */
export function normalizeDiscountCode(raw: string): string {
  return raw.trim().toUpperCase();
}

// ---- Derived status — never stored (see the Discount model's comment) --------------------------

export type DiscountStatus = "active" | "scheduled" | "expired" | "exhausted" | "deactivated";

export interface DiscountStatusInput {
  isActive: boolean;
  startDate: Date | string | null;
  expiryDate: Date | string | null;
  usageLimitGlobal: number | null;
  redemptionsUsed: number;
}

/**
 * Precedence: manual kill switch first (the tenant's explicit intent wins over everything), then
 * expiry, then usage exhaustion, then a not-yet-reached startDate. Mirrors validateDiscountCode's
 * own check order so the list badge and the checkout rejection reason always agree.
 */
export function computeDiscountStatus(d: DiscountStatusInput, now: Date = new Date()): DiscountStatus {
  if (!d.isActive) return "deactivated";
  if (d.expiryDate && new Date(d.expiryDate).getTime() <= now.getTime()) return "expired";
  if (d.startDate && new Date(d.startDate).getTime() > now.getTime()) return "scheduled";
  if (d.usageLimitGlobal !== null && d.redemptionsUsed >= d.usageLimitGlobal) return "exhausted";
  return "active";
}

export const DISCOUNT_STATUS_LABELS: Record<DiscountStatus, string> = {
  active: "Active",
  scheduled: "Scheduled",
  expired: "Expired",
  exhausted: "Exhausted",
  deactivated: "Deactivated",
};

// Exact badge classes from the 6.6 UI Reference. "scheduled" is not in that list (the spec names
// four states); it reuses the neutral muted treatment.
export const DISCOUNT_STATUS_BADGE_CLASSES: Record<DiscountStatus, string> = {
  active: "bg-success/20 text-success-ink",
  scheduled: "bg-muted text-muted-foreground",
  expired: "bg-muted text-muted-foreground",
  exhausted: "bg-warning/20 text-warning-ink",
  deactivated: "bg-destructive/10 text-destructive/70",
};

// ---- Display formatting -------------------------------------------------------------------------

export function currencySymbol(currency: string): string {
  try {
    const parts = new Intl.NumberFormat("en-US", { style: "currency", currency }).formatToParts(0);
    return parts.find((p) => p.type === "currency")?.value ?? currency;
  } catch {
    return currency;
  }
}

export function formatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

/** "10% off" / "$5.00 off" */
export function formatDiscountValue(type: DiscountTypeValue, value: number, currency: string): string {
  if (type === "percentage") {
    return `${Number.isInteger(value) ? value : value.toFixed(2)}% off`;
  }
  return `${formatMoney(value, currency)} off`;
}

/** "12/50" when a global limit is set, "12 uses" when unlimited. */
export function formatDiscountUsage(redemptionsUsed: number, usageLimitGlobal: number | null): string {
  if (usageLimitGlobal !== null) return `${redemptionsUsed}/${usageLimitGlobal}`;
  return `${redemptionsUsed} ${redemptionsUsed === 1 ? "use" : "uses"}`;
}

// ---- Create/edit input validation (shared by client + server) ---------------------------------

export interface DiscountInput {
  code: string;
  type: DiscountTypeValue;
  value: number;
  usageLimitGlobal: number | null;
  usageLimitPerCustomer: number | null;
  minimumOrderValue: number | null;
  scope: DiscountScopeValue;
  scopeIds: string[];
  startDate: Date | null;
  expiryDate: Date | null;
  isActive: boolean;
}

export type DiscountInputField = keyof DiscountInput;

export type DiscountInputResult =
  | { ok: true; data: DiscountInput }
  | { ok: false; field: DiscountInputField; message: string };

function optionalNumber(v: unknown): number | null | "invalid" {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : "invalid";
}

function optionalDate(v: unknown): Date | null | "invalid" {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v !== "string" && !(v instanceof Date)) return "invalid";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "invalid" : d;
}

/**
 * Validates a raw create/edit payload. This is the SERVER-SIDE gate (the API calls it on every
 * POST/PATCH) — the Dialog calls the same function for instant inline feedback, but the server
 * never trusts that. Notably rejects a `percentage` value over 100 (SRS 3.5.4).
 */
export const DISCOUNT_USAGE_LIMIT_MAX = 1_000_000;

export function parseDiscountInput(raw: unknown, opts: { isEdit?: boolean } = {}): DiscountInputResult {
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;

  const code = typeof body.code === "string" ? normalizeDiscountCode(body.code) : "";
  if (!code) return { ok: false, field: "code", message: "A code is required." };
  if (code.length > DISCOUNT_CODE_MAX_LENGTH) {
    return { ok: false, field: "code", message: `Codes can be at most ${DISCOUNT_CODE_MAX_LENGTH} characters.` };
  }
  if (!CODE_PATTERN.test(code)) {
    return { ok: false, field: "code", message: "Use letters, numbers, hyphens or underscores only — no spaces." };
  }

  const type = body.type;
  if (type !== "percentage" && type !== "fixed") {
    return { ok: false, field: "type", message: "Choose a percentage or fixed-amount discount." };
  }

  const value = optionalNumber(body.value);
  if (value === null || value === "invalid") return { ok: false, field: "value", message: "Enter a discount value." };
  if (value <= 0) return { ok: false, field: "value", message: "The discount value must be greater than zero." };
  if (type === "percentage" && value > 100) {
    return { ok: false, field: "value", message: "A percentage discount can't be more than 100%." };
  }
  if (Math.round(value * 100) / 100 !== value) {
    return { ok: false, field: "value", message: "Use at most two decimal places." };
  }
  if (value >= 100_000_000) return { ok: false, field: "value", message: "That value is too large." };

  const usageLimitGlobal = optionalNumber(body.usageLimitGlobal);
  if (usageLimitGlobal === "invalid" || (usageLimitGlobal !== null && (!Number.isInteger(usageLimitGlobal) || usageLimitGlobal < 1))) {
    return { ok: false, field: "usageLimitGlobal", message: "Total uses must be a whole number of at least 1, or left blank for unlimited." };
  }

  if (usageLimitGlobal !== null && usageLimitGlobal > DISCOUNT_USAGE_LIMIT_MAX) {
    return { ok: false, field: "usageLimitGlobal", message: "Total uses can be at most 1,000,000." };
  }

  // usageLimitPerCustomer "defaults to 1" (SRS 3.5.4): an ABSENT key means 1. An explicit null/""
  // means the tenant deliberately cleared it to unlimited.
  const perCustomerRaw = "usageLimitPerCustomer" in body ? body.usageLimitPerCustomer : opts.isEdit ? null : 1;
  const usageLimitPerCustomer = optionalNumber(perCustomerRaw);
  if (
    usageLimitPerCustomer === "invalid" ||
    (usageLimitPerCustomer !== null && (!Number.isInteger(usageLimitPerCustomer) || usageLimitPerCustomer < 1))
  ) {
    return { ok: false, field: "usageLimitPerCustomer", message: "Uses per customer must be a whole number of at least 1, or blank for unlimited." };
  }

  if (usageLimitPerCustomer !== null && usageLimitPerCustomer > DISCOUNT_USAGE_LIMIT_MAX) {
    return { ok: false, field: "usageLimitPerCustomer", message: "Uses per customer can be at most 1,000,000." };
  }

  const minimumOrderValue = optionalNumber(body.minimumOrderValue);
  if (minimumOrderValue === "invalid" || (minimumOrderValue !== null && minimumOrderValue < 0)) {
    return { ok: false, field: "minimumOrderValue", message: "Minimum order value can't be negative." };
  }
  if (minimumOrderValue !== null && Math.round(minimumOrderValue * 100) / 100 !== minimumOrderValue) {
    return { ok: false, field: "minimumOrderValue", message: "Use at most two decimal places." }; // F-2120
  }
  if (minimumOrderValue !== null && minimumOrderValue >= 100_000_000) {
    return { ok: false, field: "minimumOrderValue", message: "That value is too large." };
  }

  const scope = body.scope ?? "store_wide";
  if (scope !== "store_wide" && scope !== "products" && scope !== "categories") {
    return { ok: false, field: "scope", message: "Choose where this discount applies." };
  }
  let scopeIds: string[] = [];
  if (scope !== "store_wide") {
    if (!Array.isArray(body.scopeIds) || body.scopeIds.some((id) => typeof id !== "string" || !id)) {
      return { ok: false, field: "scopeIds", message: "Pick at least one item." };
    }
    scopeIds = Array.from(new Set(body.scopeIds as string[]));
    if (scopeIds.length === 0) {
      return { ok: false, field: "scopeIds", message: scope === "products" ? "Pick at least one product." : "Pick at least one category." };
    }
    if (scopeIds.length > 500) return { ok: false, field: "scopeIds", message: "Too many items selected." };
  }

  const startDate = optionalDate(body.startDate);
  if (startDate === "invalid") return { ok: false, field: "startDate", message: "Enter a valid start date." };
  const expiryDate = optionalDate(body.expiryDate);
  if (expiryDate === "invalid") return { ok: false, field: "expiryDate", message: "Enter a valid expiry date." };
  if (startDate && expiryDate && startDate.getTime() >= expiryDate.getTime()) {
    return { ok: false, field: "expiryDate", message: "The expiry date must be after the start date." };
  }

  const isActive = body.isActive === undefined ? true : body.isActive === true;

  return {
    ok: true,
    data: { code, type, value, usageLimitGlobal, usageLimitPerCustomer, minimumOrderValue, scope, scopeIds, startDate, expiryDate, isActive },
  };
}

// ---- Checkout-side validation result (consumed by Module 7/8's checkout UI) --------------------

/**
 * Every reason validateDiscountCode can return, each with its OWN message — never a single
 * generic "invalid code". The four the SRS/6.6 spec name explicitly are `not_found`, `expired`,
 * `usage_limit_reached` and `below_minimum_order`; `inactive`, `not_started` and
 * `customer_limit_reached` cover the remaining checks of the spec's check order (isActive,
 * startDate, usageLimitPerCustomer) so those don't have to borrow another reason's wording.
 */
export type DiscountValidationReason =
  | "not_found"
  | "inactive"
  | "expired"
  | "not_started"
  | "usage_limit_reached"
  | "customer_limit_reached"
  | "below_minimum_order";

export const DISCOUNT_REASON_MESSAGES: Record<Exclude<DiscountValidationReason, "below_minimum_order">, string> = {
  not_found: "Code not found",
  inactive: "This code is no longer active",
  expired: "This code has expired",
  not_started: "This code isn't active yet",
  usage_limit_reached: "This code has reached its usage limit",
  customer_limit_reached: "You've already used this code the maximum number of times",
};

export function belowMinimumMessage(minimum: number, currency: string): string {
  return `This code requires a minimum order of ${formatMoney(minimum, currency)}`;
}
