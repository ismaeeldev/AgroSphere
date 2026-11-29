// Module 14.2 - unhandled-rejection path for Inngest functions: any error that escapes a function
// handler (after steps) is routed to the shared reporter with a function/run context, then
// re-thrown UNCHANGED so Inngest's own retry / onFailure semantics are untouched. Never throws itself.
import { Middleware } from "inngest";
import { redact, reportError } from "@/lib/error-reporting";
import { recordJobOutcome } from "@/lib/job-health";

export class ErrorReportingMiddleware extends Middleware.BaseMiddleware {
  readonly id = "agrosphere-error-reporting";

  async wrapFunctionHandler({ ctx, fn, next }: Middleware.WrapFunctionHandlerArgs): Promise<unknown> {
    const idOf = () => {
      const v = (fn as unknown as { id?: unknown }).id;
      return typeof v === "function" ? String((v as () => unknown)()) : String(v ?? "unknown");
    };
    try {
      const out = await next();
      void recordJobOutcome(idOf());
      return out;
    } catch (err) {
      void recordJobOutcome(idOf(), err);
      try {
        const c = ctx as { runId?: string; attempt?: number; event?: { data?: { tenantId?: unknown } } };
        const fnId = (fn as unknown as { id?: unknown }).id;
        const tenantId = c.event?.data?.tenantId;
        reportError(err, {
          source: "server",
          route: redact(`inngest:${typeof fnId === "function" ? String((fnId as () => unknown)()) : String(fnId ?? "unknown")}`),
          requestId: c.runId,
          tenantId: typeof tenantId === "string" ? tenantId : null,
        });
      } catch {}
      throw err;
    }
  }
}
