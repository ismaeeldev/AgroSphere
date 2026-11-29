import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { withTenantContext } from "@/lib/auth-db";
import { generateHashedToken, hashToken } from "@/lib/password-reset";
import { escapeHtml, sendEmailOrThrow } from "@/lib/resend";
import { withEmailTenant } from "@/lib/demo/email-policy";
import { tenantStoreUrl } from "@/lib/tenant-host";
import { CONFIRM_TOKEN_TTL_MS, PENDING_RETENTION_DAYS, RESEND_COOLDOWN_MS, consentTextFor } from "./shared";

// SF3 newsletter service. Every DB access runs inside withTenantContext (RLS tenant_isolation). Public outcomes are generic.

function secret(): string {
  // Same secret resolution as lib/auth/session-token.ts (AUTH_SECRET, else NEXTAUTH_SECRET): the production env may only define the latter.
  const s = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (s) return s;
  if (process.env.NODE_ENV === "production") throw new Error("AUTH_SECRET / NEXTAUTH_SECRET is not set");
  return "dev-only-insecure-secret";
}

/** Salted hash of the requester IP, kept only as proof of consent (never the raw address). */
export function hashIp(ip: string): string {
  return createHash("sha256").update(`${ip}:newsletter:${secret()}`).digest("hex").slice(0, 32);
}

/** Stateless unsubscribe token: `<subscriberId>.<hmac(tenantId:subscriberId)>`; re-issuable in any later mail. */
export function signUnsubscribeToken(tenantId: string, subscriberId: string): string {
  const mac = createHmac("sha256", secret()).update(`unsub:${tenantId}:${subscriberId}`).digest("hex");
  return `${subscriberId}.${mac}`;
}

export function parseUnsubscribeToken(tenantId: string, token: string): string | null {
  const [id, mac] = token.split(".");
  if (!id || !mac || id.length > 64 || !/^[0-9a-f]{64}$/i.test(mac)) return null; // exactly 64 hex: an odd trailing nibble would otherwise be dropped by Buffer.from(hex) and still verify
  const expected = Buffer.from(createHmac("sha256", secret()).update(`unsub:${tenantId}:${id}`).digest("hex"), "hex");
  const actual = Buffer.from(mac, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected) ? id : null;
}

export function confirmUrl(subdomain: string, rawToken: string): string {
  return `${tenantStoreUrl(subdomain)}/newsletter/confirm?token=${encodeURIComponent(rawToken)}`;
}
export function unsubscribeUrl(subdomain: string, token: string): string {
  return `${tenantStoreUrl(subdomain)}/newsletter/unsubscribe?token=${encodeURIComponent(token)}`;
}

async function sendConfirmEmail(p: { tenantId: string; to: string; storeName: string; subdomain: string; rawToken: string }): Promise<void> {
  const url = confirmUrl(p.subdomain, p.rawToken);
  const store = escapeHtml(p.storeName);
  await withEmailTenant(p.tenantId, () =>
    sendEmailOrThrow({
      to: p.to,
      subject: `Confirm your subscription to ${p.storeName}`,
      html:
        `<p>Hello,</p>` +
        `<p>Please confirm that you want to receive offers and farming tips from ${store}.</p>` +
        `<p><a href="${url}">Confirm my subscription</a></p>` +
        `<p>This link works once and expires in 48 hours. If you did not ask for this, ignore this email: you will not be subscribed.</p>`,
    })
  );
}

export type SubscribeInput = { tenantId: string; subdomain: string; storeName: string; email: string; ip: string };

/**
 * Records / refreshes a pending subscription and returns the (not yet awaited) mail job: the route runs it AFTER the response so a slow
 * mail provider never makes the sign-up form hang. `send` is null when nothing is to be mailed (confirmed, cooldown). Never reveals
 * whether the address already existed.
 */
