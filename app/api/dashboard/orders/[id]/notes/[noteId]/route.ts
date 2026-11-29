import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { guardOrdersRoute, apiError, tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { orderNoteBodySchema, canModifyOrderNote } from "@/lib/orders/notes";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { writeTenantAudit } from "@/lib/audit/write";
import { withErrorHandling } from "@/lib/with-error-handling";

// PATCH { body } / DELETE — edit or delete an internal note. SRS 3.5.2: only the ORIGINAL AUTHOR
// or tenant_owner/tenant_admin may do either; enforced here server-side (the UI merely hides the
// controls). Editing never changes authorNameSnapshot — the note stays attributed to its author.

async function loadNote(tenantId: string, orderId: string, noteId: string) {
  return withTenantContext(tenantId, (tx) =>
    tx.orderNote.findFirst({
      where: { id: noteId, orderId, order: { tenantId } },
      select: { id: true, authorUserId: true },
    })
  );
}

async function patchHandler(req: NextRequest, ...args: unknown[]) {
  const guard = await guardOrdersRoute(req, "/dashboard/orders/notes");
  if (!guard.ok) return guard.response;
  const { tenantId, actor } = guard;
  const { params } = args[0] as { params: Promise<{ id: string; noteId: string }> };
  const { id, noteId } = await params;

  const raw = await req.json().catch(() => null);
  const parsed = orderNoteBodySchema.safeParse(raw?.body);
  if (!parsed.success) {
    return apiError(400, "validation_error", parsed.error.issues[0]?.message ?? "Invalid note.");
  }

  const existing = await loadNote(tenantId, id, noteId);
  if (!existing) return apiError(404, "not_found", "Note not found.");
  if (!canModifyOrderNote(actor, existing)) {
    return apiError(403, "forbidden", "Only the note's author or a store owner/admin can edit this note.");
  }

  const updated = await withTenantContext(tenantId, (tx) =>
    tx.orderNote.update({ where: { id: noteId }, data: { body: parsed.data, editedAt: new Date() } })
  );
  await writeTenantAudit(tenantId, { id: actor.id, name: actor.nameSnapshot }, AUDIT_ACTIONS.ORDER_NOTE_EDITED, { type: "Order", id }, { noteId });
  return NextResponse.json({
    note: {
      id: updated.id,
      body: updated.body,
      authorNameSnapshot: updated.authorNameSnapshot,
      createdAt: updated.createdAt.toISOString(),
      editedAt: updated.editedAt?.toISOString() ?? null,
      canModify: true,
    },
  });
}

async function deleteHandler(req: NextRequest, ...args: unknown[]) {
  const guard = await guardOrdersRoute(req, "/dashboard/orders/notes");
  if (!guard.ok) return guard.response;
  const { tenantId, actor } = guard;
  const { params } = args[0] as { params: Promise<{ id: string; noteId: string }> };
  const { id, noteId } = await params;

  const existing = await loadNote(tenantId, id, noteId);
  if (!existing) return apiError(404, "not_found", "Note not found.");
  if (!canModifyOrderNote(actor, existing)) {
    return apiError(403, "forbidden", "Only the note's author or a store owner/admin can delete this note.");
  }

  await withTenantContext(tenantId, (tx) => tx.orderNote.delete({ where: { id: noteId } }));
  await writeTenantAudit(tenantId, { id: actor.id, name: actor.nameSnapshot }, AUDIT_ACTIONS.ORDER_NOTE_DELETED, { type: "Order", id }, { noteId });
  return NextResponse.json({ success: true });
}

export const PATCH = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, patchHandler));
export const DELETE = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, deleteHandler));
