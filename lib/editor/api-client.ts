// Module 17.9 / 17.11: tiny same-origin JSON client used by the editor panels, plus the PURE classifiers that turn a response into a state the UI can show.
// `fetchImpl` is injectable so the logic is unit-tested without a server. No React, no DOM.
export interface ApiResult<T = unknown> { ok: boolean; status: number; body: T | null }
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export async function api<T = unknown>(method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, body?: unknown, opts: { idempotencyKey?: string; fetchImpl?: FetchLike } = {}): Promise<ApiResult<T>> {
  const f: FetchLike = opts.fetchImpl ?? ((i, init) => fetch(i, init));
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (opts.idempotencyKey) headers["idempotency-key"] = opts.idempotencyKey;
  try {
    const res = await f(url, { method, credentials: "same-origin", headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    const json = (await res.json().catch(() => null)) as T | null;
    return { ok: res.ok, status: res.status, body: json };
  } catch {
    return { ok: false, status: 0, body: null };
  }
}

export const errorCode = (r: ApiResult): string | null => {
  const b = r.body as { error?: string | { code?: string } } | null;
  const e = b?.error;
  return typeof e === "string" ? e : (e?.code ?? null);
};

export const newIdempotencyKey = (): string => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`);
