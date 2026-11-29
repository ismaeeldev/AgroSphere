import { NextRequest, NextResponse } from "next/server";
import { hashPassword } from "@/lib/auth/password-hash";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withTenantContext } from "@/lib/auth-db";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { createTenantSession, isCustomerOnlyRoles } from "@/lib/auth/tenant-credentials";
import {
  createSignupVerificationTokenTx,
  rotateSignupVerificationToken,
  sendVerificationEmail,
  sendAccountExistsNotice,
} from "@/lib/email-verification";
import { checkNewPasswordPolicy } from "@/lib/password-policy";
import { limit } from "@/lib/rate-limit/limit";
import { checkVerificationEmailRateLimit } from "@/lib/email-verification-rate-limit";
import { mergeCartOnLogin } from "@/lib/cart/cart";
import { ANONYMOUS_ID_COOKIE_NAME, verifyAnonymousIdCookie } from "@/lib/guest-identity";
import {
  apiError,
  clientIp,
  normalizeEmail,
  resolveCustomerApiTenant,
  setTenantSessionCookie,
} from "@/lib/storefront/customer-api";
import { withErrorHandling } from "@/lib/with-error-handling";
import { isDemoTenantSubdomain } from "@/lib/diagnosis/demo-limit";

// Module 7.5 (SRS 4.1) — Storefront customer signup. tenantId comes ONLY from the subdomain
// (resolveCustomerApiTenant), never the body; the (email, tenantId) composite unique is the scope,
// so the same email can hold independent accounts on different tenants.
//
// Three cases for an existing (email, tenantId) row:
//  - none                         -> create User (roles [customer], emailVerified null) + token in ONE
//                                    tx, sign in (real database Session), AWAIT the cart merge, send
//                                    the verification email, THEN respond.
//  - customer, NOT yet verified   -> an abandoned/retried signup: NO second User row, no error —
//                                    re-send the verification email (rate-limited) and return the
//                                    byte-identical confirmation body. Not signed in (the stored
//                                    password is never overwritten, and this path is no password oracle).
//  - verified, or a staff account -> the SAME 200 confirmation body (no account enumeration, SECURITY-REVIEW L-6); the holder gets a
//                                    "you already have an account" email instead. Only THIS tenant's pool is ever queried.
//
// Cart merge: this is a plain route handler, so `await mergeCartOnLogin(...)` runs right here,
// BEFORE the response — lib/cart/cart.ts's MUST-AWAIT caller contract.

const MIN_PASSWORD = 8;
const MAX_PASSWORD = 128;
const MAX_NAME = 100;

function confirmationBody(email: string, cartMerged: boolean) {
  return { ok: true, status: "verification_sent", email, cartMerged };
}

