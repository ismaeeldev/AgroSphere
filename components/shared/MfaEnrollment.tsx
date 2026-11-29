"use client";

import { useEffect, useRef, useState } from "react";
import { Check, CheckCircle2, Copy, ShieldCheck } from "lucide-react";
import { AuthHeader, AuthSkeleton, StateBadge } from "@/components/auth/AuthCard";
import { AuthNotice } from "@/components/auth/AuthNotice";
import { CountdownButton } from "@/components/auth/CountdownButton";
import { OtpInput, type OtpInputHandle } from "@/components/auth/OtpInput";
import { PasswordInput } from "@/components/auth/PasswordInput";
import { useShake } from "@/components/auth/useShake";
import { parseApiError, withRetryWait } from "@/lib/api-error";
import { RecoveryCodesPanel } from "@/components/shared/RecoveryCodesPanel";
import { Input } from "@/components/ui/input";
import { RateLimitNotice, retrySecondsFrom, useRetryCountdown } from "@/components/shared/RateLimitNotice";

// Module 6.1 — extracted from Module 5.1's app/(platform)/super-admin/mfa-setup page-inline
// logic (components/platform/mfa/MfaSetupClient.tsx), generalized so BOTH the refactored Super
// Admin page and this module's Dashboard account page / ownership-transfer flow consume one
// implementation. Carries forward 5.1's two already-audited behaviors verbatim:
//   (1) the already-enrolled-revisit branch, requiring password re-auth before regenerating a
//       secret (never silently overwrites an existing TOTP secret)
//   (2) the shared lib/mfa.ts rate limit surfaced via the standard {error, retryable,
//       retryAfterSeconds} shape on a wrong-code submission.
//
// Endpoints are passed in by the consuming page, since the Super Admin and Dashboard surfaces
// use different route prefixes (/api/platform/mfa/* vs /api/dashboard/mfa/*) but identical flow
// logic — this component owns the FLOW, not the transport.
//
// Visuals use the shared auth primitives (components/auth). `variant` only picks the theme scope: "console" inside the Super Admin
// frame, "embedded" (default) inside the tenant dashboard, where the parent page supplies the card around it.

type Phase = "already-enabled" | "reauth" | "enrolling" | "enrolled-success" | "recovery-codes" | "regenerate";

interface EnrollmentData {
  qrDataUrl: string;
  secret: string;
}

export interface MfaEnrollmentProps {
  alreadyEnrolled: boolean;
  endpoints: {
    setup: string; // POST -> { qrDataUrl, secret }
    reauth: string; // POST { password } -> ok / error
    verify: string; // POST { token } -> ok / error (+ recoveryCodes on success, DEC-2)
    recoveryCodes?: string; // POST { token } -> { recoveryCodes }: regenerate the set (DEC-2); omit to hide the action
  };
  onEnrolled?: () => void; // called immediately on success, before the hard navigation below
  /**
   * Hard navigation target after successful enrollment. Deliberately uses window.location.href,
   * NOT router.push() — same router-cache MFA-bypass class of bug fixed in Module 5.1's original
   * page (a client-side push can serve a stale RSC render computed before mfaEnabled flipped
   * server-side). Do not revert this to router.push().
   */
  redirectTo: string;
  /**
   * Default true (the super-admin MFA gate must start at once). The tenant dashboard Account page passes false:
   * generating an enrollment secret is a server-side write, so it must follow an explicit click, not a page view.
   */
  autoStart?: boolean;
  /**
   * Dashboard only (default false, Super Admin unchanged): the reset endpoint also needs the current
   * authenticator code. A successful reset bumps the session version (user is signed out), so the
   * user is sent to `signedOutRedirect` instead of continuing into enrollment.
   */
  requireTotpForReset?: boolean;
  signedOutRedirect?: string;
  /** Theme scope for the shared auth primitives. */
  variant?: "embedded" | "console";
}

