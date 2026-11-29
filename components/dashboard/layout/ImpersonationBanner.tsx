"use client";

import { useEffect, useRef, useState } from "react";
import { ShieldAlert } from "lucide-react";
import { toast } from "@/lib/toast";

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
  expiresAt, // ISO timestamp, from the Session row — see where this is rendered
  adminUrl, // absolute URL of the platform console (admin host), where "End Session" returns to
}: {
  tenantName: string;
  expiresAt: string;
  adminUrl: string;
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

  // Any mutation the server rejects as read-only (guard code read_only_impersonation) surfaces ONE clear message, whichever
  // component issued the request, so a blocked save never looks like a silent failure.
  useEffect(() => {
    const original = window.fetch;
    window.fetch = async (...args: Parameters<typeof fetch>) => {
      const res = await original(...args);
      if (res.status === 403) {
        res.clone().json().then((b: { error?: string } | null) => {
          if (b?.error === "read_only_impersonation") toast.info("This support session is read-only, so that change was not saved.", { id: "impersonation-read-only" });
        }).catch(() => undefined);
      }
      return res;
    };
    return () => { if (window.fetch !== original) window.fetch = original; };
  }, []);

  // Publish the banner's real height (it wraps to ~60px on phones) so the layout can offset the sticky chrome.
  const barRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = barRef.current;
    if (!el) return;
    const apply = () => document.documentElement.style.setProperty("--imp-banner-h", `${el.offsetHeight}px`);
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => {
      ro.disconnect();
      document.documentElement.style.removeProperty("--imp-banner-h");
    };
  }, []);

  useEffect(() => {
    if (remainingMs > 0) return;
    // Server-side token expiry (Session.expires) is the real enforcement — this is the
    // client-side half of that, so a stale client can't visually pretend the session is still
    // live. requireSession's next real request would reject it regardless of what this does.
    window.location.href = "/dashboard/login?impersonation=expired";
  }, [remainingMs]);

  async function handleEndSession() {
    if (ending) return;
    setEnding(true);
    // Wait for the server to delete the Session row: navigating away immediately used to abort this request, so the
    // impersonation cookie stayed valid until it expired. Then return to the ADMIN host (a relative path stayed on the tenant host).
    try {
      await fetch("/api/impersonation-end", { method: "POST" });
    } catch {
      toast.error("Could not confirm the session ended; it will still expire on its own.");
      /* the session still expires on its own; leave the tenant view regardless */
    }
    window.location.href = adminUrl;
  }

  const clamped = Math.max(0, remainingMs);
  const totalSeconds = Math.floor(clamped / 1000);
  const mm = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
  const ss = String(totalSeconds % 60).padStart(2, "0");

  return (
    <div
      ref={barRef}
      role="status"
      aria-live="polite"
      className="fixed top-0 inset-x-0 z-[100] flex items-center gap-3 border-b border-warning-foreground/20 bg-warning px-4 py-2 text-sm font-medium text-warning-foreground sm:justify-center"
    >
      <ShieldAlert className="size-5 shrink-0 sm:size-4" strokeWidth={1.8} aria-hidden="true" />
      {/* One line on wide screens; on phones the name and the countdown stack so nothing wraps mid-phrase or squeezes the pill. */}
      <div className="flex min-w-0 flex-1 flex-col leading-snug sm:flex-none sm:flex-row sm:gap-1.5">
        <span className="truncate sm:max-w-[40rem]" title={tenantName}>{`Viewing as ${tenantName} (read-only)`}</span>
        <span className="shrink-0 tabular-nums">
          <span aria-hidden="true" className="hidden sm:inline">— </span>
          {mm}:{ss} remaining
        </span>
      </div>
      <button
        type="button"
        onClick={handleEndSession}
        disabled={ending}
        className="inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-full border border-current px-4 text-sm font-semibold transition-[background-color,transform] duration-150 active:scale-[0.97] motion-reduce:transition-none hover:bg-warning-foreground/10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-60 sm:min-h-9"
      >
        End Session
      </button>
    </div>
  );
}
