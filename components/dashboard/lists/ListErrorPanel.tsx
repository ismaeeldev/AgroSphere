"use client";

import { useState } from "react";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/dashboard/lists/CopyButton";
import { cn } from "@/lib/utils";

// THE list error panel for every dashboard list/table page. Copy is keyed off the CLASS of failure, never the raw server
// message, stack text or code. Tokens only (text-destructive icon on a card surface), role="alert", 44px actions.
export type ListErrorKind = "offline" | "session" | "forbidden" | "notfound" | "rate" | "server" | "generic";

export interface ListErrorInfo { kind: ListErrorKind; retryAfterSeconds?: number; requestId?: string }

const SESSION_CODES = new Set(["session_expired", "unauthorized", "unauthenticated", "wrong_tenant"]);
const FORBIDDEN_CODES = new Set(["insufficient_permission", "forbidden", "plan_upgrade_required", "plan_required"]);

function kindFromStatus(s: number): ListErrorKind | null {
  if (s === 401) return "session";
  if (s === 403) return "forbidden";
  if (s === 404) return "notfound";
  if (s === 429) return "rate";
  if (s >= 500) return "server";
  return null;
}

/** Pure: classify whatever a list client caught (ApiError object, Response status, Error, string, boolean). */
export function classifyListError(error: unknown, status?: number): ListErrorInfo {
  const info: ListErrorInfo = { kind: "generic" };
  if (typeof status === "number") info.kind = kindFromStatus(status) ?? "generic";
  if (typeof error === "number") info.kind = kindFromStatus(error) ?? "generic";
  if (typeof navigator !== "undefined" && navigator.onLine === false) info.kind = "offline";
  if (typeof error === "string") {
    if (/network|offline|connection|failed to fetch/i.test(error)) info.kind = "offline";
    else if (/expired|sign in|unauthori[sz]ed/i.test(error)) info.kind = "session";
    else if (/permission|forbidden/i.test(error)) info.kind = "forbidden";
    else if (/too many|rate/i.test(error)) info.kind = "rate";
  } else if (error instanceof TypeError) {
    info.kind = "offline";
  } else if (error && typeof error === "object") {
    const e = error as { error?: unknown; status?: unknown; retryAfterSeconds?: unknown; requestId?: unknown };
    if (typeof e.status === "number") info.kind = kindFromStatus(e.status) ?? info.kind;
    if (typeof e.error === "string") {
      if (SESSION_CODES.has(e.error)) info.kind = "session";
      else if (FORBIDDEN_CODES.has(e.error)) info.kind = "forbidden";
      else if (e.error === "not_found") info.kind = "notfound";
      else if (e.error === "internal_error") info.kind = "server";
    }
    if (typeof e.retryAfterSeconds === "number" && e.retryAfterSeconds > 0) {
      info.kind = "rate";
      info.retryAfterSeconds = Math.ceil(e.retryAfterSeconds);
    }
    if (typeof e.requestId === "string" && /^[\w-]{6,64}$/.test(e.requestId)) info.requestId = e.requestId;
  }
  return info;
}

export function listErrorCopy(info: ListErrorInfo, noun: string): { title: string; body: string } {
  const n = noun.toLowerCase();
  switch (info.kind) {
    case "offline": return { title: "You appear to be offline", body: `We could not reach the server to load your ${n}. Check your connection and try again.` };
    case "session": return { title: "Your session has expired", body: "For your security you were signed out. Sign in again and you will come right back here." };
    case "forbidden": return { title: "You do not have access to this", body: `Your role does not include ${n}. Ask the store owner if you need access.` };
    case "notfound": return { title: `We could not find those ${n}`, body: "They may have been moved or deleted. Try again, or go back to the dashboard." };
    case "rate": return { title: "Too many requests", body: info.retryAfterSeconds ? `Please wait about ${info.retryAfterSeconds} second${info.retryAfterSeconds === 1 ? "" : "s"}, then try again.` : "Please wait a moment, then try again." };
    case "server": return { title: "Something went wrong on our side", body: `We could not load your ${n} just now. Your data is safe. Try again in a moment.` };
    default: return { title: `We could not load your ${n}`, body: "Something went wrong. Your data is safe. Try again in a moment." };
  }
}

export function ListErrorPanel({
  error,
  status,
  noun = "items",
  onRetry,
  retrying,
  loginHref = "/dashboard/login",
  className,
}: {
  error?: unknown;
  status?: number;
  /** Plural noun for the copy, e.g. "orders". */
  noun?: string;
  onRetry?: () => void | Promise<unknown>;
  /** Controlled loading state; when omitted the panel tracks a returned promise itself. */
  retrying?: boolean;
  loginHref?: string;
  className?: string;
}) {
  const [busy, setBusy] = useState(false);
  const info = classifyListError(error, status);
  const { title, body } = listErrorCopy(info, noun);
  const loading = retrying ?? busy;
  async function retry() {
    if (!onRetry) return;
    setBusy(true);
    try { await onRetry(); } finally { setBusy(false); }
  }
  return (
    <div role="alert" data-list-error={info.kind} className={cn("flex flex-col items-start gap-3 rounded-lg border border-destructive/30 bg-card p-4 sm:flex-row sm:items-center sm:gap-4", className)}>
      <TriangleAlert className="size-5 shrink-0 text-destructive" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-foreground">{title}</p>
        <p className="mt-0.5 text-sm text-muted-foreground">{body}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {info.kind === "session" && (
          <a href={loginHref} className="inline-flex min-h-11 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground outline-none hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">Sign in again</a>
        )}
        {onRetry && info.kind !== "forbidden" && (
          <Button type="button" variant="outline" className="min-h-11" loading={loading} onClick={() => void retry()}>Try again</Button>
        )}
        {info.requestId && <CopyButton value={info.requestId} label="Copy details" />}
      </div>
    </div>
  );
}