export function MfaEnrollment({
  alreadyEnrolled,
  endpoints,
  onEnrolled,
  redirectTo,
  autoStart = true,
  requireTotpForReset = false,
  signedOutRedirect,
  variant = "embedded",
}: MfaEnrollmentProps) {
  const [phase, setPhase] = useState<Phase>(alreadyEnrolled ? "already-enabled" : "enrolling");
  const [waitingForStart, setWaitingForStart] = useState(!alreadyEnrolled && !autoStart);
  const [enrollment, setEnrollment] = useState<EnrollmentData | null>(null);
  const [loadingEnrollment, setLoadingEnrollment] = useState(!alreadyEnrolled && autoStart);
  const [enrollmentLoadError, setEnrollmentLoadError] = useState<string | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);

  useEffect(() => {
    if (!alreadyEnrolled && autoStart) void startEnrollment();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally mount-only
  }, []);

  async function startEnrollment() {
    setWaitingForStart(false);
    setLoadingEnrollment(true);
    setEnrollmentLoadError(null);
    try {
      const res = await fetch(endpoints.setup, { method: "POST" });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      setEnrollment({ qrDataUrl: body.qrDataUrl, secret: body.secret });
      setPhase("enrolling");
    } catch {
      setEnrollmentLoadError("Couldn't generate your enrollment code. Please try again.");
    } finally {
      setLoadingEnrollment(false);
    }
  }

  let body: React.ReactNode;
  if (phase === "already-enabled") {
    body = <AlreadyEnabled onResetRequested={() => setPhase("reauth")} onRegenerate={endpoints.recoveryCodes ? () => setPhase("regenerate") : undefined} />;
  } else if (phase === "regenerate" && endpoints.recoveryCodes) {
    body = <Regenerate endpoint={endpoints.recoveryCodes} onBack={() => setPhase("already-enabled")} onCodes={(c) => { setRecoveryCodes(c); setPhase("recovery-codes"); }} />;
  } else if (phase === "recovery-codes") {
    body = <RecoveryCodesPanel codes={recoveryCodes} onDone={() => { if (alreadyEnrolled) { setRecoveryCodes([]); setPhase("already-enabled"); } else window.location.href = redirectTo; }} />;
  } else if (phase === "reauth") {
    body = (
      <Reauth
        endpoint={endpoints.reauth}
        requireTotp={requireTotpForReset}
        onBack={() => setPhase("already-enabled")}
        onReauthed={() => {
          if (signedOutRedirect) {
            window.location.href = signedOutRedirect;
            return;
          }
          setPhase("enrolling");
          void startEnrollment();
        }}
      />
    );
  } else if (waitingForStart) {
    body = (
      <div className="flex flex-col gap-5">
        <AuthHeader eyebrow={<><ShieldCheck className="size-3.5" strokeWidth={1.8} aria-hidden="true" />Two-factor authentication</>} title="Add a second step to sign-in" description="Use an authenticator app (Google Authenticator, 1Password, Authy). It takes about a minute." />
        <CountdownButton type="button" onClick={() => void startEnrollment()} arrow>
          Set up two-factor authentication
        </CountdownButton>
      </div>
    );
  } else if (loadingEnrollment) {
    body = (
      <div role="status" aria-busy="true" className="flex flex-col items-center gap-4 py-2">
        <span className="sr-only">Generating your enrollment code…</span>
        <AuthSkeleton className="h-4 w-48" />
        <AuthSkeleton className="size-44" />
        <AuthSkeleton className="h-4 w-56" />
        <AuthSkeleton className="h-[3.75rem] w-full" />
      </div>
    );
  } else if (enrollmentLoadError || !enrollment) {
    body = (
      <div className="flex flex-col gap-4">
        <AuthNotice tone="error">{enrollmentLoadError ?? "Something went wrong."}</AuthNotice>
        <CountdownButton type="button" onClick={() => void startEnrollment()}>
          Try again
        </CountdownButton>
      </div>
    );
  } else {
    body = (
      <Enroll
        endpoint={endpoints.verify}
        enrollment={enrollment}
        onEnrolled={(codes) => {
          onEnrolled?.();
          if (codes.length > 0) {
            // DEC-2: the one-time recovery-code screen comes BEFORE the redirect; the user leaves only by confirming they saved them.
            setRecoveryCodes(codes);
            setPhase("recovery-codes");
            return;
          }
          setPhase("enrolled-success");
          setTimeout(() => {
            window.location.href = redirectTo;
          }, 1200);
        }}
      />
    );
  }
  if (phase === "enrolled-success") {
    body = (
      <div role="status" className="au-rise flex flex-col items-center gap-3 py-6 text-center">
        <StateBadge tone="success">
          <CheckCircle2 className="auth-check size-7" strokeWidth={1.6} aria-hidden="true" />
        </StateBadge>
        <p className="auth-title !mt-2">MFA enabled</p>
        <p className="auth-desc !mt-0">Taking you onward…</p>
      </div>
    );
  }
  return <div className={variant === "console" ? "auth-scope auth-console" : "auth-scope auth-dash auth-embedded"}>{body}</div>;
}

