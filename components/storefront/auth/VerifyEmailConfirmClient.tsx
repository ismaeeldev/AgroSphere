"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2, MailX } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { cn } from "@/lib/utils";

// Module 7.5 — /verify-email/confirm's states: checking (spinner) → success (continue shopping) or
// error (invalid / expired / already used) WITH a working "Resend verification email" action —
// never a dead end. Signed-in: resend targets the session's account. Signed-out (link opened on
// another device): the farmer types their email; the endpoint answers identically either way.

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const BUTTON =
  "inline-flex h-11 items-center justify-center gap-2 rounded-lg px-6 text-sm font-medium whitespace-nowrap transition-colors disabled:opacity-60";
const PRIMARY = "text-primary-foreground bg-[color:var(--primary)] hover:bg-[color:var(--primary)]/90";

type State =
  | { kind: "checking" }
  | { kind: "success"; purpose: "signup_verification" | "email_change"; newEmail?: string }
  | { kind: "error"; reason: "invalid" | "expired" | "used" | "taken" | "network"; message: string };

export function VerifyEmailConfirmClient({ token }: { token: string }) {
  const { user } = useAuth();
  const [state, setState] = useState<State>(
    token ? { kind: "checking" } : { kind: "error", reason: "invalid", message: "This verification link is incomplete." }
  );
  const started = useRef(false);

  useEffect(() => {
    if (!token || started.current) return; // StrictMode double-effect: the token is single-use
    started.current = true;
    (async () => {
      try {
        const res = await fetch("/api/customer/verify-email/confirm", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        });
        const body = await res.json().catch(() => null);
        if (res.ok)
          setState({ kind: "success", purpose: body?.purpose === "email_change" ? "email_change" : "signup_verification", newEmail: body?.newEmail });
        else
          setState({
            kind: "error",
            reason: body?.reason ?? "invalid",
            message: body?.message ?? "This verification link isn't valid.",
          });
      } catch {
        setState({ kind: "error", reason: "network", message: "We couldn't reach the store. Check your connection and reload this page." });
      }
    })();
  }, [token]);

  return (
    <section className="min-h-[70vh] flex items-center justify-center px-4 pt-28 pb-20">
      <div className="max-w-md w-full text-center space-y-5" aria-live="polite">
        {state.kind === "checking" && (
          <>
            <Loader2 className="h-12 w-12 mx-auto animate-spin text-muted-foreground" aria-hidden="true" />
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Verifying your email…</h1>
          </>
        )}

        {state.kind === "success" && state.purpose === "email_change" && (
          <>
            <CheckCircle2 className="h-12 w-12 mx-auto text-[color:var(--primary)]" aria-hidden="true" />
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Email updated</h1>
            <p className="text-muted-foreground">
              Your email has been updated to {state.newEmail}. You can now log in with your new address.
            </p>
            <div className="flex justify-center pt-2">
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a href="/profile" className={cn(BUTTON, PRIMARY, FOCUS_RING)}>
                Back to my profile
              </a>
            </div>
          </>
        )}

        {state.kind === "success" && state.purpose === "signup_verification" && (
          <>
            <CheckCircle2 className="h-12 w-12 mx-auto text-[color:var(--primary)]" aria-hidden="true" />
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Your email is verified</h1>
            <p className="text-muted-foreground">
              You&apos;ll now receive order updates, and you can recover your password if you ever forget it.
            </p>
            <div className="flex justify-center pt-2">
              {/* Plain <a>: a full load re-renders the layout so the verification banner is gone everywhere. */}
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a href="/" className={cn(BUTTON, PRIMARY, FOCUS_RING)}>
                Continue shopping
              </a>
            </div>
          </>
        )}

        {state.kind === "error" && (
          <>
            <MailX className="h-12 w-12 mx-auto text-muted-foreground" aria-hidden="true" />
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              {state.reason === "expired"
                ? "This link has expired"
                : state.reason === "used"
                  ? "This link was already used"
                  : "We couldn't verify this link"}
            </h1>
            <p className="text-muted-foreground">
              {state.message}{" "}
              {state.reason === "used"
                ? "If you've already verified, you're all set — otherwise request a new link below."
                : "Request a new link below."}
            </p>
            <ResendVerification signedInEmail={user?.email ?? null} />
            <p className="text-sm">
              <Link href="/" className={cn("text-muted-foreground underline underline-offset-4 hover:text-foreground rounded-sm", FOCUS_RING)}>
                Back to store home
              </Link>
            </p>
          </>
        )}
      </div>
    </section>
  );
}

function ResendVerification({ signedInEmail }: { signedInEmail: string | null }) {
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    setResult(null);
    try {
      const res = await fetch("/api/customer/verify-email/resend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(signedInEmail ? {} : { email }),
      });
      const body = await res.json().catch(() => null);
      setResult({ ok: res.ok, text: body?.message ?? (res.ok ? "Sent." : "We couldn't send the email. Please try again.") });
    } catch {
      setResult({ ok: false, text: "We couldn't send the email. Check your connection and try again." });
    } finally {
      setSending(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col items-stretch gap-3 pt-2 text-left">
      {!signedInEmail && (
        <div className="space-y-1.5">
          <label htmlFor="resend-email" className="text-sm font-medium text-foreground">
            Your email address
          </label>
          <input
            id="resend-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className={cn("h-11 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground", FOCUS_RING)}
          />
        </div>
      )}
      <button type="submit" disabled={sending} className={cn(BUTTON, PRIMARY, FOCUS_RING)}>
        {sending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
        {sending ? "Sending…" : "Resend verification email"}
      </button>
      {result && (
        <p role="status" className={cn("text-sm text-center", result.ok ? "text-muted-foreground" : "text-destructive")}>
          {result.text}
        </p>
      )}
    </form>
  );
}
