import { createHmac, timingSafeEqual } from "crypto";
import { schemeFor } from "@/lib/tenant-host";

// F-104: a signed, expiring "confirm this is your email" token for an application. Distinct domain string ("email-confirm") so a status-link token can never be
// replayed as a confirmation. The link is sent ONLY to the owner email on the application, so clicking it proves the applicant controls that mailbox.
export const EMAIL_CONFIRM_MAX_AGE_DAYS = 30;

function secret(): string {
  const s = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (s) return s;
  if (process.env.NODE_ENV === "production") throw new Error("AUTH_SECRET/NEXTAUTH_SECRET is not set; refusing to sign email confirmation tokens in production.");
  return "dev-only-insecure-secret";
}
const mac = (tenantId: string, email: string, iat: string) => createHmac("sha256", secret()).update(`email-confirm:${tenantId}:${email.toLowerCase()}:${iat}`).digest("hex");

export function signEmailConfirmToken(tenantId: string, email: string, now: Date = new Date()): string {
  const iat = Math.floor(now.getTime() / 1000).toString(36);
  return `${Buffer.from(tenantId).toString("base64url")}.${iat}.${mac(tenantId, email, iat)}`;
}

/** Returns the tenant id when the token is genuine for THIS email and not expired; the email is part of the MAC so changing the address invalidates old links. */
export function verifyEmailConfirmToken(token: string, email: string, now: Date = new Date()): string | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  let tenantId: string;
  try { tenantId = Buffer.from(parts[0], "base64url").toString("utf-8"); } catch { return null; }
  const iatSeconds = parseInt(parts[1], 36);
  if (!Number.isFinite(iatSeconds)) return null;
  if (!/^[0-9a-f]{64}$/.test(parts[2])) return null; // exact-length hex only (Buffer.from(hex) silently drops a trailing odd nibble)
  const a = Buffer.from(mac(tenantId, email, parts[1]), "hex");
  const b = Buffer.from(parts[2], "hex");
  if (a.length !== b.length || a.length === 0 || !timingSafeEqual(a, b)) return null;
  const age = now.getTime() - iatSeconds * 1000;
  if (age < -5 * 60_000 || age > EMAIL_CONFIRM_MAX_AGE_DAYS * 86_400_000) return null;
  return tenantId;
}

export function emailConfirmUrl(rootDomain: string, tenantId: string, email: string): string {
  return `${schemeFor(rootDomain)}://${rootDomain}/api/get-started/confirm-email?token=${signEmailConfirmToken(tenantId, email)}`;
}
