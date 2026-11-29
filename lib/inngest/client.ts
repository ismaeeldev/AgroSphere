import { Inngest } from "inngest";
import { ErrorReportingMiddleware } from "./error-middleware";
import { resolveInngestIsDev } from "./mode";

// Single shared Inngest client (Module 1's stack decision: Inngest for background jobs). First
// real consumer is Module 5.2's overdue-application reminder; later modules (5.5's hard-delete
// sweep, 8.3's webhook hand-off, 11.1's embedding pipeline, 14.5's retention sweep) register
// their functions against this same client and add them to app/api/inngest/route.ts.
//
// isDev: local `next dev` talks to the local Inngest Dev Server (`npx inngest-cli dev`) with no
// signing key; any production build (staging/production, NODE_ENV=production) runs in cloud mode
// and requires INNGEST_SIGNING_KEY / INNGEST_EVENT_KEY to be set (Module 15.1/15.3).
export const inngest = new Inngest({
  id: "agrosphere",
  isDev: resolveInngestIsDev(process.env), // INNGEST_DEV_OVERRIDE=1 + ROOT_DOMAIN=localhost + no signing key allows a local production build (lib/inngest/mode.ts)
  middleware: [ErrorReportingMiddleware], // Module 14.2: escaped function errors reach the shared reporter
});
