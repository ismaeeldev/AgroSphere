"use client";

import { useState } from "react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";

/** F-124 / F-619: the owner reads the three documents (links open in a new tab) and accepts the current versions. */
export function AcceptLegalForm({ docs }: { docs: { label: string; href: string; version: number }[] }) {
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  async function accept() {
    if (!checked || busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/dashboard/legal/accept", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      toast.success("Thank you. Your acceptance is recorded.");
      window.location.assign("/dashboard");
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not record your acceptance. Try again."));
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col gap-2">
        {docs.map((d) => (
          <li key={d.href}>
            <a href={d.href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">{d.label} (version {d.version})</a>
          </li>
        ))}
      </ul>
      <label className="flex min-h-11 items-start gap-2 text-sm">
        <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} className="mt-0.5 size-5" />
        I have read the documents above and accept them on behalf of my store.
      </label>
      <div>
        <Button type="button" loading={busy} disabled={!checked} onClick={() => void accept()} className="min-h-11">Accept and continue</Button>
      </div>
    </div>
  );
}
