import { withPlatformContext } from "@/lib/auth-db";

// Super Admin audit C - delivery log. Called from the single patched resend.emails.send in lib/resend.ts. Never throws, never logs bodies.
export function maskEmail(to: unknown): string {
  const one = Array.isArray(to) ? to[0] : to;
  if (typeof one !== "string") return "unknown";
  const m = /^(?:.*<)?([^<>@\s]+)@([^<>@\s]+)>?$/.exec(one.trim());
  if (!m) return "unknown";
  return `${m[1].slice(0, 1)}***@${m[2].toLowerCase()}${Array.isArray(to) && to.length > 1 ? ` +${to.length - 1}` : ""}`;
}
export const cleanSubject = (s: unknown): string => (typeof s === "string" ? s.replace(/[\r\n\u2028\u2029]+/g, " ").slice(0, 150) : "");

export async function logEmailSend(payload: { to?: unknown; subject?: unknown }, result: { data?: { id?: string } | null; error?: { name?: string } | null } | null, thrown?: unknown): Promise<void> {
  try {
    const ok = !thrown && !!result && !result.error;
    const data = { toMasked: maskEmail(payload.to), subject: cleanSubject(payload.subject), status: ok ? "sent" : "failed", errorName: ok ? null : String((result?.error?.name ?? (thrown as Error | undefined)?.name ?? "error")).slice(0, 80), providerId: result?.data?.id ?? null };
    await withPlatformContext(async (tx) => {
      await tx.platformEmailLog.create({ data });
      if (Math.random() < 0.01) await tx.platformEmailLog.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 90 * 86_400_000) } } });
    });
  } catch {
    /* logging must never break a send */
  }
}
