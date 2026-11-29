import type { NextRequest } from "next/server";
import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { resolveHandler } from "@/lib/moderation/handlers";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 11.4 - POST { action: approve | reject | acknowledge | dismiss, reason? }. Reject requires a 10..1000
// character trimmed reason ({error:"invalid_reason"} otherwise). Platform sessions only.
async function handler(req: NextRequest, ...args: unknown[]) {
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;
  const body = await req.json().catch(() => null);
  return resolveHandler(id, body, undefined, req);
}

export const POST = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, handler));
