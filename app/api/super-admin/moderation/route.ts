import type { NextRequest } from "next/server";
import { pageHandler } from "@/lib/moderation/handlers";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 11.4 - GET one page (25) of the moderation queue: ?scope=open (default) | resolved and an opaque ?cursor=. Platform sessions only (platform_owner | platform_staff).
async function GETImpl(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  return pageHandler(sp.get("scope"), sp.get("cursor"));
}

export const GET = withErrorHandling(GETImpl);
