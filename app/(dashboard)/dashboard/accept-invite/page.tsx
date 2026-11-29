"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CalendarX2, CheckCircle2, CircleSlash, LinkIcon, MailCheck } from "lucide-react";
import { AuthHeader, AuthSkeleton, StateBadge } from "@/components/auth/AuthCard";
import { AuthNotice } from "@/components/auth/AuthNotice";
import { CountdownButton } from "@/components/auth/CountdownButton";
import { PasswordInput } from "@/components/auth/PasswordInput";
import { useShake } from "@/components/auth/useShake";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";

// Module 6.1 — password-SET flow after invite-accept. Sets the new staff member's password in
// the same request that accepts the invite (see app/api/dashboard/staff/accept-invite/route.ts),
// then hard-navigates into the real sign-in flow — a fresh server-side session read is required
// immediately after, same router-cache-bypass reasoning as MfaEnrollment/TransferOwnershipDialog.
// The split-screen frame, tenant brand and theme come from accept-invite/layout.tsx.
type LinkState = "checking" | "valid" | "used" | "expired" | "cancelled" | "invalid";

const DEAD_COPY = {
  used: { icon: MailCheck, tone: "success" as const, title: "This invitation has already been used", body: "Your account is already set up. Sign in with the password you chose." },
  expired: { icon: CalendarX2, tone: "warning" as const, title: "This invitation has expired", body: "Ask your team owner to send you a new invite." },
  cancelled: { icon: CircleSlash, tone: "danger" as const, title: "This invitation was cancelled", body: "Ask your team owner to send you a new invite." },
  invalid: { icon: LinkIcon, tone: "danger" as const, title: "This invitation link is not valid", body: "Open the link from your invitation email again, or ask your team owner to resend it." },
};

function SignInLink({ children = "Go to sign in" }: { children?: React.ReactNode }) {
  return (
    <Link href="/dashboard/login" className="auth-btn mt-6">
      {children}
    </Link>
  );
}

export default function AcceptInvitePage() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const { ref: formRef, shake } = useShake<HTMLFormElement>();
  // "checking" until the link status is known; a dead link never shows the password form.
  const [linkState, setLinkState] = useState<LinkState>("checking");

  useEffect(() => {
    if (!token) return;
    let alive = true;
    fetch(`/api/dashboard/staff/accept-invite?token=${encodeURIComponent(token)}`)
      .then((r) => r.json())
      .then((b) => {
        if (alive) setLinkState(["valid", "used", "expired", "cancelled", "invalid"].includes(b?.state) ? b.state : "valid");
      })
      .catch(() => {
        if (alive) setLinkState("valid"); // status is a courtesy: the POST stays authoritative
      });
    return () => {
      alive = false;
    };
  }, [token]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/dashboard/staff/accept-invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      setSuccess(true);
      setTimeout(() => {
        window.location.href = "/dashboard/login";
      }, 1500);
    } catch (err) {
      // parseApiError returns a plain object (not an Error): apiErrorMessage reads the server's specific reason (expired / already used / seat limit).
      setError(apiErrorMessage(err, "Could not accept this invite."));
      shake();
    } finally {
      setSubmitting(false);
    }
  }

  if (!token) {
    return (
      <div className="au-rise flex flex-col">
        <StateBadge tone="warning">
          <LinkIcon className="size-6" strokeWidth={1.5} aria-hidden="true" />
        </StateBadge>
        <div className="mt-5">
          <AuthHeader title="This invite link is incomplete" description="Open the link from your invitation email again, or ask the person who invited you to resend it." />
        </div>
        <SignInLink />
      </div>
    );
  }

  if (!success && linkState !== "checking" && linkState !== "valid") {
    const c = DEAD_COPY[linkState];
    return (
      <div role="status" className="au-rise flex flex-col">
        <StateBadge tone={c.tone}>
          <c.icon className="size-6" strokeWidth={1.5} aria-hidden="true" />
        </StateBadge>
        <div className="mt-5">
          <AuthHeader title={c.title} description={c.body} />
        </div>
        <SignInLink />
      </div>
    );
  }

  if (success) {
    return (
      <div role="status" className="au-rise flex flex-col">
        <StateBadge tone="success">
          <CheckCircle2 className="auth-check size-7" strokeWidth={1.6} aria-hidden="true" />
        </StateBadge>
        <div className="mt-5">
          <AuthHeader title="Your account is ready" description="Taking you to sign in…" />
        </div>
        <SignInLink>Continue now</SignInLink>
      </div>
    );
  }

  if (linkState === "checking") {
    return (
      <div role="status" aria-busy="true" className="flex flex-col gap-5">
        <span className="sr-only">Checking your invitation…</span>
        <div className="flex flex-col gap-3">
          <AuthSkeleton className="h-3 w-24" />
          <AuthSkeleton className="h-9 w-4/5" />
          <AuthSkeleton className="h-4 w-3/5" />
        </div>
        <AuthSkeleton className="mt-4 h-14 w-full" />
        <AuthSkeleton className="h-[3.25rem] w-full" />
      </div>
    );
  }

  return (
    <div className="au-rise">
      <AuthHeader eyebrow="Join your team" title="Set your password" description="Create a password to finish joining your team's dashboard." />
      <form ref={formRef} onSubmit={handleSubmit} className="mt-8 flex flex-col gap-4">
        <PasswordInput
          label="Password"
          id="invite-password"
          minLength={12}
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          autoFocus
          strength={{ minLength: 12 }}
        />
        {error && (
          <AuthNotice tone="error">
            <p>{error}</p>
            <p className="mt-1 text-xs opacity-80">If the link has expired, ask your team owner to send a new invite.</p>
          </AuthNotice>
        )}
        <CountdownButton pending={submitting} pendingLabel="Setting password…" disabled={password.length < 12} arrow>
          Set password and continue
        </CountdownButton>
      </form>
    </div>
  );
}
