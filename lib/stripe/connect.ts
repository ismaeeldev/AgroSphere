import type Stripe from "stripe";
import { accountIdColumns, accountIdHash, accountIdWhere, decryptAccountId } from "@/lib/stripe/connect-account-crypto";
import { invalidatePaymentReadiness } from "@/lib/checkout/readiness";
import { prisma } from "@/lib/prisma";
import { resolveIsoCountry } from "@/lib/checkout/country";
import { getStripe } from "./client";

// Module 8.1 — Express connected-account creation + Account Link generation.

type StripeLike = Pick<Stripe, "accounts" | "accountLinks">;

/**
 * Module 8 audit B4 — account country / currency. Tenant has NO country column (and a currency
 * does not identify a country), so the only safe sources are: `STRIPE_CONNECT_DEFAULT_COUNTRY`
 * (ISO code, optional; unset = the platform account's own country, the single-country assumption
 * the product launched with) and the tenant's own `defaultCurrency`. `country` cannot be changed
 * after creation, so it is never guessed. If Stripe rejects the currency for that country the
 * account is created again without it (Stripe then picks the country's default).
 */
/** F-1668: the store's own country wins; the env default is only the fallback for stores that never set one. */
export function accountCountry(tenantCountry?: string | null, env: NodeJS.ProcessEnv = process.env): string | undefined {
  return (tenantCountry && /^[A-Z]{2}$/.test(tenantCountry) ? tenantCountry : null) ?? resolveIsoCountry(env.STRIPE_CONNECT_DEFAULT_COUNTRY) ?? undefined;
}

/** Errors that mean "this connected account is gone / no longer ours" (deauthorised, deleted). */
export function isDeadAccountError(err: unknown): boolean {
  const e = err as { type?: string; code?: string; statusCode?: number; message?: string } | null;
  if (!e || typeof e !== "object") return false;
  if (e.type === "StripePermissionError") return true;
  if (e.code === "account_invalid" || e.code === "resource_missing") return true;
  return e.statusCode === 403 && /access|account/i.test(e.message ?? "");
}

/**
 * Returns the tenant's Connect account id, creating the Express account if there is none yet.
 * Race-safe against a double-click / two tabs: the Stripe create call carries a deterministic
 * idempotency key (so concurrent calls get the SAME account back from Stripe), and the DB write
 * is a conditional `updateMany ... WHERE stripeConnectAccountId IS NULL` — whichever write loses
 * re-reads the winner's id instead of overwriting it.
 *
 * `replacing` (audit B1/B7): the id of a dead account that was just reset. It is part of the
 * idempotency key, so recreating after a deauthorisation does not replay the dead account that
 * the plain key would still return for 24h, while concurrent recreations still converge.
 */
export async function ensureConnectAccount(
  tenantId: string,
  opts: { replacing?: string; stripe?: StripeLike } = {}
): Promise<string> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { stripeConnectAccountId: true, ownerEmail: true, name: true, isDemo: true, defaultCurrency: true, country: true },
  });
  if (!tenant) throw new Error("Tenant not found.");
  if (tenant.stripeConnectAccountId) return decryptAccountId(tenant.stripeConnectAccountId) as string;
  // Module 15.4 demo-tenant lock (defence in depth, same rule as assessCheckoutGate): the demo
  // tenant may only ever create TEST-mode Stripe resources.
  const demoKey = process.env.STRIPE_SECRET_KEY ?? "";
  if (tenant.isDemo && (/^(sk|rk)_live_/.test(demoKey) || !/^(sk|rk)_test_/.test(demoKey))) {
    throw new Error("The demo tenant can only use Stripe test mode.");
  }

  const stripe = opts.stripe ?? getStripe();
  const countrySuffix = tenant.country ? `-${tenant.country}` : ""; // a changed country must not replay an account created for another one
  const keyBase = opts.replacing
    ? `agrosphere-connect-account-v2-${tenantId}-after-${opts.replacing}${countrySuffix}`
    : `agrosphere-connect-account-v2-${tenantId}${countrySuffix}`;
  const base: Stripe.AccountCreateParams = {
    // Express-equivalent via `controller` (the legacy `type: "express"` is rejected by Stripe once the platform is the losses collector,
    // which is the default Connect setup): Stripe-hosted Express dashboard and onboarding, platform pays Stripe fees and bears losses.
    controller: { stripe_dashboard: { type: "express" }, fees: { payer: "application" }, losses: { payments: "application" }, requirement_collection: "stripe" },
    email: tenant.ownerEmail ?? undefined,
    business_profile: { name: tenant.name },
    capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
    metadata: { tenantId },
  };
  const country = accountCountry(tenant.country);
  if (country) base.country = country;
  const currency = /^[A-Za-z]{3}$/.test(tenant.defaultCurrency ?? "") ? tenant.defaultCurrency.toLowerCase() : null;

  let account: Stripe.Account;
  try {
    account = await stripe.accounts.create(
      currency ? { ...base, default_currency: currency } : base,
      { idempotencyKey: keyBase }
    );
  } catch (err) {
    const e = err as { type?: string; param?: string };
    if (currency && e?.type === "StripeInvalidRequestError" && e.param === "default_currency") {
      account = await stripe.accounts.create(base, { idempotencyKey: `${keyBase}-nocur` });
    } else {
      throw err;
    }
  }

  await prisma.tenant.updateMany({
    where: { id: tenantId, stripeConnectAccountId: null },
    data: accountIdColumns(account.id),
  });
  const after = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { stripeConnectAccountId: true } });
  return decryptAccountId(after?.stripeConnectAccountId) ?? account.id;
}

