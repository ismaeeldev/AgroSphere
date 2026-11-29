import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { makeObservabilityHandlers } from "@/lib/observability/route-handlers";
import { withErrorHandling } from "@/lib/with-error-handling";

const h = makeObservabilityHandlers();
export const PATCH = withErrorHandling(
  withCsrfCheck(PLATFORM_ONLY, async (req: Request, ...args: unknown[]) => h.updateIncident(req, (await (args[0] as { params: Promise<{ id: string }> }).params).id)),
);
