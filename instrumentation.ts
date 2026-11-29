// Module 14.3 - Next.js instrumentation hook: initialises Sentry (when a DSN is configured) and plugs it into 14.2's
// reportError hook. Without SENTRY_DSN this is a no-op for Sentry.
// Module 14 audit: the server console is wrapped FIRST (and always, DSN or not) so raw `console.error("...", err)` call sites
// can never put an email / key / password hash / JWT into the log drain or Sentry's console breadcrumbs (lib/logger.ts).
export async function register(): Promise<void> {
  // Module 15.3: fail fast (names only, never values) when a Vercel staging/production deployment lacks a critical variable.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { assertStartupEnv } = await import("./lib/deploy/startup-env");
    assertStartupEnv();
    const { proxyTrustWarning } = await import("./lib/rate-limit/ip");
    const proxyWarn = proxyTrustWarning();
    if (proxyWarn) console.warn(proxyWarn); // F-2782
  }
  if (process.env.NEXT_RUNTIME === "nodejs" || process.env.NEXT_RUNTIME === "edge") {
    const { installConsoleRedaction } = await import("./lib/logger");
    installConsoleRedaction();
    const { initObservability } = await import("./lib/observability/sentry");
    await initObservability();
  }
}

export async function onRequestError(
  err: unknown,
  request: { path?: string; method?: string; headers?: Record<string, string | string[] | undefined> },
): Promise<void> {
  const { reportRequestError } = await import("./lib/observability/sentry");
  reportRequestError(err, request);
}
