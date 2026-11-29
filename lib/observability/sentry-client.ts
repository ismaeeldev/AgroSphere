// Module 14.3 (gap closure) - browser-side Sentry. Pure/injectable so it is unit-testable with a fake SDK and no network.
// Guarded by NEXT_PUBLIC_SENTRY_DSN: no DSN -> nothing is imported, nothing is sent, and no CSP origin is added.
// CSP (14.4): the SDK ships inside the normal nonced Next chunks (no new script origin, nothing inline); only the DSN's
// ingest ORIGIN is added to connect-src (lib/csp.ts sentryConnectOrigin), and only when the DSN is present.
// PII: sendDefaultPii off, no replay/feedback integrations, beforeSend strips user/cookies/headers/body/query and redacts
// secrets+emails (same scrubEvent as the server), breadcrumbs for UI input/console are dropped. tenantId is a tag.
import { redact, setErrorReporter } from "../error-reporting";
import { createSentryReporter, scrubEvent, type SentryLike } from "./sentry";

export function clientDsn(value: string | undefined = process.env.NEXT_PUBLIC_SENTRY_DSN): string | null {
  return value && /^https:\/\//.test(value) ? value : null;
}

let started = false;

export async function initClientObservability(opts: { tenantId?: string | null; dsn?: string | null; sentry?: SentryLike & { setTag?: (k: string, v: string) => void }; environment?: string } = {}): Promise<boolean> {
  const dsn = opts.dsn === undefined ? clientDsn() : opts.dsn;
  if (!dsn) return false;
  if (started && !opts.sentry) return true;
  const sentry = opts.sentry ?? ((await import("@sentry/nextjs")) as unknown as SentryLike & { setTag?: (k: string, v: string) => void });
  sentry.init({
    dsn,
    environment: opts.environment ?? process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT ?? process.env.NODE_ENV ?? "production",
    tracesSampleRate: 0,
    sendDefaultPii: false,
    integrations: [],
    defaultIntegrations: false,
    beforeSend: (event: unknown) => scrubEvent(event as Parameters<typeof scrubEvent>[0]),
    beforeSendTransaction: (event: unknown) => scrubEvent(event as Parameters<typeof scrubEvent>[0]),
    beforeBreadcrumb: (b: { category?: string; message?: string }) => (b.category === "console" || b.category?.startsWith("ui.") ? null : { ...b, message: b.message ? redact(b.message) : b.message }),
    initialScope: { tags: { tenantId: opts.tenantId ?? "none", source: "client" } },
  });
  setErrorReporter(createSentryReporter(sentry));
  started = true;
  return true;
}
