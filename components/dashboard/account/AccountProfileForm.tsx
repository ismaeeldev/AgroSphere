"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";

// Module 6.1 — minimal self-service name edit. NOTE: no pre-existing "update own profile" route
// was found to reuse from Module 3.1/3.4 (those modules built password-reset/invite-token
// primitives, not a profile-PATCH endpoint) — this calls a small new route,
// app/api/dashboard/account/profile/route.ts, rather than inventing a duplicate of an existing
// primitive that doesn't actually exist yet.
export function AccountProfileForm({ initialName }: { initialName: string }) {
  const [name, setName] = useState(initialName);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch("/api/dashboard/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      toast.success("Profile updated.");
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not update your profile."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="account-name">Name</Label>
        <Input
          id="account-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          className="focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        />
      </div>
      {/* Module 6.1 UI audit fix: a disabled button with no visual feedback reads as frozen/broken
          during the request — matches MfaEnrollment's existing Loader2-on-submit pattern so
          every submit button in this sub-module gives the same loading cue, per the spec's
          "never a frozen button with no feedback" requirement. */}
      <Button type="submit" disabled={submitting} className="w-fit">
        {submitting ? <Loader2 className="size-4 animate-spin" /> : "Save name"}
      </Button>
    </form>
  );
}