/** Clears a dead account (deauthorised / deleted) so the next ensureConnectAccount makes a fresh one. */
export async function resetDeadConnectAccount(tenantId: string, deadAccountId: string): Promise<void> {
  await prisma.tenant.updateMany({
    where: { id: tenantId, ...accountIdWhere(deadAccountId) },
    data: { stripeConnectAccountId: null, stripeConnectAccountIdHash: null, stripeOnboardingComplete: false, stripeDetailsSubmitted: false },
  });
  invalidatePaymentReadiness(tenantId);
}

/** Origin of the tenant's own storefront host: never derived from the request's Host header (audit B9). */
export function tenantOrigin(subdomain: string, env: NodeJS.ProcessEnv = process.env): string {
  const root = env.ROOT_DOMAIN ?? "localhost:3000";
  // A localhost root domain has no TLS even in a production BUILD run locally, so it is always http; real domains are https in production.
  const host = root.split(":")[0].toLowerCase();
  const local = host === "localhost" || host.endsWith(".localhost");
  return `${env.NODE_ENV === "production" && !local ? "https" : "http"}://${subdomain}.${root}`;
}

/** A fresh, single-use onboarding link. `refresh_url` re-enters the connect route (expired link). */
export async function createOnboardingLink(
  accountId: string,
  origin: string,
  stripe: StripeLike = getStripe()
): Promise<Stripe.AccountLink> {
  return stripe.accountLinks.create({
    account: accountId,
    type: "account_onboarding",
    refresh_url: `${origin}/api/dashboard/billing/stripe/connect`,
    return_url: `${origin}/dashboard/billing/stripe/return`,
  });
}

/**
 * Ensure an account exists and return an onboarding link for it. If Stripe says the stored account
 * is dead (deauthorised or deleted) the tenant is reset ONCE and a new account is created, so a
 * deauthorised owner can reconnect (audit B1). Any other failure propagates.
 */
export async function startOnboarding(
  tenantId: string,
  origin: string,
  stripe: StripeLike = getStripe()
): Promise<string> {
  const accountId = await ensureConnectAccount(tenantId, { stripe });
  try {
    return (await createOnboardingLink(accountId, origin, stripe)).url;
  } catch (err) {
    if (!isDeadAccountError(err)) throw err;
    await resetDeadConnectAccount(tenantId, accountId);
    const fresh = await ensureConnectAccount(tenantId, { replacing: accountId, stripe });
    return (await createOnboardingLink(fresh, origin, stripe)).url;
  }
}

/**
 * Owner-specific Express dashboard link (audit B2). Express login links only work once details are
 * submitted; when Stripe refuses one the owner still needs something to do, so fall back to a fresh
 * onboarding link (which is also how remaining requirements are collected).
 */
export async function createDashboardLink(
  accountId: string,
  origin: string,
  stripe: StripeLike & { accounts: Pick<Stripe["accounts"], "createLoginLink"> } = getStripe()
): Promise<string> {
  try {
    return (await stripe.accounts.createLoginLink(accountId)).url;
  } catch (err) {
    if (isDeadAccountError(err)) throw err;
    return (await createOnboardingLink(accountId, origin, stripe)).url;
  }
}
