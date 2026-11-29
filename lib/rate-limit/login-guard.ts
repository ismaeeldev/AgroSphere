import { limit } from "./limit";
import { loginBackoff, loginBackoffId } from "./backoff";
import { rateLimitedResponse } from "./response";
import { getRedisStore, type CounterStore } from "./store";

// Module 14.1 (SRS 5.6 row 3) - wraps a credentials check with (1) a per-IP attempt ceiling and (2) per-account+IP
// progressive backoff. Unknown and known accounts are counted identically, so the 429 never reveals whether an
// account exists, and it is keyed account+IP (never account alone) so a third party cannot lock the real owner out.
export const LOGIN_IP_LIMIT = { limit: 30, windowSec: 15 * 60 } as const;
// SD-413 / D-002: the account+IP pair counter alone lets a distributed guesser give every (account, IP) pair 1-2 failures. A soft per-account
// ceiling across ALL IPs (20 failures / hour) refuses further attempts from IPs that have NOT previously authenticated this account, so the
// real owner (known IP) is never locked out by a third party, yet a botnet cannot keep guessing. Fails open on store errors (as the rest).
export const LOGIN_ACCOUNT_CEILING = { failures: 20, windowSec: 60 * 60, knownIpTtlSec: 30 * 24 * 60 * 60 } as const;
const acctKeys = (scope: string, email: string, ip: string) => {
  const id = `${scope}:${email.trim().toLowerCase()}`;
  return { fail: `ratelimit:login-acct:fail:${id}`, known: `ratelimit:login-acct:known:${id}:${ip}` };
};

export type LoginScope = "tenant" | "customer" | "platform";

export const LOGIN_LOCKED_MESSAGE = "Too many attempts — try again later.";

function lockedMessage(seconds: number): string {
  const mins = Math.ceil(seconds / 60);
  return seconds >= 60 ? `Too many attempts — try again in ${mins} minute${mins === 1 ? "" : "s"}.` : `Too many attempts — try again in ${seconds} seconds.`;
}

/**
 * Returns a 429 Response when throttled (credential NOT evaluated), otherwise runs `attempt` (true = authenticated),
 * records the outcome, and returns null so the caller continues with its normal success/failure response.
 */
export async function runLoginAttempt(
  scope: LoginScope,
  email: string,
  ip: string,
  attempt: () => Promise<boolean>,
  store?: CounterStore,
): Promise<{ throttled: Response } | { ok: boolean }> {
  const ipRes = await limit({ prefix: "ratelimit:login-ip", key: `${scope}:${ip}`, ...LOGIN_IP_LIMIT, onError: "memory" /* F-2031: per-process counter during a store outage */, store, logTag: "login-ip" });
  if (!ipRes.success) return { throttled: rateLimitedResponse(ipRes.retryAfterSeconds, lockedMessage(ipRes.retryAfterSeconds)) };

  const backoff = loginBackoff(store);
  const id = loginBackoffId(scope, email, ip);
  const state = await backoff.check(id);
  if (state.locked) return { throttled: rateLimitedResponse(state.retryAfterSeconds, lockedMessage(state.retryAfterSeconds)) };

  const keys = acctKeys(scope, email, ip);
  const st = store ?? getRedisStore();
  try {
    const n = Number((await st.get?.(keys.fail)) ?? 0);
    if (n >= LOGIN_ACCOUNT_CEILING.failures && !(await st.get?.(keys.known))) {
      const wait = Math.max(1, (await st.ttl?.(keys.fail)) ?? LOGIN_ACCOUNT_CEILING.windowSec);
      return { throttled: rateLimitedResponse(wait, lockedMessage(wait)) };
    }
  } catch (err) {
    console.error("[login-acct] ceiling check failed (open)", err);
  }

  const ok = await attempt();
  if (ok) await backoff.recordSuccess(id);
  else await backoff.recordFailure(id);
  try {
    if (ok) await st.set?.(keys.known, "1", { ex: LOGIN_ACCOUNT_CEILING.knownIpTtlSec });
    else {
      const n = await st.incr(keys.fail);
      if (n === 1) await st.expire(keys.fail, LOGIN_ACCOUNT_CEILING.windowSec);
    }
  } catch (err) {
    console.error("[login-acct] ceiling record failed (open)", err);
  }
  return { ok };
}
