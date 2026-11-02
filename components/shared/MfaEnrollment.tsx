"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { parseApiError } from "@/lib/api-error";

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

type Phase = "already-enabled" | "reauth" | "enrolling" | "enrolled-success";

interface EnrollmentData {
  qrDataUrl: string;
  secret: string;
}

export interface MfaEnrollmentProps {
  alreadyEnrolled: boolean;
  endpoints: {
    setup: string; // POST -> { qrDataUrl, secret }
    reauth: string; // POST { password } -> ok / error
    verify: string; // POST { token } -> ok / error
  };
  onEnrolled?: () => void; // called immediately on success, before the hard navigation below
  /**
   * Hard navigation target after successful enrollment. Deliberately uses window.location.href,
   * NOT router.push() — same router-cache MFA-bypass class of bug fixed in Module 5.1's original
   * page (a client-side push can serve a stale RSC render computed before mfaEnabled flipped
   * server-side). Do not revert this to router.push().
   */
  redirectTo: string;
}

export function MfaEnrollment({ alreadyEnrolled, endpoints, onEnrolled, redirectTo }: MfaEnrollmentProps) {
  const [phase, setPhase] = useState<Phase>(alreadyEnrolled ? "already-enabled" : "enrolling");
  const [enrollment, setEnrollment] = useState<EnrollmentData | null>(null);
  const [loadingEnrollment, setLoadingEnrollment] = useState(!alreadyEnrolled);
  const [enrollmentLoadError, setEnrollmentLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!alreadyEnrolled) void startEnrollment();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally mount-only
  }, []);

  async function startEnrollment() {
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

  if (phase === "already-enabled") {
    return <AlreadyEnabledCard onResetRequested={() => setPhase("reauth")} />;
  }

  if (phase === "reauth") {
    return (
      <ReauthCard
        endpoint={endpoints.reauth}
        onBack={() => setPhase("already-enabled")}
        onReauthed={() => {
          setPhase("enrolling");
          void startEnrollment();
        }}
      />
    );
  }

  if (loadingEnrollment) {
    return (
      <Card>
        <CardContent className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          Generating your enrollment code...
        </CardContent>
      </Card>
    );
  }

  if (enrollmentLoadError || !enrollment) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-4 py-12 text-center">
          <p className="text-sm text-destructive">{enrollmentLoadError ?? "Something went wrong."}</p>
          <Button onClick={() => void startEnrollment()}>Try again</Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <EnrollCard
      endpoint={endpoints.verify}
      enrollment={enrollment}
      onEnrolled={() => {
        setPhase("enrolled-success");
        onEnrolled?.();
        setTimeout(() => {
          window.location.href = redirectTo;
        }, 1200);
      }}
    />
  );
}

function AlreadyEnabledCard({ onResetRequested }: { onResetRequested: () => void }) {
  return (
    <Card>
      <CardHeader className="items-center text-center">
        <CheckCircle2 className="size-10 text-secondary" />
        <CardTitle>MFA is already enabled</CardTitle>
        <CardDescription>Your account is protected with two-factor authentication.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col items-center gap-3">
        <p className="text-center text-sm text-muted-foreground">
          Lost access to your authenticator app? You can reset MFA and enroll a new one.
        </p>
        <Button variant="outline" onClick={onResetRequested}>
          Reset MFA
        </Button>
      </CardContent>
    </Card>
  );
}

function ReauthCard({
  endpoint,
  onBack,
  onReauthed,
}: {
  endpoint: string;
  onBack: () => void;
  onReauthed: () => void;
}) {
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const apiError = parseApiError(body);
        setError(
          apiError.retryable && apiError.retryAfterSeconds
            ? `${apiError.message} (try again in ${apiError.retryAfterSeconds}s)`
            : apiError.message
        );
        return;
      }
      onReauthed();
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Confirm your password</CardTitle>
        <CardDescription>For your security, re-enter your password before resetting MFA.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="reauth-password">Password</Label>
            <Input
              id="reauth-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoFocus
              required
              className="focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <div className="flex justify-between gap-2">
            <Button type="button" variant="ghost" onClick={onBack} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting || !password}>
              {submitting ? <Loader2 className="size-4 animate-spin" /> : "Continue"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function EnrollCard({
  endpoint,
  enrollment,
  onEnrolled,
}: {
  endpoint: string;
  enrollment: EnrollmentData;
  onEnrolled: () => void;
}) {
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: code }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const apiError = parseApiError(body);
        setError(
          apiError.retryable && apiError.retryAfterSeconds
            ? `${apiError.message} (try again in ${apiError.retryAfterSeconds}s)`
            : apiError.message
        );
        return;
      }
      setSuccess(true);
      onEnrolled();
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (success) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
          <CheckCircle2 className="size-10 text-secondary" />
          <p className="font-medium">MFA enabled</p>
          <p className="text-sm text-muted-foreground">Taking you onward...</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Set up two-factor authentication</CardTitle>
        <CardDescription>Scan this code with Google Authenticator, Authy, or any TOTP app.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL, next/image cannot optimize this */}
        <img
          src={enrollment.qrDataUrl}
          alt="Scan this QR code with your authenticator app"
          className="mx-auto size-48 rounded-md border p-2"
        />
        <div className="flex flex-col gap-1 text-center">
          <p className="text-xs text-muted-foreground">Can&apos;t scan? Enter this code manually:</p>
          <code className="select-all break-all rounded bg-muted px-2 py-1 text-xs">{enrollment.secret}</code>
        </div>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="totp-code">Verification code</Label>
            <Input
              id="totp-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              placeholder="123456"
              autoFocus
              required
              className="focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <Button type="submit" disabled={submitting || code.length !== 6}>
            {submitting ? <Loader2 className="size-4 animate-spin" /> : "Verify and enable"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
