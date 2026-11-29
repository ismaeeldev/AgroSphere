// Module 13.4 - ticket lifecycle gate. Staff table: open->in_progress->resolved->closed, reopened only from resolved/closed.
export type TicketStatus = "open" | "in_progress" | "resolved" | "closed" | "reopened";
export type Actor = "staff" | "tenant";

export const STAFF_TRANSITIONS: Record<TicketStatus, TicketStatus[]> = {
  open: ["in_progress"],
  reopened: ["in_progress"],
  in_progress: ["resolved"],
  resolved: ["closed", "reopened"],
  closed: ["reopened"],
};
// Spec 13.4: tenant-facing visibility is one-directional (submit + read replies); tenants have NO status-editing. A tenant
// reply on a resolved ticket reopens it as a side effect of replying (addTenantReply), never via a status change request.
export const TENANT_TRANSITIONS: Record<TicketStatus, TicketStatus[]> = {
  open: [], reopened: [], in_progress: [], resolved: [], closed: [],
};
export function canTransition(actor: Actor, from: TicketStatus, to: TicketStatus): boolean {
  return (actor === "staff" ? STAFF_TRANSITIONS : TENANT_TRANSITIONS)[from]?.includes(to) ?? false;
}
export const ALL_STATUSES: TicketStatus[] = ["open", "in_progress", "resolved", "closed", "reopened"];
export const isStatus = (v: unknown): v is TicketStatus => typeof v === "string" && (ALL_STATUSES as string[]).includes(v);