export async function prepareSubscription(input: SubscribeInput): Promise<{ send: (() => Promise<boolean>) | null }> {
  const { tenantId } = input;
  const now = new Date();
  const { rawToken, hashed } = generateHashedToken();
  const decision = await withTenantContext(tenantId, async (tx) => {
    // Retention: unconfirmed rows older than PENDING_RETENTION_DAYS are removed opportunistically.
    await tx.newsletterSubscriber.deleteMany({ where: { tenantId, status: "pending", createdAt: { lt: new Date(now.getTime() - PENDING_RETENTION_DAYS * 86400000) } } });
    const existing = await tx.newsletterSubscriber.findUnique({ where: { tenantId_email: { tenantId, email: input.email } }, select: { id: true, status: true, confirmSentAt: true } });
    if (existing?.status === "confirmed") return "skip" as const;
    if (existing?.status === "pending" && existing.confirmSentAt && now.getTime() - existing.confirmSentAt.getTime() < RESEND_COOLDOWN_MS) return "skip" as const;
    const data = {
      status: "pending" as const,
      consentText: consentTextFor(input.storeName),
      consentAt: now,
      ipHash: hashIp(input.ip),
      confirmTokenHash: hashed,
      confirmExpiresAt: new Date(now.getTime() + CONFIRM_TOKEN_TTL_MS),
      confirmSentAt: now,
      unsubscribedAt: null,
    };
    if (existing) await tx.newsletterSubscriber.update({ where: { id: existing.id }, data });
    else await tx.newsletterSubscriber.create({ data: { tenantId, email: input.email, ...data } });
    return "send" as const;
  });
  if (decision === "skip") return { send: null };
  return {
    send: async () => {
      try {
        await sendConfirmEmail({ tenantId, to: input.email, storeName: input.storeName, subdomain: input.subdomain, rawToken });
        return true;
      } catch (err) {
        console.error("[newsletter] confirmation email failed", err instanceof Error ? err.message : err);
        return false;
      }
    },
  };
}

/** Prepare + send in one awaited call (tests, scripts). */
export async function subscribeToNewsletter(input: SubscribeInput): Promise<{ mailed: boolean }> {
  const { send } = await prepareSubscription(input);
  return { mailed: send ? await send() : false };
}

export type ConfirmResult = { ok: true } | { ok: false; reason: "invalid" | "expired" };

/** Single-use: the token hash is cleared in the same conditional UPDATE that confirms the row. */
export async function confirmNewsletter(tenantId: string, rawToken: string, ctx?: { subdomain: string; storeName: string }): Promise<ConfirmResult> {
  if (typeof rawToken !== "string" || rawToken.length < 10 || rawToken.length > 200) return { ok: false, reason: "invalid" };
  const hashed = hashToken(rawToken);
  const out = await withTenantContext(tenantId, async (tx): Promise<{ result: ConfirmResult; id?: string; email?: string }> => {
    const row = await tx.newsletterSubscriber.findFirst({ where: { tenantId, confirmTokenHash: hashed }, select: { id: true, email: true, confirmExpiresAt: true } });
    if (!row) return { result: { ok: false, reason: "invalid" } };
    if (!row.confirmExpiresAt || row.confirmExpiresAt.getTime() < Date.now()) return { result: { ok: false, reason: "expired" } };
    const claimed = await tx.newsletterSubscriber.updateMany({
      where: { id: row.id, tenantId, confirmTokenHash: hashed },
      data: { status: "confirmed", confirmedAt: new Date(), confirmTokenHash: null, confirmExpiresAt: null, unsubscribedAt: null },
    });
    if (claimed.count === 0) return { result: { ok: false, reason: "invalid" } };
    return { result: { ok: true }, id: row.id, email: row.email };
  });
  if (out.result.ok && out.id && out.email && ctx) {
    // Best-effort welcome mail carrying the unsubscribe link (the stateless token can be re-issued in any later mail).
    const link = unsubscribeUrl(ctx.subdomain, signUnsubscribeToken(tenantId, out.id));
    try {
      await withEmailTenant(tenantId, () =>
        sendEmailOrThrow({
          to: out.email!,
          subject: `You are subscribed to ${ctx.storeName}`,
          html: `<p>Thank you. You will now receive offers and farming tips from ${escapeHtml(ctx.storeName)}.</p><p>Changed your mind? <a href="${link}">Unsubscribe</a> at any time.</p>`,
        })
      );
    } catch (err) {
      console.error("[newsletter] welcome email failed", err instanceof Error ? err.message : err);
    }
  }
  return out.result;
}

/** Idempotent: an already-unsubscribed address also reports success. */
export async function unsubscribeNewsletter(tenantId: string, token: string): Promise<{ ok: boolean }> {
  const id = parseUnsubscribeToken(tenantId, token);
  if (!id) return { ok: false };
  const found = await withTenantContext(tenantId, async (tx) => {
    const r = await tx.newsletterSubscriber.updateMany({
      where: { id, tenantId, status: { not: "unsubscribed" } },
      data: { status: "unsubscribed", unsubscribedAt: new Date(), confirmTokenHash: null, confirmExpiresAt: null },
    });
    if (r.count > 0) return true;
    return (await tx.newsletterSubscriber.count({ where: { id, tenantId } })) > 0;
  });
  return { ok: found };
}
