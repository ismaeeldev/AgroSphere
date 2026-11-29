// Short in-process memo for the plan-gate's feature-flag resolution (tier flag + per-tenant override + rollout). Each cold read is 2-3 database
// round trips (or Redis calls) on EVERY plan-gated request. Bound on staleness: FLAG_MEMO_TTL_MS (15 s) on OTHER server instances; the instance
// that performs a flag/override/rollout write clears the memo synchronously (invalidateFlagMemo is called from every write path), and
// injected test caches clear and bypass it. This memo NEVER covers the tenant's plan, status or deletion: those come live from the database
// on every request (get_session_context).
export const FLAG_MEMO_TTL_MS = 15_000;
const MAX = 2000;
const store = new Map<string, { exp: number; v: unknown }>();
let bypass = false;

export async function memoFlag<T>(key: string, load: () => Promise<T>): Promise<T> {
  if (bypass) return load();
  const hit = store.get(key);
  if (hit && hit.exp > Date.now()) return hit.v as T;
  const v = await load();
  if (store.size >= MAX) store.clear();
  store.set(key, { exp: Date.now() + FLAG_MEMO_TTL_MS, v });
  return v;
}

export function invalidateFlagMemo(): void {
  store.clear();
}

/** Tests that inject their own flag/override cache expect immediate effects: clear and disable the memo. */
export function disableFlagMemoForTests(): void {
  bypass = true;
  store.clear();
}