function AlreadyEnabled({ onResetRequested, onRegenerate }: { onResetRequested: () => void; onRegenerate?: () => void }) {
  return (
    <div className="au-rise flex flex-col items-start gap-5">
      <StateBadge tone="success">
        <CheckCircle2 className="size-6" strokeWidth={1.5} aria-hidden="true" />
      </StateBadge>
      <AuthHeader title="MFA is already enabled" description="Your account is protected with two-factor authentication. Lost access to your authenticator app? You can reset MFA and enroll a new one." />
      <CountdownButton type="button" variant="ghost" onClick={onResetRequested}>
        Reset MFA
      </CountdownButton>
      {onRegenerate && (
        <CountdownButton type="button" variant="ghost" onClick={onRegenerate}>
          Regenerate recovery codes
        </CountdownButton>
      )}
    </div>
  );
}

function Reauth({ endpoint, requireTotp, onBack, onReauthed }: { endpoint: string; requireTotp: boolean; onBack: () => void; onReauthed: () => void }) {
  const [password, setPassword] = useState("");
  const [totp, setTotp] = useState("");
  const [useRecovery, setUseRecovery] = useState(false); // DEC-2: a recovery code in place of the authenticator code
  const retry = useRetryCountdown();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorTick, setErrorTick] = useState(0);
  const { ref: formRef, shake } = useShake<HTMLFormElement>();
  const otpRef = useRef<OtpInputHandle>(null);

  async function submit(code?: string) {
    if (submitting || retry.locked) return;
    const sendTotp = code ?? totp;
    if (!password || (requireTotp && (useRecovery ? sendTotp.replace(/[\s-]/g, "").length !== 10 : sendTotp.length !== 6))) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requireTotp ? { password, totp: sendTotp } : { password }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const apiError = parseApiError(body);
        // Server copy that already states the wait is shown as-is; otherwise the standard "Try again in N seconds." sentence.
        if (res.status === 429) retry.start(retrySecondsFrom(body, res.headers.get("Retry-After")));
        setError(withRetryWait(apiError));
        setErrorTick((n) => n + 1);
        setTotp("");
        shake();
        return;
      }
      onReauthed();
    } catch {
      setError("Something went wrong. Please try again.");
      shake();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="au-rise">
      <AuthHeader title="Confirm your password" description={requireTotp ? "For your security, re-enter your password and a current authenticator code before resetting MFA." : "For your security, re-enter your password before resetting MFA."} />
      <form
        ref={formRef}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        className="mt-6 flex flex-col gap-4"
      >
        <PasswordInput label="Password" id="reauth-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus required autoComplete="current-password" />
        {requireTotp && useRecovery && (
          <div className="flex flex-col gap-2">
            <label htmlFor="reauth-recovery" className="auth-mono">Recovery code</label>
            <Input id="reauth-recovery" value={totp} onChange={(e) => setTotp(e.target.value.slice(0, 14))} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="xxxxx-xxxxx" disabled={retry.locked} />
            <button type="button" className="auth-link auth-link--muted self-start" onClick={() => { setUseRecovery(false); setTotp(""); }}>Use my authenticator app instead</button>
          </div>
        )}
        {requireTotp && !useRecovery && (
          <div className="flex flex-col gap-2">
            <p className="auth-mono">Authenticator code</p>
            <OtpInput
              ref={otpRef}
              id="reauth-totp"
              label="Authenticator code"
              value={totp}
              onChange={setTotp}
              onComplete={(c) => void submit(c)}
              pending={submitting}
              disabled={retry.locked}
              invalid={!!error && !retry.locked}
              errorTick={errorTick}
            />
            <button type="button" className="auth-link auth-link--muted self-start" onClick={() => { setUseRecovery(true); setTotp(""); }}>Lost your phone? Use a recovery code</button>
          </div>
        )}
        <RateLimitNotice secondsLeft={retry.secondsLeft} announce="Too many incorrect attempts. Confirmation is temporarily disabled." />
        {error && !retry.locked && <AuthNotice tone="error">{error}</AuthNotice>}
        <div className="flex flex-col-reverse gap-3 sm:flex-row">
          <CountdownButton type="button" variant="ghost" onClick={onBack} disabled={submitting}>
            Cancel
          </CountdownButton>
          <CountdownButton pending={submitting} pendingLabel="Checking…" lockedSeconds={retry.secondsLeft} disabled={!password || (requireTotp && (useRecovery ? totp.replace(/[\s-]/g, "").length !== 10 : totp.length !== 6))} arrow>
            Continue
          </CountdownButton>
        </div>
      </form>
    </div>
  );
}

