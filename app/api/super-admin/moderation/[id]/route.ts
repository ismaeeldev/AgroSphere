import type { NextRequest } from "next/server";
import { detailHandler } from "@/lib/moderation/handlers";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 11.4 - GET the full content of one queue item for the Review dialog.
async function GETImpl(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return detailHandler(id);
}

export const GET = withErrorHandling(GETImpl);
