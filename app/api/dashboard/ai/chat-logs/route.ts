import { NextRequest, NextResponse } from "next/server";
import { getFeedbackSummary, listChatLogs } from "@/lib/rag/chat-logs";
import { CHAT_LOGS_PATH } from "@/lib/rag/constants";
import { guardAiRoute } from "@/lib/rag/route-guard";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 11.1 (SRS 3.11.4) - read-only Chat Log Viewer data. Same role + Business plan gate.
// RAG-2: ?feedback=down filters to conversations with a thumbs-down; the first page (no cursor) also returns the feedback totals.
async function GETImpl(req: NextRequest) {
  const guard = await guardAiRoute(req, CHAT_LOGS_PATH);
  if (!guard.ok) return guard.response;
  const url = new URL(req.url);
  const cursor = url.searchParams.get("cursor");
  const feedback = url.searchParams.get("feedback") === "down" ? "down" : null;
  const [page, summary] = await Promise.all([
    listChatLogs(guard.tenantId, { cursor, feedback }),
    cursor ? Promise.resolve(null) : getFeedbackSummary(guard.tenantId).catch(() => null),
  ]);
  return NextResponse.json({ ...page, ...(summary ? { feedback: summary } : {}) });
}

export const GET = withErrorHandling(GETImpl);
