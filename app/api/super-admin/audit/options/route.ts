import { makeAuditHandlers } from "@/lib/audit/platform-route-handlers";
import { withErrorHandling } from "@/lib/with-error-handling";

export const dynamic = "force-dynamic";
export const GET = withErrorHandling(makeAuditHandlers().options);
