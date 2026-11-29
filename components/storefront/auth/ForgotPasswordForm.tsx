"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, MailCheck } from "lucide-react";
import { toast } from "@/lib/toast";
import { AuthField } from "@/components/auth/AuthField";
import { AuthHeader, StateBadge } from "@/components/auth/AuthCard";
import { CountdownButton } from "@/components/auth/CountdownButton";
import { useShake } from "@/components/auth/useShake";
import { RateLimitNotice, retrySecondsFrom, useRetryCountdown } from "@/components/shared/RateLimitNotice";
import { TOAST_DURATION, rateLimitMessage } from "@/lib/toasts";

export const FORGOT_GENERIC_SUCCESS = "If an account exists for that email, a reset link has been sent. Check your inbox.";
export const FORGOT_RATE_LIMITED = "Too many reset requests. Please wait a few minutes and try again.";
export const FORGOT_FAILED = "We couldn't send the reset link. Check your connection and try again.";

// Forgot-password request (customers on /login and staff arriving from the dashboard sign-in): POSTs to the tenant-scoped
// /api/auth/reset-password/request (account-enumeration safe: the server answers identically whether or not the email exists, and so does this form).
export function ForgotPasswordForm({ signInHref = "/login", endpoint = "/api/auth/reset-password/request" }: { signInHref?: string; endpoint?: string } = {}) {
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const submitting = useRef(false);
  const retry = useRetryCountdown();
  const [cooldown, setCooldown] = useState(0); // seconds until "send again" unlocks on the success view
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);
  const { ref: formRef, shake } = useShake<HTMLFormElement>();

  async function onSubmit(e?: React.FormEvent<HTMLFormElement>) {
    e?.preventDefault();
    if (submitting.current || pending || retry.locked) return;
    submitting.current = true;
    setPending(true);
    setFailed(null);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      if (res.status === 429) {
        const body = await res.json().catch(() => null);
        retry.start(retrySecondsFrom(body, res.headers.get("Retry-After")));
        toast.error(rateLimitMessage(body, FORGOT_RATE_LIMITED, res.headers.get("Retry-After")), { duration: TOAST_DURATION.error });
        shake();
      } else if (res.ok) {
        setSent(true);
        setCooldown(60);
        toast.success(FORGOT_GENERIC_SUCCESS, { duration: TOAST_DURATION.info });
      } else {
        // 400 = malformed email / unresolved tenant: nothing account-specific is revealed by saying so.
        setFailed(FORGOT_FAILED);
        toast.error(FORGOT_FAILED, { duration: TOAST_DURATION.error });
        shake();
      }
    } catch {
      setFailed(FORGOT_FAILED);
      toast.error(FORGOT_FAILED, { duration: TOAST_DURATION.error });
      shake();
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  if (sent) {
    return (
      <div role="status" className="au-rise flex flex-col">
        <StateBadge tone="success">
          <MailCheck className="size-6" strokeWidth={1.5} aria-hidden="true" />
        </StateBadge>
        <div className="mt-5">
          <AuthHeader title="Check your inbox" description={FORGOT_GENERIC_SUCCESS} />
        </div>
        <p className="auth-hint mt-2">The link works once and expires 1 hour after it was sent. Nothing arriving? Check spam, or try a different address.</p>
        <Link href={signInHref} className="auth-btn mt-7">
          <ArrowLeft className="size-4" aria-hidden="true" />
          Back to sign in
        </Link>
        <CountdownButton type="button" variant="ghost" pending={pending} pendingLabel="Sending…" lockedSeconds={Math.max(cooldown, retry.secondsLeft)} onClick={() => onSubmit()} className="mt-3">
          Send the link again
        </CountdownButton>
        <button type="button" onClick={() => setSent(false)} className="auth-link auth-link--muted mt-3 self-center">
          Use a different email
        </button>
      </div>
    );
  }

  return (
    <div className="au-rise">
      <AuthHeader eyebrow="Password help" title="Forgot your password?" description="Enter the email on your account and we'll send you a link to choose a new password." />
      <form ref={formRef} onSubmit={onSubmit} className="mt-8 flex flex-col gap-4" noValidate={false}>
        <AuthField label="Email address" id="forgot-email" name="email" type="email" autoComplete="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
        <RateLimitNotice secondsLeft={retry.secondsLeft} announce="Too many reset requests. Sending is temporarily disabled." />
        {failed && !retry.locked && (
          <p role="alert" className="auth-fielderr">
            {failed}
          </p>
        )}
        <CountdownButton pending={pending} pendingLabel="Sending…" lockedSeconds={retry.secondsLeft} arrow>
          Send reset link
        </CountdownButton>
      </form>
      <div className="mt-4 flex justify-center">
        <Link href={signInHref} className="auth-link auth-link--muted">
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Back to sign in
        </Link>
      </div>
    </div>
  );
}
