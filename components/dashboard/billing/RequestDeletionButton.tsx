"use client";

import { useState } from "react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";

// F-440: owner self-service request to delete the store. Two steps; it only files a request with the platform team, nothing is deleted here.
export function RequestDeletionButton() {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function send() {
    setBusy(true);
    try {
      const res = await fetch("/api/dashboard/settings/deletion-request", { method: "POST" });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      setDone(true);
      toast.success(body?.alreadyOpen ? "Your deletion request is already with the team." : "Request sent. The team will confirm with you before anything is deleted.");
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not send the request. Try again."));
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  if (done) return <p role="status" className="text-sm text-muted-foreground">Deletion requested. The AgroSphere team will contact you to confirm. Deleted stores can be recovered for 30 days.</p>;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted-foreground">Want to leave? Download your data first, then ask us to delete the store. We confirm with you before anything is removed, and a deleted store can be recovered for 30 days.</p>
      {confirming ? (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Confirm deletion request">
          <span className="text-sm font-medium text-foreground">Ask the team to delete this store?</span>
          <Button type="button" variant="destructive" size="sm" loading={busy} onClick={() => void send()} className="min-h-11 md:min-h-8">Yes, request deletion</Button>
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setConfirming(false)} className="min-h-11 md:min-h-8">Cancel</Button>
        </div>
      ) : (
        <div>
          <Button type="button" variant="outline" size="sm" onClick={() => setConfirming(true)} className="min-h-11 md:min-h-8">Request store deletion</Button>
        </div>
      )}
    </div>
  );
}
