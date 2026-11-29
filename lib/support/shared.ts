import { safeSlice } from "@/lib/safe-slice";
/** Header-safe single line. */
export const singleLine = (v: string): string => safeSlice(v.replace(/[\r\n\u2028\u2029]+/g, " "), 150);
export const SUBJECT_MAX = 150;
export const BODY_MAX = 5000;
export const REPLY_MAX = 5000;
export const TENANT_TICKETS_PER_HOUR = 10;
export const TENANT_TYPES = ["platform_issue", "billing", "tenant_support"] as const;
export type TenantTicketType = (typeof TENANT_TYPES)[number];
export const TENANT_TICKET_ROLES = ["tenant_owner", "tenant_admin"] as const;
/** SRS 3.15 `/dashboard/support`: every staff role may SUBMIT a ticket; only owner/admin see the threads. */
export const TENANT_TICKET_SUBMIT_ROLES = ["tenant_owner", "tenant_admin", "order_manager", "finance_manager", "product_manager", "content_manager"] as const;
/** Priority is derived from the tenant's CURRENT plan at creation only; a client `priority` field is never read. */
export const priorityForPlan = (plan: string): "normal" | "priority" => (plan === "business" ? "priority" : "normal");

export function parseTicketInput(raw: unknown): { ok: true; type: TenantTicketType; subject: string; body: string } | { ok: false; message: string } {
  const r = (raw ?? {}) as Record<string, unknown>;
  const type = (TENANT_TYPES as readonly string[]).includes(r.type as string) ? (r.type as TenantTicketType) : null;
  const subject = typeof r.subject === "string" ? r.subject.replace(/[\r\n\u2028\u2029]+/g, " ").trim() : "";
  const body = typeof r.body === "string" ? r.body.trim() : "";
  if (!type) return { ok: false, message: "Choose a valid ticket type." };
  if (subject.length < 3 || subject.length > SUBJECT_MAX) return { ok: false, message: `Subject must be 3-${SUBJECT_MAX} characters.` };
  if (body.length < 10 || body.length > BODY_MAX) return { ok: false, message: `Message must be 10-${BODY_MAX} characters.` };
  return { ok: true, type, subject, body };
}
export function parseReply(raw: unknown): { ok: true; body: string } | { ok: false; message: string } {
  const b = typeof (raw as { body?: unknown })?.body === "string" ? (raw as { body: string }).body.trim() : "";
  if (b.length < 1 || b.length > REPLY_MAX) return { ok: false, message: `Reply must be 1-${REPLY_MAX} characters.` };
  return { ok: true, body: b };
}
