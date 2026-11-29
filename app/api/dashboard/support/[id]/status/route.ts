import type { NextRequest } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { makeTenantHandlers } from "@/lib/support/handlers";
import { withErrorHandling } from "@/lib/with-error-handling";
const h = makeTenantHandlers();
async function idOf(args: unknown[]) { return (await (args[0] as { params: Promise<{ id: string }> }).params).id; }

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, async (req: NextRequest, ...args: unknown[]) => h.status(req, await idOf(args))));
