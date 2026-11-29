"use client";

// Module 6.1 — Dashboard sign-in. Per SRS 3.1.3, /dashboard/login resolves the tenant from the subdomain first (proxy.ts, already
// wired), then authenticates within that tenant's user pool via app/api/auth/credentials-login/route.ts. This page only provides the UI
// entry point and keeps the hard navigation after login (the same router-cache auth-bypass class of bug as the Super Admin login: never
// switch this to router.push()). The split-screen frame, tenant brand and theme come from login/layout.tsx (DashboardAuthShell).
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AuthField } from "@/components/auth/AuthField";
import { AuthHeader } from "@/components/auth/AuthCard";
import { AuthNotice } from "@/components/auth/AuthNotice";
import { CountdownButton } from "@/components/auth/CountdownButton";
import { PasswordInput } from "@/components/auth/PasswordInput";
import { useShake } from "@/components/auth/useShake";
import { RateLimitNotice, retrySecondsFrom, useRetryCountdown } from "@/components/shared/RateLimitNotice";
import { mapApiErrorToFields } from "@/lib/form-errors";

// Only ever return to a dashboard page: same-origin, under /dashboard, never back into the auth screens.
function safeReturnTo(raw: string | null): string {
  if (!raw || !raw.startsWith("/dashboard")) return "/dashboard";
  if (raw.startsWith("//") || raw.includes("\\") || /^\/dashboard\/(login|403|accept-invite)/.test(raw)) return "/dashboard";
  return raw;
}

const REQUEST_TIMEOUT_MS = 30_000;

export default function DashboardLoginPage() {
  const passwordRef = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const retry = useRetryCountdown();
  const { ref: formRef, shake } = useShake<HTMLFormElement>();
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  // ImpersonationBanner sends an expired impersonation session here with ?impersonation=expired.
  // Admin host = "admin." + the tenant host's parent domain (PLATFORM_HOST's default shape); scheme matches
  // lib/notifications/tenant-applicant.ts schemeFor (http for localhost, https otherwise).
  const [adminUrl, setAdminUrl] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "info" | "success"; text: string } | null>(null);
  useEffect(() => {
    const n = new URLSearchParams(window.location.search).get("notice");
    /* eslint-disable react-hooks/set-state-in-effect -- reads window.location after mount (hydration-safe) */
    if (n === "mfa_reset") setNotice({ tone: "info", text: "Two-factor authentication was reset and you were signed out. Sign in again, then set up a new authenticator from your Account page." });
    else if (n === "password_reset") setNotice({ tone: "success", text: "Your password was changed. Sign in with your new password." });
    else if (n === "mfa_updated") setNotice({ tone: "success", text: "Two-factor authentication is now enabled. Please sign in again." });
  }, []);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("impersonation") !== "expired") return;
    const labels = window.location.host.split(".");
    const parent = labels.length > 1 ? labels.slice(1).join(".") : window.location.host;
    const scheme = parent.split(":")[0] === "localhost" || parent.split(":")[0].endsWith(".localhost") ? "http" : "https";
    setAdminUrl(`${scheme}://admin.${parent}/super-admin/tenants`);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting || done || retry.locked) return;
    setSubmitting(true);
    setError(null);
    setFieldErrors({});
    // Never leave the user staring at a spinner: give up after 30s with a clear message.
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    let succeeded = false;
    try {
      const res = await fetch("/api/auth/credentials-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        const mapped = mapApiErrorToFields(body);
        if (Object.keys(mapped.fields).length > 0) {
          setFieldErrors(mapped.fields); // Module 14.2: inline under the offending field
          passwordRef.current?.focus();
          shake();
          return;
        }
        if (res.status === 429) retry.start(retrySecondsFrom(body, res.headers.get("Retry-After")));
        setError((res.status === 429 ? body?.message : null) ?? body?.error ?? "Invalid credentials."); // 14.1: 429 shows the wait copy
        setPassword("");
        passwordRef.current?.focus();
        shake();
        return;
      }
      succeeded = true; // keep the button busy while the browser navigates
      setDone(true);
      window.location.href = safeReturnTo(new URLSearchParams(window.location.search).get("returnTo"));
    } catch (err) {
      setError(
        err instanceof DOMException && err.name === "AbortError"
          ? "This is taking longer than expected. Check your connection and try again."
          : "Something went wrong. Please try again."
      );
      shake();
    } finally {
      window.clearTimeout(timer);
      if (!succeeded) setSubmitting(false);
    }
  }

  return (
    <div className="au-rise">
      <AuthHeader eyebrow="Welcome back" title="Sign in to your dashboard" description="Use the email and password for your staff account." />
      <div className="mt-7 flex flex-col gap-4">
        {notice && <AuthNotice tone={notice.tone}>{notice.text}</AuthNotice>}
        {adminUrl && (
          <AuthNotice tone="warning">
            Impersonation session ended.{" "}
            <a href={adminUrl} className="font-semibold underline underline-offset-2">
              Back to the platform admin
            </a>
          </AuthNotice>
        )}
      </div>
      <form ref={formRef} onSubmit={handleSubmit} className="mt-6 flex flex-col gap-4" noValidate={false}>
        <AuthField label="Email" id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus required disabled={done} error={fieldErrors.email} />
        <PasswordInput label="Password" id="password" ref={passwordRef} value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" disabled={done} error={fieldErrors.password} />
        <div className="-mt-1 flex justify-end">
          <Link href="/forgot-password?from=dashboard" className="auth-link">
            Forgot password?
          </Link>
        </div>
        <RateLimitNotice secondsLeft={retry.secondsLeft} announce="Too many sign-in attempts. Sign in is temporarily disabled." />
        <div className="auth-slot" data-open={error && !retry.locked ? "true" : "false"}>
          <div>{error && !retry.locked && <AuthNotice tone="error">{error}</AuthNotice>}</div>
        </div>
        <CountdownButton pending={submitting && !done} done={done} doneLabel="Signed in" pendingLabel="Signing in…" lockedSeconds={retry.secondsLeft} aria-busy={submitting} arrow>
          Sign in
        </CountdownButton>
      </form>
    </div>
  );
}
