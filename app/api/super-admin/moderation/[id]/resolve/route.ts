import type { NextRequest } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { resolveHandler } from "@/lib/moderation/handlers";

// Module 11.4 - POST { action: approve | reject | acknowledge | dismiss, reason? }. Reject requires a 10..1000
// character trimmed reason ({error:"invalid_reason"} otherwise). Platform sessions only.
async function handler(req: NextRequest, ...args: unknown[]) {
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;
  const body = await req.json().catch(() => null);
  return resolveHandler(id, body);
}

export const POST = withCsrfCheck(null, handler);
