import { withCsrfCheck } from "@/lib/csrf";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { makeTenantHandlers } from "@/lib/support/handlers";
import type { NextRequest } from "next/server";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 13.4 - tenant-to-PLATFORM tickets (not the Module 9.4 storefront contact channel).
const h = makeTenantHandlers();
export const GET = withErrorHandling((req: NextRequest) => h.list(req));
export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, (req: NextRequest) => h.create(req)));
