import type { NextRequest } from "next/server";
import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { reopenHandler } from "@/lib/moderation/handlers";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 11.4 follow-up - POST reopen a resolved (acknowledged / dismissed) chat-response or case-study item. Platform sessions only.
async function handler(_req: NextRequest, ...args: unknown[]) {
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;
  return reopenHandler(id);
}

export const POST = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, handler));
