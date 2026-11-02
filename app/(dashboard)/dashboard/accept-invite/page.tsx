"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";

// Module 6.1 — password-SET flow after invite-accept. Sets the new staff member's password in
// the same request that accepts the invite (see app/api/dashboard/staff/accept-invite/route.ts),
// then hard-navigates into the real sign-in flow — a fresh server-side session read is required
// immediately after, same router-cache-bypass reasoning as MfaEnrollment/TransferOwnershipDialog.
export default function AcceptInvitePage() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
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
      // parseApiError returns a plain object (not an Error), so the previous
      // `err instanceof Error ? err.message : fallback` ALWAYS showed the generic fallback and hid
      // the server's specific reason (expired / already used / seat limit reached).
      setError(apiErrorMessage(err, "Could not accept this invite."));
    } finally {
      setSubmitting(false);
    }
  }

  if (!token) {
    return (
      <div className="page-rise mx-auto flex min-h-[100dvh] max-w-md flex-col items-center justify-center px-4 text-center">
        <p className="font-semibold">This invite link is incomplete.</p>
        <p className="text-sm text-muted-foreground">
          Open the link from your invitation email again, or ask the person who invited you to resend it.
        </p>
      </div>
    );
  }

  if (success) {
    return (
      <div className="page-rise mx-auto flex min-h-[100dvh] max-w-md flex-col items-center justify-center px-4 text-center">
        <p className="font-semibold">Your account is ready.</p>
        <p className="text-sm text-muted-foreground">Taking you to sign in...</p>
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-[100dvh] max-w-md items-center px-4">
      <Card className="page-rise w-full shadow-sm">
        <CardHeader>
          <CardTitle>Set your password</CardTitle>
          <CardDescription>Create a password to finish joining your team&apos;s dashboard.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="invite-password">Password</Label>
              <Input
                id="invite-password"
                type="password"
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                required
              />
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button type="submit" disabled={submitting || password.length < 8}>
              Set password and continue
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
