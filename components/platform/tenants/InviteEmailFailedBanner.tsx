"use client";

import { toast } from "@/lib/toast";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";

// Module 5.2's email-failure follow-up banner — the ONLY place an invite-email send failure is
// surfaced to an admin (never reported as the approval itself having failed). Dismissible;
// "Resend" calls the resend-invite recovery route, which clears Tenant.inviteEmailFailedAt on a
// successful send.
export function InviteEmailFailedBanner({
  tenantId,
  ownerEmail,
}: {
  tenantId: string;
  ownerEmail?: string | null;
}) {
  const router = useRouter();
  const [dismissed, setDismissed] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (dismissed) return null;

  async function handleResend() {
    if (sending) return;
    setSending(true);
    setError(null);
    try {
      const res = await fetch(`/api/super-admin/tenants/${tenantId}/resend-invite`, { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const m = body.message ?? "Resend failed. Please try again.";
        setError(m);
        toast.error(m);
        return;
      }
      toast.success("Invitation email sent again.");
      router.refresh();
    } catch {
      setError("Something went wrong. Please try again.");
      toast.error("Something went wrong. Please try again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div
      role="alert"
      className="flex items-center justify-between gap-4 rounded-lg border border-warning/50/80 bg-warning/15 p-4 text-foreground"
    >
      <div className="flex flex-col gap-1 text-sm">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="font-semibold text-foreground">
            Store provisioned, but the invitation email to {ownerEmail || "the owner"} failed to send.
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={handleResend}
            disabled={sending}
            className="min-h-11 rounded-md border-warning/50 bg-card text-xs font-semibold text-foreground hover:bg-warning/15 outline-none focus-visible:ring-2 focus-visible:ring-warning focus-visible:ring-offset-2"
          >
            {sending ? <Loader2 className="size-3.5 animate-spin" /> : "Resend Invite Email"}
          </Button>
        </div>
        {error && <p className="text-xs text-destructive font-medium">{error}</p>}
      </div>
      <button
        type="button"
        aria-label="Dismiss banner"
        onClick={() => setDismissed(true)}
        className="rounded-lg p-1.5 text-foreground hover:bg-warning/15 focus-visible:ring-2 focus-visible:ring-warning focus-visible:outline-none transition-colors"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}
