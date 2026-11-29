import type { NextRequest } from "next/server";
import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { makeStaffHandlers } from "@/lib/support/handlers";
import { withErrorHandling } from "@/lib/with-error-handling";
const h = makeStaffHandlers();
async function idOf(args: unknown[]) { return (await (args[0] as { params: Promise<{ id: string }> }).params).id; }

export const POST = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, async (req: NextRequest, ...args: unknown[]) => h.assign(req, await idOf(args))));
