import { createHmac, timingSafeEqual } from "node:crypto";
import { withTenantContext } from "@/lib/auth-db";

// DEC-4: one-click marketing unsubscribe (no login). Token = `<tenantId>.<userId>.<hmac>`; honoured immediately.
function secret(): string {
  const s = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (s) return s;
  if (process.env.NODE_ENV === "production") throw new Error("AUTH_SECRET / NEXTAUTH_SECRET is not set");
  return "dev-only-insecure-secret";
}
const mac = (tenantId: string, userId: string) => createHmac("sha256", secret()).update(`mktunsub:${tenantId}:${userId}`).digest("hex");

export function signMarketingUnsubToken(tenantId: string, userId: string): string {
  return `${tenantId}.${userId}.${mac(tenantId, userId)}`;
}
export function parseMarketingUnsubToken(token: string): { tenantId: string; userId: string } | null {
  const [tenantId, userId, m] = token.split(".");
  if (!tenantId || !userId || !m || tenantId.length > 64 || userId.length > 64 || !/^[0-9a-f]{64}$/i.test(m)) return null;
  const a = Buffer.from(m, "hex");
  const b = Buffer.from(mac(tenantId, userId), "hex");
  return a.length === b.length && timingSafeEqual(a, b) ? { tenantId, userId } : null;
}

export function marketingUnsubUrl(origin: string, token: string): string {
  return `${origin}/api/storefront/marketing/unsubscribe?token=${encodeURIComponent(token)}`;
}
/** RFC 8058 headers: a one-click POST URL plus the List-Unsubscribe-Post marker. */
export function listUnsubscribeHeaders(url: string): Record<string, string> {
  return { "List-Unsubscribe": `<${url}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" };
}

/** Idempotent: clears the flag and any newsletter subscription for the same email. */
export async function unsubscribeMarketing(token: string): Promise<{ ok: boolean }> {
  const p = parseMarketingUnsubToken(token);
  if (!p) return { ok: false };
  return withTenantContext(p.tenantId, async (tx) => {
    const u = await tx.user.findFirst({ where: { id: p.userId, tenantId: p.tenantId }, select: { email: true } });
    if (!u) return { ok: false };
    await tx.user.updateMany({ where: { id: p.userId, tenantId: p.tenantId }, data: { marketingOptIn: false } });
    await tx.newsletterSubscriber.updateMany({
      where: { tenantId: p.tenantId, email: { equals: u.email, mode: "insensitive" }, status: { not: "unsubscribed" } },
      data: { status: "unsubscribed", unsubscribedAt: new Date(), confirmTokenHash: null, confirmExpiresAt: null },
    });
    return { ok: true };
  });
}
