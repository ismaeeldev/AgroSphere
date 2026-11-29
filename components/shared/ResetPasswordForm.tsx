"use client";

import { useState } from "react";
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { AuthHeader, StateBadge } from "@/components/auth/AuthCard";
import { AuthNotice } from "@/components/auth/AuthNotice";
import { CountdownButton } from "@/components/auth/CountdownButton";
import { PasswordInput } from "@/components/auth/PasswordInput";
import { useShake } from "@/components/auth/useShake";
import { parseApiError, withRetryWait } from "@/lib/api-error";

// Set-a-new-password form behind the emailed link (tenant owner invite, tenant forgot-password and platform reset all end here).
// The token is single-use and expires; the confirm endpoint answers every failure with one generic message, so we do too.
// Styled by the surrounding auth theme (tenant split-screen or Super Admin console): it only uses components/auth primitives.
export function ResetPasswordForm({
  token,
  endpoint,
  minLength,
  signInLinks,
  heading,
}: {
  token: string;
  endpoint: string;
  minLength: number;
  signInLinks: { href: string; label: string }[];
  /** When set, the form renders its own heading (and swaps it for the success title) instead of the page supplying one. */
  heading?: { eyebrow?: string; title: string; description?: string };
}) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<{ password?: string; confirm?: string }>({});
  const [done, setDone] = useState(false);
  const [linkDead, setLinkDead] = useState(false); // the link itself is unusable (used / expired / invalid): offer a fresh one
  const requestHref = endpoint.startsWith("/api/platform-auth") ? "/super-admin/forgot-password" : "/forgot-password?from=dashboard";
  const { ref: formRef, shake } = useShake<HTMLFormElement>();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setFieldError({});
    if (password.length < minLength) {
      setFieldError({ password: `Password must be at least ${minLength} characters.` });
      return shake();
    }
    if (password !== confirm) {
      setFieldError({ confirm: "The two passwords don't match." });
      return shake();
    }
    setBusy(true);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, newPassword: password }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        if (body && typeof body.error === "string" && /^reset_link_(used|expired|invalid)$/.test(body.error)) setLinkDead(true);
        throw parseApiError(body);
      }
      setDone(true);
    } catch (err) {
      // parseApiError returns a plain object (not an Error), so read .message structurally.
      const e = err as { message?: unknown; retryAfterSeconds?: unknown } | null;
      setError(typeof e?.message === "string" && e.message ? withRetryWait({ message: e.message, retryAfterSeconds: e.retryAfterSeconds }) : "Something went wrong. Please try again.");
      shake();
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div role="status" className="au-rise flex flex-col">
        <StateBadge tone="success">
          <CheckCircle2 className="auth-check size-7" strokeWidth={1.6} aria-hidden="true" />
        </StateBadge>
        <div className="mt-5">
          <AuthHeader title="Your password has been set" description="Every older session was signed out. Sign in with your new password." />
        </div>
        <div className="mt-7 flex flex-col gap-3">
          {signInLinks.map((l, i) => (
            <Link key={l.href} href={`${l.href}${l.href.includes("?") ? "&" : "?"}notice=password_reset`} className={i === 0 ? "auth-btn" : "auth-btn auth-btn--ghost"}>
              {l.label}
            </Link>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="au-rise">
      {heading && <AuthHeader eyebrow={heading.eyebrow} title={heading.title} description={heading.description} />}
      <form ref={formRef} onSubmit={submit} className={heading ? "mt-8 flex flex-col gap-4" : "flex flex-col gap-4"} noValidate>
        <PasswordInput
          label={`New password (${minLength}+ chars)`}
          id="rp-password"
          autoComplete="new-password"
          required
          maxLength={128}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoFocus
          shown={show}
          onShownChange={setShow}
          strength={{ minLength }}
          error={fieldError.password}
        />
        <PasswordInput label="Confirm password" id="rp-confirm" autoComplete="new-password" required maxLength={128} value={confirm} onChange={(e) => setConfirm(e.target.value)} shown={show} hideToggle error={fieldError.confirm} />
        {error && <AuthNotice tone="error">{error}</AuthNotice>}
        {linkDead ? (
          <Link href={requestHref} className="auth-btn">
            Request a new link
          </Link>
        ) : (
          <CountdownButton pending={busy} pendingLabel="Saving…" disabled={!password || !confirm} arrow>
            Set password
          </CountdownButton>
        )}
      </form>
    </div>
  );
}