function Enroll({ endpoint, enrollment, onEnrolled }: { endpoint: string; enrollment: EnrollmentData; onEnrolled: (recoveryCodes: string[]) => void }) {
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorTick, setErrorTick] = useState(0);
  const [copied, setCopied] = useState(false);
  const retry = useRetryCountdown();

  async function submit(token: string) {
    if (submitting || retry.locked || token.length !== 6) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const apiError = parseApiError(body);
        // Server copy that already states the wait is shown as-is; otherwise the standard "Try again in N seconds." sentence.
        if (res.status === 429) retry.start(retrySecondsFrom(body, res.headers.get("Retry-After")));
        setError(withRetryWait(apiError));
        setErrorTick((n) => n + 1);
        setCode("");
        return;
      }
      onEnrolled(Array.isArray(body?.recoveryCodes) ? body.recoveryCodes : []);
    } catch {
      setError("Something went wrong. Please try again.");
      setErrorTick((n) => n + 1);
    } finally {
      setSubmitting(false);
    }
  }

  async function copySecret() {
    try {
      await navigator.clipboard.writeText(enrollment.secret);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard unavailable: the key stays selectable */
    }
  }

  return (
    <div className="au-rise">
      <AuthHeader eyebrow={<><ShieldCheck className="size-3.5" strokeWidth={1.8} aria-hidden="true" />Two-factor authentication</>} title="Set up your authenticator" description="Scan this code with Google Authenticator, Authy, 1Password or any TOTP app, then enter the 6-digit code it shows." />
      <div className="mt-7 grid gap-6 sm:grid-cols-[auto_1fr] sm:items-center">
        <div className="relative mx-auto w-fit">
          <span className="auth-tick" data-c="tl" aria-hidden="true" />
          <span className="auth-tick" data-c="tr" aria-hidden="true" />
          <span className="auth-tick" data-c="bl" aria-hidden="true" />
          <span className="auth-tick" data-c="br" aria-hidden="true" />
          {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL, next/image cannot optimize this */}
          <img src={enrollment.qrDataUrl} alt="Scan this QR code with your authenticator app" width={176} height={176} className="size-44 rounded-lg border border-border bg-card p-2" />
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <p className="auth-mono">Can&apos;t scan? Enter this key</p>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 select-all break-all rounded-lg border border-border bg-muted px-3 py-2.5 font-mono text-[0.8rem] leading-snug tracking-wide">{enrollment.secret}</code>
            <button type="button" onClick={() => void copySecret()} className="auth-iconbtn border border-border" aria-label={copied ? "Key copied" : "Copy key"}>
              {copied ? <Check className="size-4" strokeWidth={2} aria-hidden="true" /> : <Copy className="size-4" strokeWidth={1.6} aria-hidden="true" />}
            </button>
          </div>
          <span role="status" className="sr-only">{copied ? "Key copied to clipboard" : ""}</span>
        </div>
      </div>
      <form
        className="mt-7 flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit(code);
        }}
      >
        <div className="flex flex-col gap-2">
          <p className="auth-mono">Verification code</p>
          <OtpInput id="totp-code" label="Verification code" value={code} onChange={setCode} onComplete={(c) => void submit(c)} pending={submitting} disabled={retry.locked} invalid={!!error && !retry.locked} errorTick={errorTick} autoFocus />
        </div>
        <RateLimitNotice secondsLeft={retry.secondsLeft} announce="Too many incorrect codes. The code field is temporarily disabled." />
        <div className="auth-slot" data-open={error && !retry.locked ? "true" : "false"}>
          <div>{error && !retry.locked && <AuthNotice tone="error">{error}</AuthNotice>}</div>
        </div>
        <CountdownButton pending={submitting} pendingLabel="Verifying…" lockedSeconds={retry.secondsLeft} disabled={code.length !== 6} arrow>
          Verify and enable
        </CountdownButton>
      </form>
    </div>
  );
}

