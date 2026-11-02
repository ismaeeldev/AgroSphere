"use client";

import { useEffect, useState } from "react";

// Module 5.4 — the non-dismissible, security-relevant in-session banner (SRS 2.2.2a). Rendered
// from the Dashboard's own root layout (not per-page), so it's genuinely impossible for any
// Dashboard page to render without it during an active impersonation session.
//
// The countdown is derived EVERY tick from `expiresAt` (the server-issued, absolute timestamp)
// minus `Date.now()` — never a client-side counter that decrements independently of the server
// value. This is what makes backgrounding the tab for 2+ minutes and foregrounding it jump
// immediately to the correct remaining time, rather than resuming from a frozen/drifted value.
export function ImpersonationBanner({
  tenantName,
  expiresAt,
}: {
  tenantName: string;
  expiresAt: string; // ISO timestamp, from session.user — see where this is rendered
}) {
  const expiresAtMs = new Date(expiresAt).getTime();
  const [remainingMs, setRemainingMs] = useState(() => expiresAtMs - Date.now());
  const [ending, setEnding] = useState(false);

  useEffect(() => {
    const tick = () => setRemainingMs(expiresAtMs - Date.now());
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [expiresAtMs]);

  useEffect(() => {
    if (remainingMs > 0) return;
    // Server-side token expiry (Session.expires) is the real enforcement — this is the
    // client-side half of that, so a stale client can't visually pretend the session is still
    // live. requireSession's next real request would reject it regardless of what this does.
    window.location.href = "/dashboard/login?impersonation=expired";
  }, [remainingMs]);

  async function handleEndSession() {
    // Optimistic UI per the UI System Reference — redirect immediately, don't wait for the
    // round trip to visually confirm.
    setEnding(true);
    fetch("/api/impersonation-end", { method: "POST" }).catch(() => {});
    window.location.href = "/super-admin/tenants";
  }

  const clamped = Math.max(0, remainingMs);
  const totalSeconds = Math.floor(clamped / 1000);
  const mm = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
  const ss = String(totalSeconds % 60).padStart(2, "0");

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-0 inset-x-0 z-[100] flex items-center justify-center gap-3 bg-warning px-4 py-2 text-sm font-medium text-warning-foreground"
    >
      <span>
        Viewing as {tenantName} (read-only) — {mm}:{ss} remaining
      </span>
      <button
        type="button"
        onClick={handleEndSession}
        disabled={ending}
        className="rounded-md border border-current px-2 py-0.5 text-sm font-semibold underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
      >
        End Session
      </button>
    </div>
  );
}
