import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { makeObservabilityHandlers } from "@/lib/observability/route-handlers";
import { withErrorHandling } from "@/lib/with-error-handling";

const h = makeObservabilityHandlers();
export const POST = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, (req: Request) => h.createIncident(req)));
