import { createHash } from "node:crypto";
import { sendEmailOrThrow } from "@/lib/resend";

/** PAY-13: OPT-IN (retry-driven senders only; a default key would swallow a legitimately repeated identical alert for 24h). Deterministic Resend idempotency key (24h dedupe): same content + same recipient => same key, so a retried job never re-mails a recipient who already got it. */
export function emailIdempotencyKey(to: string, subject: string, html: string): string {
  return `m:${createHash("sha256").update(`${subject}
${html}`).digest("hex").slice(0, 40)}:${to.toLowerCase()}`.slice(0, 256);
}

/**
 * Module 8 audit (L5): staff alerts go out as one email PER recipient, so no staff address is
 * exposed to the others (a single `to` array shows every recipient to all of them). Every send is
 * attempted; the first failure (if any) is thrown after all have been tried.
 */
export async function sendIndividually(recipients: string[], subject: string, html: string, opts: { idempotent?: boolean } = {}): Promise<void> {
  const unique = [...new Set(recipients.map((r) => r.trim()).filter(Boolean))];
  const results = await Promise.allSettled(unique.map((to) => sendEmailOrThrow({ to, subject, html, ...(opts.idempotent ? { idempotencyKey: emailIdempotencyKey(to, subject, html) } : {}) })));
  const failed = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
  if (failed) throw failed.reason;
}
