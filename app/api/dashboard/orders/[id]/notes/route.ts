import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { guardOrdersRoute, apiError, tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { orderNoteBodySchema } from "@/lib/orders/notes";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { writeTenantAudit } from "@/lib/audit/write";
import { withErrorHandling } from "@/lib/with-error-handling";

// POST { body } — add an internal note. Attribution: authorNameSnapshot captured from the
// author's session AT WRITE TIME (Module 6.1's actorNameSnapshot pattern), so the note stays
// attributed after the author is later removed from staff.
async function handler(req: NextRequest, ...args: unknown[]) {
  const guard = await guardOrdersRoute(req, "/dashboard/orders/notes");
  if (!guard.ok) return guard.response;
  const { tenantId, actor } = guard;
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;

  const raw = await req.json().catch(() => null);
  const parsed = orderNoteBodySchema.safeParse(raw?.body);
  if (!parsed.success) {
    return apiError(400, "validation_error", parsed.error.issues[0]?.message ?? "Invalid note.");
  }

  const note = await withTenantContext(tenantId, async (tx) => {
    const order = await tx.order.findFirst({ where: { id, tenantId }, select: { id: true } });
    if (!order) return null;
    return tx.orderNote.create({
      data: { orderId: id, authorUserId: actor.id, authorNameSnapshot: actor.nameSnapshot, body: parsed.data },
    });
  });
  if (!note) return apiError(404, "not_found", "Order not found.");
  await writeTenantAudit(tenantId, { id: actor.id, name: actor.nameSnapshot }, AUDIT_ACTIONS.ORDER_NOTE_ADDED, { type: "Order", id }, { noteId: note.id });

  return NextResponse.json(
    {
      note: {
        id: note.id,
        body: note.body,
        authorNameSnapshot: note.authorNameSnapshot,
        createdAt: note.createdAt.toISOString(),
        editedAt: null,
        canModify: true,
      },
    },
    { status: 201 }
  );
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
