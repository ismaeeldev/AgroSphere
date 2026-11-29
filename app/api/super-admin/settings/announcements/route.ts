import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { makeAnnouncementHandlers } from "@/lib/platform-settings/route-handlers";
import { withErrorHandling } from "@/lib/with-error-handling";

const h = makeAnnouncementHandlers();
export const GET = withErrorHandling(h.GET);
export const POST = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, (req: Request) => h.POST(req)));
