import { withErrorHandling } from "@/lib/with-error-handling";

// Module 15.3 - liveness probe for uptime monitors and the post-deploy smoke test. Deliberately shallow: no database,
// Redis or vendor call (a dependency outage must not make the monitor page the operator about the probe itself; the
// synthetic checks of Module 14.3 cover dependencies). Read-only, no secrets, no environment details, never cached.
const HEADERS = { "Cache-Control": "no-store, max-age=0", "Content-Type": "application/json; charset=utf-8" } as const;

export const GET = withErrorHandling(async () => new Response(JSON.stringify({ status: "ok" }), { status: 200, headers: HEADERS }));
export const HEAD = withErrorHandling(async () => new Response(null, { status: 200, headers: HEADERS }));
