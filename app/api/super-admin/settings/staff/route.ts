import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { makeStaffHandlers } from "@/lib/platform-settings/route-handlers";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 13.3 - platform_owner only (explicit guard inside the handlers). Super Admin routes use withCsrfCheck(PLATFORM_ONLY, ...).
const h = makeStaffHandlers();
export const GET = withErrorHandling(h.GET);
export const POST = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, (req: Request) => h.POST(req)));
