import type { Role } from "@prisma/client";
import { z } from "zod";

// Module 6.5 (SRS 3.5.2) — internal order notes. Pure helpers shared by the API routes (server
// enforcement, the real gate) and the detail page UI (which only hides controls the server
// would reject anyway).

export const ORDER_NOTE_MAX_LENGTH = 2000;
/** Character counter appears once the body is within this many characters of the limit. */
export const ORDER_NOTE_COUNTER_THRESHOLD = 200;

// Plain text only — no Markdown/HTML rendering anywhere (the UI renders it as a text node with
// whitespace-pre-wrap), so no sanitising beyond trimming is needed.
export const orderNoteBodySchema = z
  .string()
  .trim()
  .min(1, "A note can't be empty.")
  .max(ORDER_NOTE_MAX_LENGTH, `Notes are limited to ${ORDER_NOTE_MAX_LENGTH} characters.`);

const NOTE_ADMIN_ROLES: Role[] = ["tenant_owner", "tenant_admin"];

/** Edit/delete: only the original author, or tenant_owner/tenant_admin. */
export function canModifyOrderNote(viewer: { id: string; roles: Role[] }, note: { authorUserId: string }): boolean {
  return note.authorUserId === viewer.id || viewer.roles.some((r) => NOTE_ADMIN_ROLES.includes(r));
}

/** Same actorNameSnapshot-at-write-time fallback chain as Module 6.1's staff routes. */
export function actorNameSnapshotOf(user: { name?: string | null; email?: string | null }): string {
  return user.name ?? user.email ?? "staff";
}
