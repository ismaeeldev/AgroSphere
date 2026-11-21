"use client";

// Super Admin sign-in (the real cookie-based platform-auth system: app/api/platform-auth/credentials-login/route.ts). Two steps on one
// screen: credentials, then (when the account has an authenticator enrolled) the 6-digit TOTP code. The control-centre frame comes from
// login/layout.tsx (ConsoleShell); this page keeps the security behaviour untouched: same endpoint, same payload, hard navigation after
// login, validated returnTo, the 429 countdown and the invalid-code message.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { AuthField } from "@/components/auth/AuthField";
import { AuthHeader } from "@/components/auth/AuthCard";
import { AuthNotice } from "@/components/auth/AuthNotice";
import { CountdownButton } from "@/components/auth/CountdownButton";
import { OtpInput, type OtpInputHandle } from "@/components/auth/OtpInput";
import { PasswordInput } from "@/components/auth/PasswordInput";
import { useShake } from "@/components/auth/useShake";
import { Input } from "@/components/ui/input";
import { RateLimitNotice, retrySecondsFrom, useRetryCountdown } from "@/components/shared/RateLimitNotice";
import { safePlatformReturnTo } from "@/lib/post-login-redirect";

export default function SuperAdminLoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [totp, setTotp] = useState("");
  const [needsCode, setNeedsCode] = useState(false);
  const [useRecovery, setUseRecovery] = useState(false); // DEC-2: sign in with a single-use recovery code instead of the authenticator code
  const codeReady = useRecovery ? totp.replace(/[\s-]/g, "").length === 10 : totp.length === 6;
  const [codeErrors, setCodeErrors] = useState(0);
  const otpRef = useRef<OtpInputHandle>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const retry = useRetryCountdown();
  const { ref: formRef, shake } = useShake<HTMLFormElement>();
  const [resetNotice, setResetNotice] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads window.location after mount (hydration-safe)
    if (new URLSearchParams(window.location.search).get("notice") === "password_reset") setResetNotice(true);
  }, []);

  async function attempt(code?: string) {
    if (retry.locked || submitting || done) return;
    setSubmitting(true);
    setError(null);
    // A hung request must never leave the button stuck on "Verifying…".
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30_000);
    let succeeded = false;
    try {
      const sendCode = needsCode ? (code ?? totp) : "";
      const res = await fetch("/api/platform-auth/credentials-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, ...(needsCode && sendCode ? { totp: sendCode } : {}) }),
        signal: ctrl.signal,
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        if (res.status === 429) {
          retry.start(retrySecondsFrom(body, res.headers.get("Retry-After")));
          // Credentials step: never keep a rejected password. Code step: the password is already accepted and only held in memory for the retry.
          if (!needsCode) setPassword("");
          setTotp("");
          shake();
          return;
        }
        if (body?.mfaRequired) {
          // Password accepted; this account has an authenticator enrolled - ask for the code (keep the password in memory).
          const wrongCode = body?.error === "invalid_code";
          setNeedsCode(true);
          setTotp("");
          setError(wrongCode ? (body.message ?? "That code didn't work. Try again.") : null);
          if (wrongCode) {
            setCodeErrors((n) => n + 1);
            shake();
          }
          setTimeout(() => otpRef.current?.focus(), 0);
          return;
        }
        setError(body?.message ?? body?.error ?? "Invalid credentials.");
        // Never leave a rejected password in the field, and put the cursor back where the retry happens.
        setPassword("");
        passwordRef.current?.focus();
        shake();
        return;
      }
      // CRITICAL (Module 5.1 live MFA-gate verification — do not "fix" this back to router.push):
      // router.push()+refresh() raced the App Router navigation, and router.push() alone served a cached /super-admin render from a
      // DIFFERENT session (a never-enrolled account reached the console without the MFA gate). A hard, full-page navigation always hits the
      // server fresh. A validated ?returnTo= (console pages only, see safePlatformReturnTo) restores the page the expired session came from.
      succeeded = true;
      setDone(true);
      window.location.href = safePlatformReturnTo(new URLSearchParams(window.location.search).get("returnTo")) ?? "/super-admin";
    } catch (err) {
      setError(err instanceof DOMException && err.name === "AbortError" ? "The server took too long to respond. Please try again." : "Something went wrong. Please try again.");
      shake();
    } finally {
      clearTimeout(timer);
      if (!succeeded) setSubmitting(false);
    }
  }

  function backToCredentials() {
    setNeedsCode(false);
    setTotp("");
    setPassword("");
    setError(null);
    setTimeout(() => passwordRef.current?.focus(), 0);
  }

  const pending = submitting && !done;

  return needsCode ? (
    <div className="au-rise">
      <AuthHeader eyebrow={<><ShieldCheck className="size-3.5" strokeWidth={1.8} aria-hidden="true" />Step 2 of 2</>} title="Enter your authenticator code" description="Open your authenticator app and type the 6-digit code for AgroSphere." />
      <form
        ref={formRef}
        className="mt-8 flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (codeReady) void attempt(totp);
        }}
      >
        <p className="auth-mono -mb-1 truncate" title={email}>
          Signing in as <span className="text-foreground">{email}</span>
        </p>
        {useRecovery ? (
          <div className="flex flex-col gap-2">
            <label htmlFor="recovery-code" className="auth-mono">Recovery code</label>
            <Input id="recovery-code" value={totp} onChange={(e) => { setTotp(e.target.value.slice(0, 14)); if (error) setError(null); }} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="xxxxx-xxxxx" disabled={retry.locked || done} autoFocus />
          </div>
        ) : (
        <OtpInput ref={otpRef} label="Authenticator code" value={totp} onChange={(v) => { setTotp(v); if (error) setError(null); }} onComplete={(c) => void attempt(c)} pending={pending} disabled={retry.locked || done} invalid={!!error} errorTick={codeErrors} autoFocus />
        )}
        <button type="button" onClick={() => { setUseRecovery((v) => !v); setTotp(""); setError(null); }} disabled={pending || done} className="auth-link auth-link--muted self-start">{useRecovery ? "Use my authenticator app instead" : "Lost your phone? Use a recovery code"}</button>
        <RateLimitNotice secondsLeft={retry.secondsLeft} announce="Too many sign-in attempts. Sign in is temporarily disabled." />
        <div className="auth-slot" data-open={error && !retry.locked ? "true" : "false"}>
          <div>{error && !retry.locked && <AuthNotice tone="error">{error}</AuthNotice>}</div>
        </div>
        <CountdownButton pending={pending} done={done} doneLabel="Verified" pendingLabel="Verifying…" lockedSeconds={retry.secondsLeft} disabled={!codeReady} arrow>
          Verify and continue
        </CountdownButton>
        <button type="button" onClick={backToCredentials} disabled={pending || done} className="auth-link auth-link--muted self-center">
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Use a different account
        </button>
      </form>
    </div>
  ) : (
    <div className="au-rise">
      <AuthHeader eyebrow="Platform console" title="Sign in to the control plane" description="Platform staff only. Every sign-in is confirmed with a one-time code." />
      {resetNotice && (
        <AuthNotice tone="success" className="mt-6">
          Your password was changed. Sign in with your new password.
        </AuthNotice>
      )}
      <form
        ref={formRef}
        className="mt-8 flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void attempt();
        }}
      >
        <AuthField label="Account email" id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus required autoComplete="username" />
        <PasswordInput label="Password" id="password" ref={passwordRef} value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
        <div className="-mt-1 flex justify-end">
          <Link href="/super-admin/forgot-password" className="auth-link">
            Forgot password?
          </Link>
        </div>
        <RateLimitNotice secondsLeft={retry.secondsLeft} announce="Too many sign-in attempts. Sign in is temporarily disabled." />
        <div className="auth-slot" data-open={error && !retry.locked ? "true" : "false"}>
          <div>{error && !retry.locked && <AuthNotice tone="error">{error}</AuthNotice>}</div>
        </div>
        <CountdownButton pending={pending} done={done} doneLabel="Signed in" pendingLabel="Verifying credentials…" lockedSeconds={retry.secondsLeft} arrow>
          Continue
        </CountdownButton>
      </form>
    </div>
  );
}
