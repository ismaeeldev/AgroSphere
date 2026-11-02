import { Redis } from "@upstash/redis";
import { RATE_LIMIT_KEY_PREFIX, SESSION_MAX_MESSAGES, SESSION_WINDOW_SECONDS } from "./constants";

// Per-session throttle (SRS 5.6a): key ratelimit:ai-chat:{userId | anonymousId} - distinct from the
// tenant:* / ratelimit:reset:* / ratelimit:contact:* / ratelimit:nearby-* prefixes. The tenant-wide DAILY
// cap is NOT here: it is Module 11.4's checkAndReserveAiCostBudget (ratelimit:ai-cost:*).

export interface CounterStore {
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<unknown>;
  ttl(key: string): Promise<number>;
}

export function chatRateLimitKey(identityValue: string): string {
  return `${RATE_LIMIT_KEY_PREFIX}${identityValue}`;
}

const memory = new Map<string, { count: number; resetAt: number }>();
const memoryStore: CounterStore = {
  async incr(key) {
    const now = Date.now();
    let e = memory.get(key);
    if (!e || e.resetAt <= now) {
      e = { count: 0, resetAt: now + SESSION_WINDOW_SECONDS * 1000 };
      memory.set(key, e);
    }
    e.count += 1;
    return e.count;
  },
  async expire() {
    return 1;
  },
  async ttl(key) {
    const e = memory.get(key);
    return e ? Math.max(1, Math.ceil((e.resetAt - Date.now()) / 1000)) : SESSION_WINDOW_SECONDS;
  },
};

let redisSingleton: CounterStore | null = null;
function defaultStore(): CounterStore {
  if (!redisSingleton) {
    redisSingleton = new Redis({
      url: process.env.UPSTASH_REDIS_REST_URL!,
      token: process.env.UPSTASH_REDIS_REST_TOKEN!,
    }) as unknown as CounterStore;
  }
  return redisSingleton;
}

export async function checkChatThrottle(
  identityValue: string,
  store?: CounterStore,
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const key = chatRateLimitKey(identityValue);
  try {
    const s = store ?? defaultStore();
    const count = await s.incr(key);
    if (count === 1) await s.expire(key, SESSION_WINDOW_SECONDS);
    if (count <= SESSION_MAX_MESSAGES) return { allowed: true, retryAfterSeconds: 0 };
    let ttl = await s.ttl(key);
    if (ttl < 0) {
      // Key has no expiry (an earlier EXPIRE failed): repair it so the visitor is never blocked forever.
      await s.expire(key, SESSION_WINDOW_SECONDS);
      ttl = SESSION_WINDOW_SECONDS;
    }
    return { allowed: false, retryAfterSeconds: ttl > 0 ? ttl : SESSION_WINDOW_SECONDS };
  } catch (err) {
    console.error("[ai-chat] throttle store failed; using in-memory counter", err);
    const count = await memoryStore.incr(key);
    if (count <= SESSION_MAX_MESSAGES) return { allowed: true, retryAfterSeconds: 0 };
    return { allowed: false, retryAfterSeconds: await memoryStore.ttl(key) };
  }
}
