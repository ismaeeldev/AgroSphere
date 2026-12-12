import type Stripe from "stripe";
import { accountIdColumns, accountIdHash, accountIdWhere, decryptAccountId } from "@/lib/stripe/connect-account-crypto";
import { invalidatePaymentReadiness } from "@/lib/checkout/readiness";
import { prisma } from "@/lib/prisma";
import { resolveIsoCountry } from "@/lib/checkout/country";
import { getStripe } from "./client";

// Module 8.1 — Express connected-account creation + Account Link generation.

type CreateV2Account = (params: Record<string, unknown>, opts: { idempotencyKey: string; apiVersion?: string }) => Promise<{ id: string }>;
// accounts/accountLinks: v1 reads and onboarding links (they work on v2 accounts). v2.core.accounts.create: account CREATION (Stripe rejects v1 creation for new platforms).
type StripeLike = Pick<Stripe, "accounts" | "accountLinks"> & { v2?: { core: { accounts: { create: CreateV2Account } } } };

/**
 * Stripe no longer accepts v1 `accounts.create` (platform bears losses) for new Connect platforms. The same model is created through the
 * v2 Accounts API: Express dashboard, Stripe-hosted onboarding, the PLATFORM collects fees and bears losses, merchant (card payments on
 * the store's own account, needed for on_behalf_of) plus recipient (transfers) configurations. Verified live against a test platform:
 * v1 accounts.retrieve / accountLinks.create / createLoginLink all work on these accounts and report the identical `controller`.
 */
/**
 * Account CREATION is pinned to this API version. Verified live (Stripe test mode): on the app's newer default version Stripe rejects
 * "platform as losses collector" at account creation, on this version the same request succeeds. Only creation is pinned; every other
 * call (reads, links, charges) keeps the client's version, and accounts created here work with them.
 * Revisit when Stripe retires this version (symptom: creation fails with "platform as the losses collector").
 */
export const CONNECT_ACCOUNT_CREATE_API_VERSION = "2026-01-28.clover";

export function buildV2AccountParams(a: { email?: string | null; name: string; tenantId: string; country?: string; currency?: string | null }): Record<string, unknown> {
  const params: Record<string, unknown> = {
    display_name: a.name,
    dashboard: "express",
    defaults: {
      ...(a.currency ? { currency: a.currency } : {}),
      responsibilities: { fees_collector: "application", losses_collector: "application" },
    },
    configuration: {
      merchant: { capabilities: { card_payments: { requested: true } } },
      recipient: { capabilities: { stripe_balance: { stripe_transfers: { requested: true } } } },
    },
    metadata: { tenantId: a.tenantId },
  };
  if (a.email) params.contact_email = a.email;
  if (a.country) params.identity = { country: a.country.toLowerCase() };
  return params;
}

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
    ? `agrosphere-connect-account-v3-${tenantId}-after-${opts.replacing}${countrySuffix}`
    : `agrosphere-connect-account-v3-${tenantId}${countrySuffix}`;
  const country = accountCountry(tenant.country);
  const currency = /^[A-Za-z]{3}$/.test(tenant.defaultCurrency ?? "") ? tenant.defaultCurrency.toLowerCase() : null;
  const common = { email: tenant.ownerEmail, name: tenant.name, tenantId, country };
  const create: CreateV2Account = stripe.v2 ? stripe.v2.core.accounts.create.bind(stripe.v2.core.accounts) : (() => { throw new Error("Stripe client has no v2 accounts API"); });

  let account: { id: string };
  try {
    account = await create(buildV2AccountParams({ ...common, currency }), { idempotencyKey: keyBase, apiVersion: CONNECT_ACCOUNT_CREATE_API_VERSION });
  } catch (err) {
    const e = err as { type?: string; message?: string };
    if (currency && /currenc/i.test(e?.message ?? "") && /invalid|support|not/i.test(e?.message ?? "")) {
      account = await create(buildV2AccountParams({ ...common, currency: null }), { idempotencyKey: `${keyBase}-nocur`, apiVersion: CONNECT_ACCOUNT_CREATE_API_VERSION });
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
