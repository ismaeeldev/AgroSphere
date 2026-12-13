import { parseApiError, type ApiError } from "@/lib/api-error";

export type CmsResult<T> = { ok: true; data: T } | { ok: false; error: ApiError & { fields?: Record<string, string> } };

// Module 9.6 - tiny fetch wrapper for the /api/dashboard/settings/* routes. Network failures resolve to a
// retryable error instead of throwing, so every caller shows feedback and never leaves a frozen button.
export async function cmsRequest<T>(url: string, method: "GET" | "PUT" | "POST" | "PATCH", body?: unknown): Promise<CmsResult<T>> {
  try {
    const res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) return { ok: false, error: { ...parseApiError(json), ...(json?.fields ? { fields: json.fields } : {}) } };
    return { ok: true, data: json as T };
  } catch {
    return { ok: false, error: { error: "network_error", message: "Network problem — check your connection and try again.", retryable: true } };
  }
}

/** True when the API refused a save because someone else saved first (409 stale_edit). */
export const isStaleError = (e: { error?: string }) => e.error === "stale_edit";

export function formatPublished(iso: string): string {
  const d = new Date(iso);
  const date = d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  // Newer ICU puts U+202F before AM/PM; the spec format is 'h:mm a' with a plain space.
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).replace(/[  ]/g, " ");
  return `${date} at ${time}`;
}

export const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
