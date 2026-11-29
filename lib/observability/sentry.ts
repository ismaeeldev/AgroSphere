// Module 14.3 - wires Module 14.2's pluggable reporter (lib/error-reporting.ts setErrorReporter, its documented
// "INTEGRATION POINT FOR 14.3") to Sentry. 14.2 owns WHEN to report (server wrapper = server exceptions, client
// boundary = render errors, de-duplicated by Next digest / error object); this file only owns HOW: tenantId is a required
// tag, PII is scrubbed (sendDefaultPii off + beforeSend redaction), and nothing happens without a DSN. The DSN comes from
// SENTRY_DSN / NEXT_PUBLIC_SENTRY_DSN - the single project created in docs 0.11; this file never prints it.
import { redact, reportError, setErrorReporter, stripUrlQuery, type ErrorContext } from "../error-reporting";
import { redactValue } from "../logger";

/** The slice of @sentry/nextjs we use - lets tests inject a fake with no network. */
export interface SentryLike {
  init(options: Record<string, unknown>): unknown;
  withScope(cb: (scope: ScopeLike) => void): void;
  captureException(err: unknown): unknown;
}
export interface ScopeLike {
  setTag(key: string, value: string): void;
  setExtra(key: string, value: unknown): void;
  setLevel?(level: string): void;
}

type Obj = Record<string, unknown>;
type SentryEvent = {
  message?: string;
  transaction?: string;
  exception?: { values?: Array<{ value?: string; stacktrace?: { frames?: Array<{ vars?: unknown }> } }> };
  request?: { url?: string; cookies?: unknown; headers?: Record<string, unknown>; data?: unknown; query_string?: unknown };
  user?: unknown;
  extra?: Obj;
  contexts?: Obj;
  tags?: Record<string, unknown>;
  breadcrumbs?: Array<{ message?: string; data?: Obj; category?: string }>;
  spans?: Array<{ description?: string; data?: Obj }>;
};

/**
 * Scrub an outgoing event (server AND client share this): drop cookies/headers/body/user/local variables, strip the query
 * string from every URL (reset / verify / handoff tokens travel there), redact secrets & emails in every free-text field,
 * and run extra / contexts / tags / breadcrumb data through the same key+value redaction the logger uses. Exported for tests.
 */
export function scrubEvent<T extends SentryEvent>(event: T): T {
  if (event.message) event.message = redact(event.message);
  if (event.transaction) event.transaction = stripUrlQuery(event.transaction);
  for (const v of event.exception?.values ?? []) {
    if (v.value) v.value = redact(v.value);
    for (const fr of v.stacktrace?.frames ?? []) delete fr.vars;
  }
  if (event.request) {
    if (typeof event.request.url === "string") event.request.url = stripUrlQuery(event.request.url);
    delete event.request.cookies;
    delete event.request.headers;
    delete event.request.data;
    delete event.request.query_string;
  }
  delete event.user;
  if (event.extra) event.extra = redactValue(event.extra) as Obj;
  if (event.contexts) event.contexts = redactValue(event.contexts) as Obj;
  if (event.tags) event.tags = redactValue(event.tags) as Record<string, unknown>;
  // Performance transactions (beforeSendTransaction) carry span descriptions/data with full URLs (query tokens): same scrub.
  if (event.spans) {
    event.spans = event.spans.map((sp) => {
      const data = sp.data ? ({ ...sp.data } as Obj) : undefined;
      if (data) for (const k of Object.keys(data)) if (/query|^url|\.url|target/i.test(k) && typeof data[k] === "string") data[k] = stripUrlQuery(data[k] as string);
      return { ...sp, description: sp.description ? stripUrlQuery(sp.description) : sp.description, data: data ? (redactValue(data) as Obj) : undefined };
    });
  }
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs.map((b) => {
      const data = b.data ? ({ ...b.data } as Obj) : undefined;
      if (data) for (const k of ["url", "to", "from"]) if (typeof data[k] === "string") data[k] = stripUrlQuery(data[k] as string);
      return { ...b, message: b.message ? redact(b.message) : b.message, data: data ? (redactValue(data) as Obj) : undefined };
    });
  }
  return event;
}

export function createSentryReporter(sentry: Pick<SentryLike, "withScope" | "captureException">) {
  return (err: unknown, ctx: ErrorContext): void => {
    sentry.withScope((scope) => {
      scope.setTag("tenantId", ctx.tenantId ?? "none");
      if (ctx.requestId) scope.setTag("requestId", ctx.requestId);
      if (ctx.source) scope.setTag("source", ctx.source);
      if (ctx.route) scope.setTag("route", ctx.route);
      if (ctx.method) scope.setTag("method", ctx.method);
      if (ctx.digest) scope.setExtra("digest", ctx.digest);
      sentry.captureException(err);
    });
  };
}

export function dsnFromEnv(env: Record<string, string | undefined> = process.env): string | null {
  const v = env.SENTRY_DSN || env.NEXT_PUBLIC_SENTRY_DSN;
  return v && /^https?:\/\//.test(v) ? v : null;
}

let initialised = false;

/** Idempotent. Returns whether Sentry was enabled (false = no DSN, safe no-op: logging still works). */
export async function initObservability(opts: { sentry?: SentryLike; env?: Record<string, string | undefined> } = {}): Promise<boolean> {
  const env = opts.env ?? process.env;
  const dsn = dsnFromEnv(env);
  if (!dsn) return false;
  if (initialised && !opts.sentry) return true;
  const sentry = opts.sentry ?? ((await import("@sentry/nextjs")) as unknown as SentryLike);
  sentry.init({
    dsn,
    environment: env.SENTRY_ENVIRONMENT || env.NODE_ENV || "development",
    tracesSampleRate: Number(env.SENTRY_TRACES_SAMPLE_RATE ?? "0.1"),
    sendDefaultPii: false,
    beforeSend: (event: SentryEvent) => scrubEvent(event),
    beforeSendTransaction: (event: SentryEvent) => scrubEvent(event),
  });
  setErrorReporter(createSentryReporter(sentry));
  initialised = true;
  return true;
}

/** Next.js onRequestError -> the SAME deduped reportError path (never Sentry.captureRequestError directly: no double report). */
export function reportRequestError(
  err: unknown,
  request: { path?: string; method?: string; headers?: Record<string, string | string[] | undefined> },
): void {
  const h = request.headers ?? {};
  const one = (k: string) => (Array.isArray(h[k]) ? (h[k] as string[])[0] : (h[k] as string | undefined));
  reportError(err, {
    source: "server",
    route: request.path ? redact(request.path.split("?")[0]) : undefined,
    method: request.method,
    requestId: one("x-request-id"),
    tenantId: one("x-tenant-id") ?? one("x-tenant-subdomain") ?? null,
    digest: (err as { digest?: string } | null)?.digest,
  });
}
