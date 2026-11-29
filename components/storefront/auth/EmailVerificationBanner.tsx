"use client";

import { useState } from "react";
import { MailWarning, X, Loader2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { TOAST_DURATION } from "@/lib/toasts";
import { Alert,AlertDescription } from "@/components/ui/alert";
import { Container } from "@/components/shared/Container";
import { VERIFY_BANNER_DISMISS_COOKIE } from "@/lib/storefront/verify-banner";

// Module 7.5 (SRS 4.1) — the persistent, dismissible "verify your email" banner. Rendered by the
// Storefront layout (via ClientLayoutWrapper's `banner` slot, at the top of <main>, below the
// fixed navbar) for a signed-in customer whose User.emailVerified is null.
//
// Persistence: it is server-rendered on EVERY Storefront page until either (a) the account becomes
// verified (the layout stops rendering it) or (b) it is dismissed. Dismissal writes a SESSION
// cookie (no Expires/Max-Age → the browser drops it when it closes) whose value carries the user id
// and a timestamp; the layout additionally ignores it after 24h (lib/storefront/verify-banner.ts) —
// so a dismissal lasts for the current browser session only and the reminder returns next session
// while the account is still unverified. A cookie (not sessionStorage) so all tabs share it and the
// server can omit the banner with no flash on the next navigation.

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 rounded-sm";

export function EmailVerificationBanner({ userId, demo = false }: { userId: string; demo?: boolean }) {
  const [hidden, setHidden] = useState(false);
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  if (hidden) return null;

  function dismiss() {
    document.cookie = `${VERIFY_BANNER_DISMISS_COOKIE}=${encodeURIComponent(`${userId}:${Date.now()}`)}; path=/; samesite=lax`;
    setHidden(true);
  }

  // Demo store only (the server refuses it anywhere else): its mail never reaches a visitor, so let them skip the step.
  async function bypass() {
    setSending(true);
    setStatus(null);
    try {
      const res = await fetch("/api/customer/verify-email/demo-bypass", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      if (res.ok) {
        toast.success("Email verified (demo shortcut).", { duration: TOAST_DURATION.success });
        window.location.reload();
        return;
      }
      const body = await res.json().catch(() => null);
      const text = body?.message ?? "We couldn't verify the account. Please try again.";
      setStatus({ tone: "error", text });
      toast.error(text, { duration: TOAST_DURATION.error });
    } catch {
      setStatus({ tone: "error", text: "Check your connection and try again." });
    } finally {
      setSending(false);
    }
  }

  async function resend() {
    setSending(true);
    setStatus(null);
    try {
      const res = await fetch("/api/customer/verify-email/resend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const body = await res.json().catch(() => null);
      if (res.ok) {
        const text = body?.message ?? "We've sent you a new verification link.";
        setStatus({ tone: "ok", text });
        toast.success(text, { duration: TOAST_DURATION.success });
        if (body?.alreadyVerified) window.location.reload();
      } else {
        const text = body?.message ?? "We couldn't send the email. Please try again.";
        setStatus({ tone: "error", text });
        toast.error(text, { duration: TOAST_DURATION.error });
      }
    } catch {
      const text = "We couldn't send the email. Check your connection and try again.";
      setStatus({ tone: "error", text });
      toast.error(text, { duration: TOAST_DURATION.error });
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="pt-[calc(var(--offline-banner-offset,0px)+5.75rem)] -mb-[5rem] relative z-40">
      <Container>
        <Alert variant="warning" role="status" className="pr-12">
          <MailWarning aria-hidden="true" />
          <AlertDescription className="text-foreground">
            <p>Verify your email to receive order updates and enable password recovery.</p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {demo && (
                <button
                  type="button"
                  onClick={bypass}
                  disabled={sending}
                  data-testid="demo-verify-bypass"
                  className={`inline-flex min-h-8 items-center gap-1.5 rounded-full bg-primary px-3 py-1 text-xs font-bold text-primary-foreground transition-[transform,opacity] duration-200 hover:opacity-90 active:scale-95 disabled:opacity-60 motion-reduce:transition-none ${FOCUS_RING}`}
                >
                  Skip verification (demo only)
                </button>
              )}
              <button
                type="button"
                onClick={resend}
                disabled={sending}
                className={`inline-flex items-center gap-1.5 font-semibold underline underline-offset-4 hover:no-underline disabled:opacity-60 ${FOCUS_RING}`}
              >
                {sending && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
                {sending ? "Sending…" : "Resend verification email"}
              </button>
              <span aria-live="polite" className={status?.tone === "error" ? "text-destructive" : undefined}>
                {status?.text}
              </span>
            </div>
          </AlertDescription>
          <button
            type="button"
            onClick={dismiss}
            aria-label="Dismiss email verification reminder"
            className={`absolute right-2.5 top-2.5 inline-flex size-8 max-md:min-h-11 max-md:min-w-11 items-center justify-center text-foreground hover:bg-warning/20 ${FOCUS_RING}`}
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </Alert>
      </Container>
    </div>
  );
}
