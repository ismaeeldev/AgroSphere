"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/dashboard/forms/FormCards";
import { useFormErrors } from "@/components/dashboard/forms/useFormErrors";
import { UnsavedChangesGuard } from "@/components/shared/UnsavedChangesGuard";
import { toast } from "@/lib/toast";
import { parseApiError } from "@/lib/api-error";

// Module 6.1 — minimal self-service name edit. NOTE: no pre-existing "update own profile" route
// was found to reuse from Module 3.1/3.4 (those modules built password-reset/invite-token
// primitives, not a profile-PATCH endpoint) — this calls a small new route,
// app/api/dashboard/account/profile/route.ts, rather than inventing a duplicate of an existing
// primitive that doesn't actually exist yet.
export function AccountProfileForm({ initialName }: { initialName: string }) {
  const [name, setName] = useState(initialName);
  const [savedName, setSavedName] = useState(initialName); // last value the server accepted
  const [submitting, setSubmitting] = useState(false);
  const errors = useFormErrors({ invalid_name: "name" });

  const trimmed = name.trim();
  const dirty = trimmed !== savedName.trim();
  const empty = trimmed.length === 0;
  const nameError = empty ? "Enter your name." : errors.fields.name;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!dirty || empty || submitting) return;
    setSubmitting(true);
    errors.clear();
    try {
      const res = await fetch("/api/dashboard/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      setSavedName(trimmed);
      setName(trimmed);
      toast.success("Profile updated.");
    } catch (err) {
      errors.apply(err);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
      <UnsavedChangesGuard dirty={dirty && !submitting} />
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="account-name">Name</Label>
        <Input
          id="account-name"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            errors.clearField("name");
          }}
          autoComplete="name"
          maxLength={200}
          aria-invalid={!!nameError}
          aria-describedby={nameError ? "account-name-error" : undefined}
          required
          className="min-h-11 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:h-9 sm:min-h-0"
        />
        <FieldError id="account-name-error" message={nameError} />
      </div>
      {/* Disabled until there is something to save (no pointless writes), and a labelled busy state so the
          button never reads as frozen. */}
      <Button type="submit" loading={submitting} disabled={!dirty || empty} title={!dirty && !empty ? "Change your name to enable saving" : undefined} className="min-h-11 w-fit min-w-28 gap-2 sm:h-9 sm:min-h-0">
        Save name
      </Button>
    </form>
  );
}