// DEC-2: regenerate the recovery set. Needs a CURRENT authenticator code (not a recovery code); the old set stops working at once.
function Regenerate({ endpoint, onBack, onCodes }: { endpoint: string; onBack: () => void; onCodes: (codes: string[]) => void }) {
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorTick, setErrorTick] = useState(0);
  const retry = useRetryCountdown();

  async function submit(token: string) {
    if (submitting || retry.locked || token.length !== 6) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        if (res.status === 429) retry.start(retrySecondsFrom(body, res.headers.get("Retry-After")));
        setError(withRetryWait(parseApiError(body)));
        setErrorTick((n) => n + 1);
        setCode("");
        return;
      }
      onCodes(Array.isArray(body?.recoveryCodes) ? body.recoveryCodes : []);
    } catch {
      setError("Something went wrong. Please try again.");
      setErrorTick((n) => n + 1);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="au-rise flex flex-col gap-4">
      <AuthHeader title="Regenerate recovery codes" description="Enter a current authenticator code. Your existing recovery codes will stop working." />
      <OtpInput id="regen-code" label="Authenticator code" value={code} onChange={setCode} onComplete={(c) => void submit(c)} pending={submitting} disabled={retry.locked} invalid={!!error && !retry.locked} errorTick={errorTick} autoFocus />
      <RateLimitNotice secondsLeft={retry.secondsLeft} announce="Too many incorrect codes. The code field is temporarily disabled." />
      {error && !retry.locked && <AuthNotice tone="error">{error}</AuthNotice>}
      <div className="flex flex-col-reverse gap-3 sm:flex-row">
        <CountdownButton type="button" variant="ghost" onClick={onBack} disabled={submitting}>Cancel</CountdownButton>
        <CountdownButton type="button" onClick={() => void submit(code)} pending={submitting} pendingLabel="Generating…" lockedSeconds={retry.secondsLeft} disabled={code.length !== 6} arrow>Generate new codes</CountdownButton>
      </div>
    </div>
  );
}
