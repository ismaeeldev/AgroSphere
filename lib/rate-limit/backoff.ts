import { getRedisStore, type CounterStore } from "./store";

// Module 14.1 (SRS 5.6 rows 3-4) - progressive backoff for repeated authentication FAILURES. Not a permanent lock:
// a temporary wait that escalates with a per-key failure counter (24 h TTL) and resets on the next success.
//   login : failures 3-4 -> 60 s, 5-7 -> 300 s, 8-10 -> 900 s, 11+ -> 3600 s (capped)
//   TOTP  : SRS says "after 5 failures": same tiers starting at failure 5 -> 60 s, 8-10 -> 300 s, 11-13 -> 900 s, 14+ -> 3600 s
// Login counters are keyed account+IP (so an attacker cannot lock the real owner out from another IP); TOTP counters
// are keyed per account (the caller already holds a valid session, so only the account holder can trip it).
export const BACKOFF_COUNTER_TTL_SECONDS = 24 * 60 * 60;

export type BackoffSchedule = (failures: number) => number;

export const loginBackoffSeconds: BackoffSchedule = (n) => (n >= 11 ? 3600 : n >= 8 ? 900 : n >= 5 ? 300 : n >= 3 ? 60 : 0);
export const totpBackoffSeconds: BackoffSchedule = (n) => (n >= 14 ? 3600 : n >= 11 ? 900 : n >= 8 ? 300 : n >= 5 ? 60 : 0);

export interface BackoffState {
  locked: boolean;
  retryAfterSeconds: number;
  failures: number;
}

export interface BackoffOptions {
  /** e.g. "ratelimit:login" -> counter ratelimit:login:fail:{id}, lock ratelimit:login:lock:{id} */
  prefix: string;
  schedule: BackoffSchedule;
  /** What to do when the store is down: login fails open (availability), TOTP fails closed. */
  onError: "open" | "closed";
  store?: CounterStore;
}

export function createBackoff(o: BackoffOptions) {
  const s = () => o.store ?? getRedisStore();
  const failKey = (id: string) => `${o.prefix}:fail:${id}`;
  const lockKey = (id: string) => `${o.prefix}:lock:${id}`;
  const outage = (err: unknown): BackoffState => {
    console.error(`[${o.prefix}] backoff store failed (${o.onError})`, err);
    return o.onError === "closed" ? { locked: true, retryAfterSeconds: 60, failures: 0 } : { locked: false, retryAfterSeconds: 0, failures: 0 };
  };
  return {
    /** Call BEFORE verifying the secret. locked => reject without evaluating the credential. */
    async check(id: string): Promise<BackoffState> {
      try {
        const store = s();
        const ttl = store.ttl ? await store.ttl(lockKey(id)) : -2;
        return ttl > 0 ? { locked: true, retryAfterSeconds: ttl, failures: 0 } : { locked: false, retryAfterSeconds: 0, failures: 0 };
      } catch (err) {
        return outage(err);
      }
    },
    /** Record one failed attempt; arms the lock for the schedule's wait. */
    async recordFailure(id: string): Promise<BackoffState> {
      try {
        const store = s();
        const n = await store.incr(failKey(id));
        if (n === 1) await store.expire(failKey(id), BACKOFF_COUNTER_TTL_SECONDS);
        const wait = o.schedule(n);
        if (wait > 0 && store.set) await store.set(lockKey(id), "1", { ex: wait });
        return { locked: wait > 0, retryAfterSeconds: wait, failures: n };
      } catch (err) {
        return outage(err);
      }
    },
    /** Successful authentication: counter and lock both reset to zero. */
    async recordSuccess(id: string): Promise<void> {
      try {
        const store = s();
        await store.del?.(failKey(id));
        await store.del?.(lockKey(id));
      } catch (err) {
        console.error(`[${o.prefix}] backoff reset failed`, err);
      }
    },
  };
}

export const loginBackoff = (store?: CounterStore) => createBackoff({ prefix: "ratelimit:login", schedule: loginBackoffSeconds, onError: "open", store });
export const totpBackoff = (store?: CounterStore) => createBackoff({ prefix: "ratelimit:totp", schedule: totpBackoffSeconds, onError: "closed", store });

/** Login counters are account+IP scoped; `scope` separates tenant / customer / platform populations. */
export function loginBackoffId(scope: string, email: string, ip: string): string {
  return `${scope}:${email.trim().toLowerCase()}:${ip}`;
}
