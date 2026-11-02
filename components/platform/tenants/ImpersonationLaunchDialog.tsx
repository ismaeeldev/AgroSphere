"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";

// Mirrors ReviewChecklist.tsx's reject-dialog pattern (Module 5.2) — same Dialog/Textarea
// composition, same fetch/loading/error shape — for a required free-text reason before a
// consequential action. min 10 characters, per the UI Reference, to discourage a meaningless
// placeholder reason for one of the highest-blast-radius actions in the platform.
export function ImpersonationLaunchDialog({ tenantId }: { tenantId: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleLaunch() {
    setLaunching(true);
    setError(null);
    try {
      const res = await fetch(`/api/super-admin/tenants/${tenantId}/impersonate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body.message ?? "Could not start impersonation.");
        return;
      }
      // Hard navigation, not router.push() — this crosses from the Super Admin shell's
      // platform-auth session into the Dashboard's tenant-auth session (two genuinely separate
      // NextAuth configs/cookie namespaces, Module 3.1), so there is no client Router Cache entry
      // that could possibly be valid here to begin with, unlike the cross-session-cache bypass
      // found during Module 5.1's audit — a full navigation is simply correct, not a workaround.
      window.location.href = body.redirectTo ?? `https://${body.subdomain}.agrosphere.com/dashboard`;
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setLaunching(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button variant="outline" size="sm" className="w-full justify-start rounded-xl border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            Impersonate Store Session
          </Button>
        }
      />
      <DialogContent className="rounded-2xl">
        <DialogHeader>
          <DialogTitle className="font-heading font-bold text-slate-900">Start Tenant Impersonation</DialogTitle>
          <DialogDescription>
            You&apos;ll get a 30-minute, read-only view of this tenant&apos;s Dashboard. Every launch is cryptographically audited and logged with your stated operational reason.
          </DialogDescription>
        </DialogHeader>
        <Textarea
          aria-label="Operational reason for impersonation"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="State your operational or support reason (min 10 characters)..."
          minLength={10}
          rows={4}
          autoFocus
          className="rounded-xl border-slate-200"
        />
        {error && <p className="text-sm text-destructive font-medium">{error}</p>}
        <DialogFooter>
          <Button
            disabled={launching || reason.trim().length < 10}
            onClick={handleLaunch}
            className="rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-semibold"
          >
            {launching ? <Loader2 className="size-4 animate-spin" /> : "Launch Storefront Dashboard"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
