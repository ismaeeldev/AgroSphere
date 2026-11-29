import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { makeObservabilityHandlers } from "@/lib/observability/route-handlers";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 14.3 gap-closure: SRS 5.11.3 tenant escalation for a SEV-1/SEV-2 incident (super-admin only, CSRF-checked, audit-logged).
const h = makeObservabilityHandlers();
export const POST = withErrorHandling(
  withCsrfCheck(PLATFORM_ONLY, async (req: Request, ...args: unknown[]) => h.notifyTenants(req, (await (args[0] as { params: Promise<{ id: string }> }).params).id)),
);
