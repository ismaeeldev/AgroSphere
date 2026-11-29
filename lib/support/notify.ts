import { platformInbox } from "@/lib/notifications/platform-inbox";
import { safeSlice } from "@/lib/safe-slice";
import { escapeHtml, sendEmailOrThrow } from "@/lib/resend";
import { singleLine } from "./shared";

// Module 13.4 - ticket emails. One per event, HTML escaped, subject single-lined, no PII beyond what the recipient already owns.
export type MailFn = (p: { to: string; subject: string; html: string }) => Promise<unknown>;
export const PLATFORM_INBOX = () => platformInbox() ?? "";

const wrap = (h: string, body: string) => `<div style="font-family:Arial,sans-serif;max-width:560px"><h2>${h}</h2>${body}</div>`;
const quote = (t: string) => `<blockquote style="border-left:3px solid #ccc;margin:8px 0;padding-left:12px;white-space:pre-wrap">${escapeHtml(safeSlice(t, 1500))}</blockquote>`;

export function ticketCreatedEmail(t: { id: string; subject: string; type: string; priority: string; tenantName: string; body: string }) {
  return {
    subject: singleLine(`New ${t.priority === "priority" ? "PRIORITY " : ""}support ticket: ${t.subject}`),
    html: wrap("New support ticket", `<p>Tenant: ${escapeHtml(t.tenantName)} | Type: ${escapeHtml(t.type)} | Priority: ${escapeHtml(t.priority)}</p><p><strong>${escapeHtml(t.subject)}</strong></p>${quote(t.body)}`),
  };
}
export function staffReplyEmail(t: { subject: string; body: string }) {
  return { subject: singleLine(`Re: ${t.subject}`), html: wrap("AgroSphere Support replied to your ticket", `<p><strong>${escapeHtml(t.subject)}</strong></p>${quote(t.body)}<p>Sign in to your dashboard (Support) to reply.</p>`) };
}
export function ticketResolvedEmail(t: { subject: string }) {
  return { subject: singleLine(`Resolved: ${t.subject}`), html: wrap("Your ticket was resolved", `<p><strong>${escapeHtml(t.subject)}</strong> has been marked resolved. Reply on the ticket if you still need help.</p>`) };
}
export function tenantReplyEmail(t: { subject: string; tenantName: string; body: string }) {
  return { subject: singleLine(`Tenant reply: ${t.subject}`), html: wrap("A tenant replied", `<p>${escapeHtml(t.tenantName)} on <strong>${escapeHtml(t.subject)}</strong></p>${quote(t.body)}`) };
}

/** Best effort: the mutation is already committed, so a send failure is logged (no body/PII) and reported, never thrown. */
export async function sendBestEffort(mail: MailFn | undefined, to: string | null | undefined, msg: { subject: string; html: string }): Promise<boolean> {
  if (!to) return false;
  try { await (mail ?? sendEmailOrThrow)({ to, ...msg }); return true; }
  catch { console.error("[support] notification email failed"); return false; }
}