async function handler(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const email = normalizeEmail(body?.email);
  const password = typeof body?.password === "string" ? body.password : "";

  if (!name || name.length > MAX_NAME || /[\u0000-\u001f\u007f-\u009f]/.test(name)) return apiError(400, "validation_error", "Please enter your full name.");
  if (!email) return apiError(400, "validation_error", "Please enter a valid email address.");
  if (password.length < MIN_PASSWORD || password.length > MAX_PASSWORD) {
    return apiError(400, "validation_error", `Password must be at least ${MIN_PASSWORD} characters long.`);
  }

  // F-2422: the same password policy as change and reset (common passwords, own email, one repeated character).
  const policy = checkNewPasswordPolicy(password, email);
  if (!policy.ok) return apiError(400, "validation_error", policy.message);

  const tenant = await resolveCustomerApiTenant(req);
  if (!tenant) return apiError(400, "store_unavailable", "This store isn't accepting new accounts right now.");
  const { tenantId, subdomain } = tenant;
  const ip = clientIp(req);
  // F-2423: per-IP budget BEFORE any hashing or database write (10 signups an hour per store and IP).
  const budget = await limit({ prefix: "ratelimit:customer-signup-ip", key: `${tenantId}:${ip}`, limit: 10, windowSec: 3600, onError: "memory", logTag: "customer-signup-ip" });
  if (!budget.success) return apiError(429, "rate_limited", "Too many sign-up attempts. Please try again later.");
  const storeName =
    (await prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }))?.name || "our store";

  const existing = await withTenantContext(tenantId, (tx) =>
    tx.user.findFirst({ where: { email, tenantId }, select: { id: true, name: true, roles: true, emailVerified: true } })
  );

  if (existing) {
    await hashPassword(password); // equalise the dominant cost of a fresh signup so response time does not reveal the account
    if (existing.emailVerified || !isCustomerOnlyRoles(existing.roles)) {
      // SECURITY-REVIEW L-6: the JSON body and status are identical to a fresh signup. KNOWN RESIDUAL: a fresh signup also sets the
      // session cookie and this path does not, so a caller reading Set-Cookie can still tell the two apart. The real account holder is told by email instead (rate-limited, errors swallowed).
      if (await checkVerificationEmailRateLimit(tenantId, email, ip)) {
        try {
          await sendAccountExistsNotice({ to: email, name: existing.name, storeName, subdomain });
        } catch (err) {
          console.error("[signup] account-exists notice failed", err);
        }
      }
      return NextResponse.json(confirmationBody(email, false));
    }
    await resendForPendingAccount({ tenantId, subdomain, storeName, ip, userId: existing.id, name: existing.name, email });
    return NextResponse.json(confirmationBody(email, false));
  }

  // Fresh signup.
  const passwordHash = await hashPassword(password);
  let created: { userId: string; sessionVersion: number; rawToken: string };
  try {
    created = await withTenantContext(tenantId, async (tx) => {
      const user = await tx.user.create({
        data: { tenantId, email, name, passwordHash, roles: ["customer"], emailVerified: null, marketingOptIn: body?.marketingOptIn === true }, // DEC-4: explicit unchecked-by-default opt-in
        select: { id: true, sessionVersion: true },
      });
      const rawToken = await createSignupVerificationTokenTx(tx, tenantId, user.id);
      return { userId: user.id, sessionVersion: user.sessionVersion, rawToken };
    });
  } catch (err) {
    // Lost a race against a concurrent signup for the same (email, tenantId): the composite unique
    // index rejected the second insert. Treat exactly like the pending-account case.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return NextResponse.json(confirmationBody(email, false));
    }
    throw err;
  }

  const session = await createTenantSession(created.userId, created.sessionVersion);

  // SRS 4.1 cart merge — AWAITED before responding (never fire-and-forget).
  let cartMerged = false;
  const anonymousId = verifyAnonymousIdCookie(req.cookies.get(ANONYMOUS_ID_COOKIE_NAME)?.value);
  if (anonymousId) {
    try {
      cartMerged = (await mergeCartOnLogin(tenantId, anonymousId, created.userId)).merged;
    } catch (err) {
      // The merge is one transaction: on failure the guest cart is untouched (nothing is lost), the
      // account still exists — so don't fail the signup over it.
      console.error("[signup] cart merge failed", err);
    }
  }

  // Counts toward the per-account send budget so signup + resends share one limit.
  // A throttled IP still gets the account (and the banner's resend), but no outbound mail: otherwise signup is an
  // unbounded email-bombing relay to addresses the requester does not own.
  // Demo store mail is never delivered to a visitor-typed address (lib/demo/email-policy.ts), so none is attempted: the banner offers the demo-only bypass instead.
  const mayEmail = !isDemoTenantSubdomain(subdomain) && (await checkVerificationEmailRateLimit(tenantId, email, ip));
  if (mayEmail) {
    try {
      await sendVerificationEmail({ to: email, name, storeName, subdomain, rawToken: created.rawToken });
    } catch (err) {
      // The account exists; the banner's "Resend verification email" recovers from this.
      console.error("[signup] verification email failed to send", err);
    }
  }

  const res = NextResponse.json(confirmationBody(email, cartMerged));
  setTenantSessionCookie(res, session);
  return res;
}

async function resendForPendingAccount(p: {
  tenantId: string;
  subdomain: string;
  storeName: string;
  ip: string;
  userId: string;
  name: string;
  email: string;
}) {
  // Rate-limited silently: the response must be identical whether or not an email went out.
  if (!(await checkVerificationEmailRateLimit(p.tenantId, p.email, p.ip))) return;
  try {
    const rawToken = await rotateSignupVerificationToken(p.tenantId, p.userId);
    await sendVerificationEmail({ to: p.email, name: p.name, storeName: p.storeName, subdomain: p.subdomain, rawToken });
  } catch (err) {
    console.error("[signup] pending-account verification resend failed", err);
  }
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
