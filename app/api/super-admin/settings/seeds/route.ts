import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { makeSeedHandlers } from "@/lib/platform-settings/route-handlers";
import { withErrorHandling } from "@/lib/with-error-handling";

const h = makeSeedHandlers();
export const GET = withErrorHandling(h.GET);
export const PUT = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, (req: Request) => h.PUT(req)));
