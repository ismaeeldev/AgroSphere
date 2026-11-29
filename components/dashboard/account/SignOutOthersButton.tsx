"use client";

import { useState } from "react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";

/** F-433: sign every other device out without changing the password. */
export function SignOutOthersButton() {
  const [busy, setBusy] = useState(false);
  async function run() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/dashboard/account/sign-out-others", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      const n = typeof body?.otherSessionsRevoked === "number" ? body.otherSessionsRevoked : 0;
      toast.success(n === 0 ? "No other devices were signed in." : `Signed out ${n} other ${n === 1 ? "device" : "devices"}.`);
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not sign the other devices out."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted-foreground">Lost a laptop or used a shared computer? This signs you out everywhere except this device. Your password stays the same.</p>
      <div>
        <Button type="button" variant="outline" loading={busy} onClick={() => void run()} className="min-h-11 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">Sign out other devices</Button>
      </div>
    </div>
  );
}
