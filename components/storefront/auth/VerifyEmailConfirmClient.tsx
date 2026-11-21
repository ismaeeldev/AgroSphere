"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2, MailX } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { AuthField } from "@/components/auth/AuthField";
import { AuthHeader, StateBadge } from "@/components/auth/AuthCard";
import { AuthNotice } from "@/components/auth/AuthNotice";
import { CountdownButton } from "@/components/auth/CountdownButton";
import { retrySecondsFrom, useRetryCountdown } from "@/components/shared/RateLimitNotice";

// Module 7.5 — /verify-email/confirm's states: checking (spinner) → success (continue shopping) or
// error (invalid / expired / already used) WITH a working "Resend verification email" action —
// never a dead end. Signed-in: resend targets the session's account. Signed-out (link opened on
// another device): the farmer types their email; the endpoint answers identically either way.
// SF2: framed by verify-email/confirm/layout.tsx (shared split-screen auth shell, docs/AUTH-DESIGN-SYSTEM.md).

type State =
  | { kind: "checking" }
  | { kind: "success"; purpose: "signup_verification" | "email_change"; newEmail?: string; credentialsReset?: boolean }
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
        if (res.ok) {
          const purpose = body?.purpose === "email_change" ? "email_change" : "signup_verification";
          setState({ kind: "success", purpose, newEmail: body?.newEmail, credentialsReset: body?.credentialsReset === true });
        } else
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
    <div className="au-rise flex flex-col" aria-live="polite">
      {state.kind === "checking" && (
        <>
          <StateBadge tone="neutral">
            <Loader2 className="au-spinner size-6" aria-hidden="true" />
          </StateBadge>
          <div className="mt-5">
            <AuthHeader title="Verifying your email…" description="This takes a moment." />
          </div>
        </>
      )}

      {state.kind === "success" && (
        <>
          <StateBadge tone="success">
            <CheckCircle2 className="size-6" strokeWidth={1.5} aria-hidden="true" />
          </StateBadge>
          <div className="mt-5">
            <AuthHeader
              title={state.purpose === "email_change" ? "Email updated" : "Your email is verified"}
              description={
                state.purpose === "email_change"
                  ? `Your email has been updated to ${state.newEmail}. You can now sign in with your new address.`
                  : state.credentialsReset
                    ? "You will now receive order updates. For your security, sign-in was reset: use Forgot password on the sign-in page to choose a password."
                    : "You will now receive order updates, and you can recover your password if you ever forget it."
              }
            />
          </div>
          {/* Plain <a>: a full load re-renders the layout so the verification banner is gone everywhere. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href={state.purpose === "email_change" ? "/profile" : "/"} className="auth-btn mt-7">
            {state.purpose === "email_change" ? "Back to my profile" : "Continue shopping"}
          </a>
        </>
      )}

      {state.kind === "error" && (
        <>
          <StateBadge tone="warning">
            <MailX className="size-6" strokeWidth={1.5} aria-hidden="true" />
          </StateBadge>
          <div className="mt-5">
            <AuthHeader
              title={state.reason === "expired" ? "This link has expired" : state.reason === "used" ? "This link was already used" : "We couldn't verify this link"}
              description={
                state.reason === "taken"
                  ? state.message
                  : `${state.message} ${state.reason === "used" ? "If you have already verified, you are all set. Otherwise request a new link below." : "Request a new link below."}`
              }
            />
          </div>
          {state.reason === "taken" ? (
            // An email-change link: resending a SIGNUP verification would not help, so point back to the profile.
            // eslint-disable-next-line @next/next/no-html-link-for-pages
            <a href="/profile" className="auth-btn mt-7">
              Back to my profile
            </a>
          ) : (
            <ResendVerification signedInEmail={user?.email ?? null} />
          )}
          <Link href="/" className="auth-link auth-link--muted mt-3 self-center">
            Back to store home
          </Link>
        </>
      )}
    </div>
  );
}

function ResendVerification({ signedInEmail }: { signedInEmail: string | null }) {
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const retry = useRetryCountdown();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (sending || retry.locked) return;
    setSending(true);
    setResult(null);
    try {
      const res = await fetch("/api/customer/verify-email/resend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(signedInEmail ? {} : { email }),
      });
      const body = await res.json().catch(() => null);
      if (res.status === 429) retry.start(retrySecondsFrom(body, res.headers.get("Retry-After")));
      setResult({ ok: res.ok, text: body?.message ?? (res.ok ? "Sent. Check your inbox." : "We couldn't send the email. Please try again.") });
    } catch {
      setResult({ ok: false, text: "We couldn't send the email. Check your connection and try again." });
    } finally {
      setSending(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-7 flex flex-col gap-4">
      {!signedInEmail && <AuthField label="Your email address" id="resend-email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />}
      <CountdownButton pending={sending} pendingLabel="Sending…" lockedSeconds={retry.secondsLeft}>
        Resend verification email
      </CountdownButton>
      <div className="auth-slot" data-open={result ? "true" : "false"}>
        <div>{result && <AuthNotice tone={result.ok ? "success" : "error"}>{result.text}</AuthNotice>}</div>
      </div>
    </form>
  );
}
