"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";

export function AccountPasswordForm() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch("/api/dashboard/account/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      // The password route bumps sessionVersion (SRS 5.1.6 revocation), which invalidates THIS
      // session too — say so and go to sign-in, rather than leaving the user on a page whose
      // very next request silently bounces them to /dashboard/login.
      toast.success("Password changed. Please sign in again with your new password.");
      setCurrentPassword("");
      setNewPassword("");
      setTimeout(() => {
        window.location.href = "/dashboard/login";
      }, 1500);
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not change your password."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4 border-t pt-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="current-password">Current password</Label>
        <Input
          id="current-password"
          type="password"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          required
          className="focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="new-password">New password</Label>
        <Input
          id="new-password"
          type="password"
          minLength={8}
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          required
          className="focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        />
      </div>
      {/* Module 6.1 UI audit fix: matches AccountProfileForm/MfaEnrollment's loading-spinner
          convention — see AccountProfileForm.tsx's comment for the full rationale. */}
      <Button type="submit" disabled={submitting} className="w-fit">
        {submitting ? <Loader2 className="size-4 animate-spin" /> : "Change password"}
      </Button>
    </form>
  );
}
