// Warnings (R-28): one notification + one email per threshold per period, deduped by a UNIQUE row in AiWarningState so concurrent
// requests cannot double-send (the insert that wins sends; every other attempt sees the unique violation). Copy contains only the
// provider name, the status and the limit reached: never key material.
export type WarningKind = "limit_80" | "limit_100" | "key_invalid" | "out_of_credit" | "fallback_on" | "unmeasured_spike";

export interface WarningStore {
  /** true when THIS call created the row (and so may send it). */
  claim(tenantId: string, kind: WarningKind, period: string): Promise<boolean>;
  /** F-3007: true when THIS call may send (the row has not been notified yet). Absent = the created flag from claim decides. */
  claimNotify?(tenantId: string, kind: WarningKind, period: string): Promise<boolean>;
  /** F-3007: gives the send slot back when the e-mail failed, so the next attempt for this period can send it. */
  releaseNotify?(tenantId: string, kind: WarningKind, period: string): Promise<void>;
}
export interface WarningNotifier {
  send(tenantId: string, kind: WarningKind, detail: WarningDetail): Promise<void>;
}
export interface WarningDetail {
  provider?: string;
  limit?: string;
}

export function warningCopy(kind: WarningKind, d: WarningDetail): { subject: string; body: string } {
  const p = d.provider ? ({ openai: "OpenAI", anthropic: "Anthropic", kindwise: "Kindwise" } as Record<string, string>)[d.provider] ?? d.provider : "your AI provider";
  switch (kind) {
    case "limit_80":
      return { subject: "Your AI usage is at 80% of your limit", body: `Your assistant has used 80% of your ${d.limit ?? "AI"} limit. Next step: raise the limit in AI settings if you want it to keep answering.` };
    case "limit_100":
      return { subject: "Your AI limit was reached", body: `Your ${d.limit ?? "AI"} limit was reached, so the assistant is paused for your customers. Next step: raise the limit in AI settings, or wait for it to reset.` };
    case "key_invalid":
      return { subject: `${p} rejected your key`, body: `${p} says the saved key is not valid, so the assistant is paused for your customers. Next step: add a new ${p} key in AI settings.` };
    case "out_of_credit":
      return { subject: `${p} reports no credit`, body: `${p} reports that your account has no credit left, so the assistant is paused for your customers. Next step: add credit with ${p}.` };
    case "fallback_on":
      return { subject: "Your backup AI provider is answering", body: "OpenAI was unavailable, so a backup provider answered some questions. Next step: check your OpenAI key and credit in AI settings." };
    case "unmeasured_spike":
      return { subject: "Some AI calls could not be measured", body: "Several AI calls did not report their usage, so they are shown separately and not priced. Next step: open the usage section in AI settings." };
  }
}

let notifierOverride: WarningNotifier | null = null;
/** Test seam only: replaces the email notifier so tests never send mail. */
export function __setWarningNotifier(n: WarningNotifier | null): void {
  notifierOverride = n;
}

/** Claims the (tenant, kind, period) slot and notifies at most once. Returns whether it notified. Never throws. */
export async function warnOnce(tenantId: string, kind: WarningKind, period: string, detail: WarningDetail = {}, store: WarningStore = dbStore, notifier: WarningNotifier = notifierOverride ?? emailNotifier): Promise<boolean> {
  let mayNotify: boolean;
  try {
    // A new slot is claimed for sending by the insert itself; an existing slot is claimed only if its e-mail never went out (F-3007).
    mayNotify = await store.claim(tenantId, kind, period);
    if (!mayNotify && store.claimNotify) mayNotify = await store.claimNotify(tenantId, kind, period);
  } catch (e) {
    console.error("[ai-warn] could not claim a warning slot", (e as Error).name);
    return false;
  }
  if (!mayNotify) return false;
  try {
    await notifier.send(tenantId, kind, detail);
    return true;
  } catch (e) {
    // F-3007: the e-mail did not go out, so the slot is released for the next attempt (the dashboard notice is the row itself and stays until then).
    console.error("[ai-warn] notification failed", (e as Error).name);
    await store.releaseNotify?.(tenantId, kind, period).catch(() => undefined);
    return false;
  }
}

const dbStore: WarningStore = {
  async claim(tenantId, kind, period) {
    const { withTenantContext } = await import("@/lib/auth-db");
    // F-3007: a new row is already marked as claimed (notifiedAt), so exactly one caller sends it.
    const rows = await withTenantContext(tenantId, (tx) => tx.$executeRaw`INSERT INTO "AiWarningState" ("id","tenantId","kind","period","notifiedAt") VALUES (gen_random_uuid()::text, ${tenantId}, ${kind}, ${period}, now()) ON CONFLICT ("tenantId","kind","period") DO NOTHING`);
    return rows === 1;
  },
  // F-3007: a slot whose e-mail failed (notifiedAt cleared) is claimed again; a sent one is not.
  async claimNotify(tenantId, kind, period) {
    const { withTenantContext } = await import("@/lib/auth-db");
    const rows = await withTenantContext(tenantId, (tx) => tx.$executeRaw`UPDATE "AiWarningState" SET "notifiedAt" = now() WHERE "tenantId" = ${tenantId} AND kind = ${kind} AND period = ${period} AND "notifiedAt" IS NULL`);
    return rows === 1;
  },
  async releaseNotify(tenantId, kind, period) {
    const { withTenantContext } = await import("@/lib/auth-db");
    await withTenantContext(tenantId, (tx) => tx.$executeRaw`UPDATE "AiWarningState" SET "notifiedAt" = NULL WHERE "tenantId" = ${tenantId} AND kind = ${kind} AND period = ${period}`);
  },
};

const emailNotifier: WarningNotifier = {
  async send(tenantId, kind, detail) {
    const { prisma } = await import("@/lib/prisma");
    const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { ownerEmail: true, isDemo: true } });
    if (!t?.ownerEmail || t.isDemo) return; // the demo tenant never emails
    const { sendEmailOrThrow, escapeHtml } = await import("@/lib/resend");
    const c = warningCopy(kind, detail);
    await sendEmailOrThrow({ to: t.ownerEmail, subject: c.subject, html: `<p>${escapeHtml(c.body)}</p>` });
  },
};
