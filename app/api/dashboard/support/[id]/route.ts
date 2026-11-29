import type { NextRequest } from "next/server";
import { makeTenantHandlers } from "@/lib/support/handlers";
import { withErrorHandling } from "@/lib/with-error-handling";
const h = makeTenantHandlers();
async function idOf(args: unknown[]) { return (await (args[0] as { params: Promise<{ id: string }> }).params).id; }

export const GET = withErrorHandling(async (req: NextRequest, ...args: unknown[]) => h.get(req, await idOf(args)));
