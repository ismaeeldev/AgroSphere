import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { makeMarketingHandlers } from "@/lib/platform-settings/route-handlers";
import { withErrorHandling } from "@/lib/with-error-handling";

const h = makeMarketingHandlers();
export const GET = withErrorHandling(h.GET);
export const PUT = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, (req: Request) => h.PUT(req)));
