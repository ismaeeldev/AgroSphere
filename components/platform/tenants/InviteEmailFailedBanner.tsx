"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";

// Module 5.2's email-failure follow-up banner — the ONLY place an invite-email send failure is
// surfaced to an admin (never reported as the approval itself having failed). Dismissible;
// "Resend" calls the resend-invite recovery route, which clears Tenant.inviteEmailFailedAt on a
// successful send.
export function InviteEmailFailedBanner({ tenantId }: { tenantId: string }) {
  const router = useRouter();
  const [dismissed, setDismissed] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (dismissed) return null;

  async function handleResend() {
    setSending(true);
    setError(null);
    try {
      const res = await fetch(`/api/super-admin/tenants/${tenantId}/resend-invite`, { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.message ?? "Resend failed. Please try again.");
        return;
      }
      router.refresh();
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div
      role="alert"
      className="flex items-center justify-between gap-4 rounded-2xl border border-amber-300/80 bg-amber-50/90 p-4 text-amber-950 shadow-xs"
    >
      <div className="flex flex-col gap-1 text-sm">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="font-semibold text-amber-900">
            Store Provisioned · Merchant Invitation Email Delivery Failed:
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={handleResend}
            disabled={sending}
            className="rounded-xl border-amber-300 bg-white text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            {sending ? <Loader2 className="size-3.5 animate-spin" /> : "Resend Invite Email"}
          </Button>
        </div>
        {error && <p className="text-xs text-rose-700 font-medium">{error}</p>}
      </div>
      <button
        type="button"
        aria-label="Dismiss banner"
        onClick={() => setDismissed(true)}
        className="rounded-lg p-1.5 text-amber-700 hover:bg-amber-100 focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:outline-none transition-colors"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}
