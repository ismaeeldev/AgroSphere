// Counter reservation (R-22, R-26). Atomic per counter (Redis Lua in production, in-memory in tests).
// reserveAll reserves several counters; if any refuses, the ones already taken are rolled back.
export interface CounterStore {
  reserve(key: string, amount: number, cap: number, expireAtUnix: number): Promise<{ allowed: boolean; total: number }>;
  release(key: string, amount: number): Promise<unknown>;
}
export interface Want {
  key: string;
  amount: number;
  cap: number;
  expireAtUnix?: number;
}
export type Held = { key: string; amount: number };
export type ReserveResult =
  | { ok: true; held: Held[]; totals: Record<string, { total: number; cap: number }>; storeDown?: boolean }
  | { ok: false; reason: "limit" | "store_down" | "invalid"; key?: string };

export function createMemoryCounterStore(): CounterStore & { peek(key: string): number } {
  const m = new Map<string, number>();
  return {
    async reserve(key, amount, cap) {
      const cur = m.get(key) ?? 0;
      if (cur + amount > cap) return { allowed: false, total: cur };
      m.set(key, cur + amount);
      return { allowed: true, total: cur + amount };
    },
    async release(key, amount) {
      m.set(key, Math.max(0, (m.get(key) ?? 0) - Math.max(0, amount)));
    },
    peek: (key) => m.get(key) ?? 0,
  };
}

export async function releaseAll(store: CounterStore, held: Held[]): Promise<void> {
  for (const h of held) {
    if (!(h.amount > 0)) continue;
    try {
      await store.release(h.key, h.amount);
    } catch (e) {
      console.error("[ai-reserve] release failed (reservation stays counted)", (e as Error).message);
    }
  }
}

export async function reserveAll(store: CounterStore, wants: Want[], opts: { onStoreError?: "closed" | "open" } = {}): Promise<ReserveResult> {
  for (const w of wants) if (!Number.isFinite(w.amount) || w.amount < 0 || !Number.isFinite(w.cap)) return { ok: false, reason: "invalid", key: w.key };
  const held: Held[] = [];
  const totals: Record<string, { total: number; cap: number }> = {};
  for (const w of wants) {
    try {
      const r = await store.reserve(w.key, Math.round(w.amount), Math.round(w.cap), w.expireAtUnix ?? 0);
      if (!r.allowed) {
        await releaseAll(store, held);
        return { ok: false, reason: "limit", key: w.key };
      }
      held.push({ key: w.key, amount: Math.round(w.amount) });
      totals[w.key] = { total: r.total, cap: Math.round(w.cap) };
    } catch (e) {
      await releaseAll(store, held);
      console.error("[ai-reserve] counter store unavailable", (e as Error).message);
      return opts.onStoreError === "open" ? { ok: true, held: [], totals: {}, storeDown: true } : { ok: false, reason: "store_down" };
    }
  }
  return { ok: true, held, totals };
}
