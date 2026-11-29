import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { makeDormantRule } from "@/lib/platform-analytics/route-handlers";
import { withErrorHandling } from "@/lib/with-error-handling";

const h = makeDormantRule();
export const GET = withErrorHandling(h.GET);
export const PUT = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, h.PUT));
