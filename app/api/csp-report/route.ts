import { handleCspReport } from "@/lib/csp-reports";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 14.4 - browser-originated CSP reports (no cookies/Origin the CSRF check could use, and no state the caller controls
// beyond a bounded counter). Unauthenticated by necessity; defended by per-IP rate limit + 8KB cap + counters-only storage.
export const POST = withErrorHandling((req: Request) => handleCspReport(req));
