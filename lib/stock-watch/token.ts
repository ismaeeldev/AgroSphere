import { createHmac, timingSafeEqual } from "node:crypto";

// Module 12.5 - signed, login-free cancel token for the back-in-stock email:
//   tenantId.watchId.expiresAtEpochSeconds.sig
// sig = HMAC-SHA256(secret, "stock-watch-cancel:<tenantId>:<watchId>:<exp>") base64url. Purpose-prefixed so it can
// never be replayed for another purpose; the expiry is inside the MAC so it cannot be extended; compare is
// constant-time (timingSafeEqual on equal-length buffers). The token authorises ONLY deleting that one watch row.
export const STOCK_WATCH_TOKEN_TTL_SECONDS = 90 * 24 * 3600;

function secret(): string {
  const s = process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET;
  if (!s) throw new Error("NEXTAUTH_SECRET is not set");
  return s;
}
function sign(tenantId: string, watchId: string, exp: number): string {
  return createHmac("sha256", secret()).update(`stock-watch-cancel:${tenantId}:${watchId}:${exp}`).digest("base64url");
}
export function signStockWatchToken(tenantId: string, watchId: string, nowMs: number = Date.now()): string {
  const exp = Math.floor(nowMs / 1000) + STOCK_WATCH_TOKEN_TTL_SECONDS;
  return `${tenantId}.${watchId}.${exp}.${sign(tenantId, watchId, exp)}`;
}
export function verifyStockWatchToken(token: unknown, nowMs: number = Date.now()): { tenantId: string; watchId: string } | null {
  if (typeof token !== "string" || token.length > 400) return null;
  const parts = token.split(".");
  if (parts.length !== 4 || !parts[0] || !parts[1] || !/^\d{1,12}$/.test(parts[2])) return null;
  const [tenantId, watchId, expStr, sig] = parts;
  const exp = Number(expStr);
  const expected = Buffer.from(sign(tenantId, watchId, exp));
  const got = Buffer.from(sig);
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) return null;
  if (Math.floor(nowMs / 1000) > exp) return null;
  return { tenantId, watchId };
}
