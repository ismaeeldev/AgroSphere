// Shared "session expired while a page was open" fetch wrapper (Module 14 flows, 14.2 R31: an auth/session error redirects
// to the right login with a return URL, never a bare toast or a silent empty state). The dashboard keeps its own copy
// (components/dashboard/layout/SessionExpiryGuard.tsx); the platform console and the storefront customer share this one.
//
// It matches ONLY a 401 whose JSON `error` is in `errorCodes` on a watched API prefix. Other 401s are normal feedback
// (wrong current password, wrong TOTP/step-up code) and must stay inline. Fires once per page load.

export type SessionExpiryEnv = {
  fetch: typeof fetch;
  location: { origin: string; pathname: string; search: string; assign(url: string): void };
  notify: (message: string) => void;
  schedule: (fn: () => void, ms: number) => void;
};

export type SessionExpiryConfig = {
  /** API path prefixes whose 401 means "my session is gone". */
  watchedPrefixes: string[];
  /** `error` codes that identify a missing/expired session (e.g. "unauthenticated"). */
  errorCodes: string[];
  /** Pages on which the handler must stay silent (the sign-in screens themselves). */
  exemptPages: string[];
  /** Build the validated sign-in URL for the page the user was on (path + query). */
  loginUrl: (returnTo: string) => string;
  message: string;
  delayMs?: number;
};

export function wrapFetchForSessionExpiry(env: SessionExpiryEnv, cfg: SessionExpiryConfig): typeof fetch {
  const original = env.fetch;
  let handled = false;
  return async (...args: Parameters<typeof fetch>) => {
    const res = await original(...args);
    if (res.status !== 401 || handled) return res;

    const input = args[0];
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    let path = "";
    try {
      path = new URL(url, env.location.origin).pathname;
    } catch {
      return res;
    }
    if (!cfg.watchedPrefixes.some((p) => path.startsWith(p))) return res;
    if (cfg.exemptPages.some((p) => env.location.pathname.startsWith(p))) return res;

    try {
      const body = await res.clone().json();
      if (typeof body?.error !== "string" || !cfg.errorCodes.includes(body.error)) return res;
    } catch {
      return res;
    }

    handled = true;
    env.notify(cfg.message);
    const target = cfg.loginUrl(env.location.pathname + env.location.search);
    env.schedule(() => env.location.assign(target), cfg.delayMs ?? 1800);
    return res;
  };
}
