import { toast } from "@/lib/toast";
import { stepUpFetch } from "@/components/platform/step-up";
import { platformLoginUrl } from "@/lib/post-login-redirect";
import { TOAST_DURATION } from "@/lib/toasts";

// Module 13.3 - tiny fetch helper shared by the settings clients. Returns the project's standard error shape's message on failure.
export const SESSION_EXPIRED_MESSAGE = "Your session expired. Sign in again to continue.";
export const NETWORK_ERROR_MESSAGE = "Network error. Check your connection and try again.";

// A 401 from any platform API means the staff session is gone: say so once and send the user to the platform login.
export function handleSessionExpired(status: number): boolean {
  if (status !== 401) return false;
  toast.error(SESSION_EXPIRED_MESSAGE, { id: "platform-session-expired", duration: TOAST_DURATION.error });
  if (typeof window !== "undefined") setTimeout(() => window.location.assign(platformLoginUrl(window.location.pathname)), 1200); // sign-in returns to this console page
  return true;
}

export async function api<T = Record<string, unknown>>(url: string, method: string, body?: unknown): Promise<{ ok: true; data: T } | { ok: false; message: string; status?: number }> {
  try {
    const res = await stepUpFetch(url, { method, headers: body === undefined ? undefined : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store" });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      if (handleSessionExpired(res.status)) return { ok: false, message: SESSION_EXPIRED_MESSAGE, status: 401 };
      return { ok: false, message: typeof data.message === "string" ? data.message : "Something went wrong. Try again.", status: res.status };
    }
    return { ok: true, data: data as T };
  } catch {
    return { ok: false, message: NETWORK_ERROR_MESSAGE };
  }
}
export const fmtDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "Date unavailable" : d.toLocaleString("en-GB", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" }) + " UTC";
};
// Error toast for a failed api() result; a 401 already raised the session-expired toast, so it is not repeated.
export function failToast(r: { message: string; status?: number }) {
  if (r.status !== 401) toast.error(r.message, { duration: TOAST_DURATION.error });
}
