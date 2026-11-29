import type { NextRequest } from "next/server";
import { makeStaffHandlers } from "@/lib/support/handlers";
import { withErrorHandling } from "@/lib/with-error-handling";
const h = makeStaffHandlers();
export const GET = withErrorHandling((req: NextRequest) => h.list(req));
