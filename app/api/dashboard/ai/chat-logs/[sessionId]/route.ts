import { NextRequest, NextResponse } from "next/server";
import { getChatThread } from "@/lib/rag/chat-logs";
import { writeTenantAudit } from "@/lib/audit/write";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { CHAT_LOGS_PATH } from "@/lib/rag/constants";
import { apiError, guardAiRoute } from "@/lib/rag/route-guard";
import { withErrorHandling } from "@/lib/with-error-handling";

type Ctx = { params: Promise<{ sessionId: string }> };

async function GETImpl(req: NextRequest, { params }: Ctx) {
  const guard = await guardAiRoute(req, CHAT_LOGS_PATH);
  if (!guard.ok) return guard.response;
  const { sessionId } = await params;
  const messages = await getChatThread(guard.tenantId, sessionId);
  if (!messages) return apiError(404, "not_found", "Conversation not found.");
  // F-3025: opening a customer conversation (free text, may hold phone numbers) is recorded for the owner to review.
  await writeTenantAudit(guard.tenantId, { id: guard.userId, name: guard.actorName }, AUDIT_ACTIONS.AI_CHAT_THREAD_VIEWED, { type: "ChatSession", id: sessionId }, {});
  return NextResponse.json({ messages });
}

export const GET = withErrorHandling(GETImpl);
