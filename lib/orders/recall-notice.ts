import { escapeHtml, sendEmailOrThrow } from "@/lib/resend";
import { readRecall, type RecallRow } from "./recall-report";

// F-1114: a safety / recall notice to every buyer of a lot. One email per distinct buyer (not per order line), listing only THEIR products of that lot.
// The owner types the message; the system adds the lot, the products and a plain footer. Erased accounts (no real email) are skipped.
export { RECALL_MESSAGE_MIN, RECALL_MESSAGE_MAX } from "./recall-notice-limits";
export const RECALL_MAX_RECIPIENTS = 500;

export interface RecallRecipient { email: string; name: string; products: string[]; customerId?: string }

/** Pure: group recall rows by buyer email (case-insensitive), skipping blanks and erased addresses. */
export function recipientsFrom(rows: RecallRow[]): RecallRecipient[] {
  const by = new Map<string, RecallRecipient>();
  for (const r of rows) {
    const email = r.buyerEmail.trim().toLowerCase();
    if (!email.includes("@") || email.endsWith(".invalid") || email.startsWith("deleted-")) continue;
    const cur = by.get(email) ?? { email, name: r.buyerName, products: [], customerId: r.buyerId };
    if (!cur.products.includes(r.product)) cur.products.push(r.product);
    by.set(email, cur);
  }
  return [...by.values()];
}

export function buildRecallEmail(p: { storeName: string; lot: string; message: string; recipient: RecallRecipient; supportEmail: string | null }): { subject: string; html: string } {
  const paras = p.message.split(/\n{2,}/).map((x) => `<p>${escapeHtml(x.trim()).replace(/\n/g, "<br>")}</p>`).join("");
  return {
    subject: `Important safety notice from ${p.storeName}`,
    html:
      `<p>Hello ${escapeHtml(p.recipient.name || "")},</p>` +
      `<p><strong>This notice concerns lot ${escapeHtml(p.lot)}</strong> of: ${p.recipient.products.map(escapeHtml).join(", ")}, which you bought from ${escapeHtml(p.storeName)}.</p>` +
      paras +
      (p.supportEmail ? `<p>Questions? Reply to ${escapeHtml(p.supportEmail)}.</p>` : "") +
      `<p style="color:#666;font-size:12px">You received this because you bought the product named above. It is a safety notice, not marketing.</p>`,
  };
}

export type RecallNoticeResult = { ok: true; recipients: number; sent: number; failed: number; outcomes?: { customerId: string | null; ok: boolean }[] } | { ok: false; code: "no_buyers" | "too_many"; message: string };

export async function sendRecallNotices(
  tenantId: string,
  p: { lot: string; message: string; storeName: string; supportEmail: string | null },
  deps: { send?: (m: { to: string; subject: string; html: string }) => Promise<unknown>; read?: typeof readRecall } = {},
): Promise<RecallNoticeResult> {
  const send = deps.send ?? ((m) => sendEmailOrThrow(m));
  const { rows } = await (deps.read ?? readRecall)(tenantId, p.lot);
  const recipients = recipientsFrom(rows);
  if (recipients.length === 0) return { ok: false, code: "no_buyers", message: "No buyer with an email address received this lot." };
  if (recipients.length > RECALL_MAX_RECIPIENTS) return { ok: false, code: "too_many", message: `More than ${RECALL_MAX_RECIPIENTS} buyers received this lot. Contact support to send it.` };
  let sent = 0;
  let failed = 0;
  const outcomes: { customerId: string | null; ok: boolean }[] = [];
  for (let i = 0; i < recipients.length; i += 10) {
    const batch = recipients.slice(i, i + 10);
    const results = await Promise.allSettled(batch.map((r) => send({ to: r.email, ...buildRecallEmail({ storeName: p.storeName, lot: p.lot, message: p.message, recipient: r, supportEmail: p.supportEmail }) })));
    results.forEach((r, k) => { const ok = r.status === "fulfilled"; ok ? sent++ : failed++; outcomes.push({ customerId: batch[k].customerId ?? null, ok }); });
  }
  return { ok: true, recipients: recipients.length, sent, failed, outcomes };
}
