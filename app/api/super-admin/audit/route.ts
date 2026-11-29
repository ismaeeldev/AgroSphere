import { makeAuditHandlers } from "@/lib/audit/platform-route-handlers";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 13.5 - read-only. GET only: no mutating verb is exported (static test), so no CSRF form is needed.
export const dynamic = "force-dynamic";
export const GET = withErrorHandling(makeAuditHandlers().list);
