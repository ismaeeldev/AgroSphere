import { withPlatformContext } from "@/lib/auth-db";

// F-1696: delivery events from the email provider feed a suppression list so dead or complaining addresses are not mailed again (reputation is shared by every
// tenant on the sending domain). Only HARD failures suppress: a permanent bounce or a spam complaint. Transient bounces and delays never do.
export type SuppressionReason = "bounced" | "complained";
export interface ProviderEvent { type: string; data?: { to?: unknown; bounce?: { type?: unknown } } }

/** Pure: which addresses an event suppresses, and why (empty when the event is not a hard failure). */
export function suppressionFromEvent(ev: ProviderEvent): { emails: string[]; reason: SuppressionReason } | null {
  const to = Array.isArray(ev.data?.to) ? (ev.data!.to as unknown[]).filter((x): x is string => typeof x === "string") : [];
  const emails = [...new Set(to.map((e) => e.trim().toLowerCase()).filter((e) => e.length > 3 && e.length <= 254 && e.includes("@")))];
  if (emails.length === 0) return null;
  if (ev.type === "email.complained") return { emails, reason: "complained" };
  if (ev.type === "email.bounced" && String(ev.data?.bounce?.type ?? "").toLowerCase() === "permanent") return { emails, reason: "bounced" };
  return null;
}

export async function recordSuppressions(emails: string[], reason: SuppressionReason, detail: string | null): Promise<number> {
  let n = 0;
  await withPlatformContext(async (tx) => {
    for (const email of emails) {
      await tx.emailSuppression.upsert({ where: { email }, create: { email, reason, detail: detail?.slice(0, 300) ?? null }, update: { hits: { increment: 1 }, reason, detail: detail?.slice(0, 300) ?? null } });
      n++;
    }
  });
  suppressedCache.clear();
  return n;
}

const TTL_MS = 60_000;
const suppressedCache = new Map<string, { at: number; hit: boolean }>();
export function clearSuppressionCacheForTests(): void { suppressedCache.clear(); }

/** True when this address must not be mailed. Cached per process for 60 s; any database error fails OPEN (mail still goes out). */
export async function isSuppressed(email: string, now = Date.now()): Promise<boolean> {
  const key = email.trim().toLowerCase();
  const c = suppressedCache.get(key);
  if (c && now - c.at < TTL_MS) return c.hit;
  try {
    const row = await withPlatformContext((tx) => tx.emailSuppression.findUnique({ where: { email: key }, select: { email: true } }));
    const hit = row !== null;
    if (suppressedCache.size > 5000) suppressedCache.clear();
    suppressedCache.set(key, { at: now, hit });
    return hit;
  } catch {
    return false;
  }
}

/** Splits recipients into those to mail and those suppressed. */
export async function filterSuppressed(to: string | string[]): Promise<{ send: string[]; skipped: string[] }> {
  const list = Array.isArray(to) ? to : [to];
  const send: string[] = []; const skipped: string[] = [];
  for (const addr of list) {
    const bare = /<([^>]+)>/.exec(addr)?.[1] ?? addr; // "Name <a@b.c>" form
    if (await isSuppressed(bare)) skipped.push(addr); else send.push(addr);
  }
  return { send, skipped };
}
