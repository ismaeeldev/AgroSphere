// Module 15.6 - the PLATFORM's own Stripe account live-mode status (NOT per-tenant Express KYC, which 5.2/8.1 already cover).
//
// Source of truth: stripe.accounts.retrieveCurrent() returns the account the API key belongs to. Mapping (documented, from
// the Account object): details_submitted=false -> not_started; charges_enabled && payouts_enabled && nothing in
// requirements.currently_due/past_due -> active; anything in between (submitted but restricted, pending_verification, a
// disabled_reason, outstanding requirements) -> pending.
// IMPORTANT: Stripe returns the account's capabilities regardless of key mode, and a TEST key says nothing about LIVE activation.
// So a test key can never yield "active": it reports `not_started` with authoritative:false and the UI says "checked with a test
// key". Only a live key (production, STRIPE_ALLOW_LIVE=true) can produce an authoritative active/pending answer.
import type Stripe from "stripe";

export type PlatformLiveStatus = "active" | "pending" | "not_started";
export interface PlatformLiveModeStatus { status: PlatformLiveStatus; authoritative: boolean; keyMode: "live" | "test" | "unknown"; reason?: string }

type AccountLike = Pick<Stripe.Account, "details_submitted" | "charges_enabled" | "payouts_enabled"> & { requirements?: Partial<Pick<NonNullable<Stripe.Account["requirements"]>, "currently_due" | "past_due" | "pending_verification" | "disabled_reason">> | null };

export function keyModeOf(key: string | undefined): "live" | "test" | "unknown" {
  if (!key) return "unknown";
  if (key.startsWith("sk_live_") || key.startsWith("rk_live_")) return "live";
  if (key.startsWith("sk_test_") || key.startsWith("rk_test_")) return "test";
  return "unknown";
}

export function mapAccountToLiveStatus(a: AccountLike): { status: PlatformLiveStatus; reason?: string } {
  const r = a.requirements ?? {};
  const outstanding = (r.currently_due?.length ?? 0) + (r.past_due?.length ?? 0) + (r.pending_verification?.length ?? 0);
  if (!a.details_submitted) return { status: "not_started", reason: "business details not submitted" };
  if (a.charges_enabled && a.payouts_enabled && outstanding === 0 && !r.disabled_reason) return { status: "active" };
  return { status: "pending", reason: r.disabled_reason ?? (outstanding ? "requirements outstanding" : "charges or payouts not enabled yet") };
}

export async function getPlatformStripeLiveModeStatus(deps: { retrieve?: () => Promise<AccountLike>; key?: string } = {}): Promise<PlatformLiveModeStatus> {
  const key = deps.key ?? process.env.STRIPE_SECRET_KEY;
  const keyMode = keyModeOf(key);
  if (keyMode !== "live") {
    return { status: "not_started", authoritative: false, keyMode, reason: keyMode === "test" ? "checked with a test key: live status cannot be read" : "no Stripe key configured" };
  }
  try {
    const retrieve = deps.retrieve ?? (async () => (await import("./client")).getStripe().accounts.retrieveCurrent() as Promise<AccountLike>);
    const m = mapAccountToLiveStatus(await retrieve());
    return { ...m, authoritative: true, keyMode };
  } catch {
    // Never throws into the page: an API failure is "unknown", shown as not authoritative.
    return { status: "not_started", authoritative: false, keyMode, reason: "Stripe API unavailable" };
  }
}
