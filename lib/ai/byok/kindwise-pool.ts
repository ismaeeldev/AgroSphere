// Real remaining Kindwise credits of the PLATFORM key (R-25). Endpoint verified live on 2026-11-21: GET /api/v1/usage_info answers
// {"credit_limits":{...},"used":{...},"can_use_credits":{"value":bool},"remaining":{"total":N,...}} and costs no credit. Cached 60 s.
// If the reading cannot be verified (network error, non-200, unexpected shape) the caller must FAIL CLOSED for trial diagnosis.
export interface PoolReading {
  remaining: number;
}
const TTL_MS = 60_000;
let cache: { v: PoolReading; at: number } | null = null;
export function clearKindwisePoolCache(): void {
  cache = null;
}

export function parseUsageInfo(j: unknown): PoolReading | null {
  const o = j as { remaining?: { total?: unknown; day?: unknown; week?: unknown; month?: unknown }; can_use_credits?: { value?: unknown } } | null;
  if (!o || typeof o !== "object") return null;
  if (o.can_use_credits?.value === false) return { remaining: 0 };
  const vals = [o.remaining?.total, o.remaining?.day, o.remaining?.week, o.remaining?.month].filter((v): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0);
  if (!vals.length) return null;
  return { remaining: Math.min(...vals) }; // the tightest configured window is the real headroom
}

export async function getKindwiseRemaining(platformKey: string, fetchImpl: typeof fetch = fetch, now = Date.now()): Promise<PoolReading | null> {
  if (cache && now - cache.at < TTL_MS) return cache.v;
  try {
    const res = await fetchImpl("https://crop.kindwise.com/api/v1/usage_info", { headers: { "Api-Key": platformKey }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const v = parseUsageInfo(await res.json().catch(() => null));
    if (v) cache = { v, at: now };
    return v;
  } catch {
    return null;
  }
}
