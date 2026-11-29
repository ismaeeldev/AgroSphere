"use client";

import { stepUpFetch } from "@/components/platform/step-up";
import { toast } from "@/lib/toast";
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
    if (launching) return;
    setLaunching(true);
    setError(null);
    try {
      const res = await stepUpFetch(`/api/super-admin/tenants/${tenantId}/impersonate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const m = body.message ?? "Could not start impersonation.";
        setError(m);
        toast.error(m);
        return;
      }
      // Hard navigation, not router.push() — this crosses from the Super Admin shell's
      // platform-auth session into the Dashboard's tenant-auth session (two genuinely separate
      // NextAuth configs/cookie namespaces, Module 3.1), so there is no client Router Cache entry
      // that could possibly be valid here to begin with, unlike the cross-session-cache bypass
      // found during Module 5.1's audit — a full navigation is simply correct, not a workaround.
      if (!body.redirectTo) {
        setError("The server did not return a launch link. Please try again.");
        toast.error("The server did not return a launch link. Please try again.");
        return;
      }
      toast.success("Opening the tenant dashboard in read-only impersonation mode.");
      window.location.href = body.redirectTo;
    } catch {
      setError("Something went wrong. Please try again.");
      toast.error("Something went wrong. Please try again.");
    } finally {
      setLaunching(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button variant="outline" size="sm" className="min-h-11 w-full justify-start rounded-md border-input text-xs font-semibold text-foreground hover:bg-muted">
            Impersonate Store Session
          </Button>
        }
      />
      <DialogContent className="rounded-lg">
        <DialogHeader>
          <DialogTitle className="font-heading font-bold text-foreground">Start Tenant Impersonation</DialogTitle>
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
          maxLength={2000}
          rows={4}
          autoFocus
          className="rounded-md border-input"
        />
        <div className="flex items-center justify-between text-xs" aria-live="polite">
          <span className={reason.trim().length > 0 && reason.trim().length < 10 ? "text-destructive font-medium" : "text-muted-foreground"}>
            {reason.trim().length < 10 ? `Reason must be at least 10 characters (${10 - reason.trim().length} more needed).` : "Reason looks good."}
          </span>
          <span className="tabular-nums text-muted-foreground">{reason.trim().length}/10 min</span>
        </div>
        {error && <p className="text-sm text-destructive font-medium">{error}</p>}
        <DialogFooter>
          <Button
            disabled={launching || reason.trim().length < 10}
            onClick={handleLaunch}
            className="rounded-md bg-primary text-primary-foreground hover:bg-primary/90 font-semibold"
          >
            {launching ? <Loader2 className="size-4 animate-spin" /> : "Open tenant Dashboard (read-only)"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
