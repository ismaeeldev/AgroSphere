import { NextRequest, NextResponse } from "next/server";
import { listChatLogs } from "@/lib/rag/chat-logs";
import { CHAT_LOGS_PATH } from "@/lib/rag/constants";
import { guardAiRoute } from "@/lib/rag/route-guard";

// Module 11.1 (SRS 3.11.4) - read-only Chat Log Viewer data. Same role + Business plan gate.
export async function GET(req: NextRequest) {
  const guard = await guardAiRoute(req, CHAT_LOGS_PATH);
  if (!guard.ok) return guard.response;
  const url = new URL(req.url);
  return NextResponse.json(await listChatLogs(guard.tenantId, { cursor: url.searchParams.get("cursor") }));
}
