import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { makeLegalHandlers } from "@/lib/platform-settings/route-handlers";
import { withErrorHandling } from "@/lib/with-error-handling";

// Legal pages: its own owner-only route (platform_staff is rejected before the body is read).
const h = makeLegalHandlers();
export const GET = withErrorHandling(h.GET);
export const PUT = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, (req: Request) => h.PUT(req)));
