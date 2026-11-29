"use client";

import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/dashboard/forms/FormCards";
import { useFormErrors } from "@/components/dashboard/forms/useFormErrors";
import { toast } from "@/lib/toast";
import { parseApiError } from "@/lib/api-error";

const MIN_LENGTH = 12;

export function AccountPasswordForm() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [show, setShow] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const errors = useFormErrors({ invalid_credentials: "currentPassword" });
  const [touched, setTouched] = useState({ next: false, confirm: false });

  // Inline, as-you-type validation (the native browser tooltip is easy to miss and unstyled).
  const tooShort = newPassword.length > 0 && newPassword.length < MIN_LENGTH;
  const sameAsCurrent = newPassword.length > 0 && newPassword === currentPassword;
  const mismatch = confirmPassword.length > 0 && confirmPassword !== newPassword;
  const valid =
    currentPassword.length > 0 && newPassword.length >= MIN_LENGTH && !sameAsCurrent && confirmPassword === newPassword;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid || submitting) return;
    setSubmitting(true);
    errors.clear();
    let succeeded = false;
    try {
      const res = await fetch("/api/dashboard/account/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      succeeded = true;
      // The password route bumps sessionVersion (SRS 5.1.6 revocation), which invalidates THIS
      // session too — say so and go to sign-in, rather than leaving the user on a page whose
      // very next request silently bounces them to /dashboard/login.
      toast.success("Password changed. Please sign in again with your new password.");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setTimeout(() => {
        window.location.href = "/dashboard/login";
      }, 1500);
    } catch (err) {
      errors.apply(err);
    } finally {
      if (!succeeded) setSubmitting(false); // stay busy while we navigate to sign-in
    }
  }

  const field = "min-h-11 sm:h-9 sm:min-h-0 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Use a password you do not use anywhere else.</p>
        <button
          type="button"
          onClick={() => setShow((v) => !v)}
          aria-pressed={show}
          className="inline-flex min-h-11 items-center sm:min-h-9 gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground outline-none transition-colors motion-reduce:transition-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          {show ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
          {show ? "Hide passwords" : "Show passwords"}
        </button>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="current-password">Current password</Label>
        <Input id="current-password" type={show ? "text" : "password"} autoComplete="current-password" value={currentPassword} onChange={(e) => { setCurrentPassword(e.target.value); errors.clearField("currentPassword"); }} aria-invalid={!!errors.fields.currentPassword} aria-describedby={errors.fields.currentPassword ? "current-password-error" : undefined} required className={field} />
        <FieldError id="current-password-error" message={errors.fields.currentPassword} />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="new-password">New password</Label>
        <Input
          id="new-password"
          type={show ? "text" : "password"}
          autoComplete="new-password"
          aria-describedby="new-password-hint"
          aria-invalid={(touched.next && tooShort) || sameAsCurrent}
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          onBlur={() => setTouched((t) => ({ ...t, next: true }))}
          required
          className={field}
        />
        <p id="new-password-hint" className={tooShort && touched.next ? "text-xs text-destructive" : sameAsCurrent ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
          {sameAsCurrent ? "Your new password must be different from the current one." : `Use at least ${MIN_LENGTH} characters.`}
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="confirm-password">Confirm new password</Label>
        <Input
          id="confirm-password"
          type={show ? "text" : "password"}
          autoComplete="new-password"
          aria-invalid={touched.confirm && mismatch}
          aria-describedby={mismatch ? "confirm-password-error" : undefined}
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          onBlur={() => setTouched((t) => ({ ...t, confirm: true }))}
          required
          className={field}
        />
        <FieldError id="confirm-password-error" message={mismatch ? "The two passwords don't match." : null} />
      </div>

      <Button type="submit" loading={submitting} disabled={!valid} className="min-h-11 w-fit min-w-40 gap-2 sm:h-9 sm:min-h-0" title={!valid && !submitting ? "Fill in all three fields to continue" : undefined}>
        Change password
      </Button>
    </form>
  );
}
