import { NextRequest, NextResponse } from "next/server";
import { getChatThread } from "@/lib/rag/chat-logs";
import { CHAT_LOGS_PATH } from "@/lib/rag/constants";
import { apiError, guardAiRoute } from "@/lib/rag/route-guard";

type Ctx = { params: Promise<{ sessionId: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  const guard = await guardAiRoute(req, CHAT_LOGS_PATH);
  if (!guard.ok) return guard.response;
  const { sessionId } = await params;
  const messages = await getChatThread(guard.tenantId, sessionId);
  if (!messages) return apiError(404, "not_found", "Conversation not found.");
  return NextResponse.json({ messages });
}
