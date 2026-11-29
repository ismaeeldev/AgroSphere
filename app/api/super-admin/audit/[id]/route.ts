import { makeAuditHandlers } from "@/lib/audit/platform-route-handlers";
import { withErrorHandling } from "@/lib/with-error-handling";

export const dynamic = "force-dynamic";
const h = makeAuditHandlers();
async function GETImpl(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return h.entry(req, (await ctx.params).id);
}

export const GET = withErrorHandling(GETImpl);
