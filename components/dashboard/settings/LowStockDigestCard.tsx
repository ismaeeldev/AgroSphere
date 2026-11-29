"use client";

import { useEffect, useState } from "react";
import { toast } from "@/lib/toast";
import { FormSectionCard } from "@/components/dashboard/forms/FormCards";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";

// Module 12.2 (SRS 3.14.4) - Tenant.lowStockEmailDigestEnabled toggle (one consolidated daily email).
export function LowStockDigestCard() {
  const [state, setState] = useState<"loading" | "error" | "ready">("loading");
  const [enabled, setEnabled] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/dashboard/settings/low-stock-digest");
        const body = await res.json().catch(() => null);
        if (!res.ok) throw parseApiError(body);
        if (cancelled) return;
        setEnabled(!!body.enabled);
        setState("ready");
      } catch {
        if (!cancelled) setState("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function toggle(next: boolean) {
    setSaving(true);
    try {
      const res = await fetch("/api/dashboard/settings/low-stock-digest", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: next }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      setEnabled(next);
      const msg = next ? "Daily low-stock email turned on" : "Daily low-stock email turned off";
      setStatus(msg);
      toast.success(msg);
    } catch (err) {
      const msg = apiErrorMessage(err, "Couldn't save this setting — try again.");
      setStatus(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormSectionCard id="low-stock-digest" title="Low-stock email digest" description="Get one email a day listing the products that dropped to their low-stock level.">
        {state === "loading" && <Skeleton className="h-11 w-full" />}
        {state === "error" && (
          <p role="alert" className="text-sm text-destructive">
            Couldn&apos;t load this setting — refresh the page to try again.
          </p>
        )}
        {state === "ready" && (
          <div className="flex min-h-11 items-center gap-3.5 rounded-xl border border-border/80 bg-card/60 px-4 py-2.5 text-sm shadow-2xs backdrop-blur-xs transition-colors duration-150 hover:bg-muted/20 motion-reduce:transition-none" aria-busy={saving || undefined}>
            <Switch id="low-stock-digest-switch" checked={enabled} disabled={saving} onCheckedChange={(c) => void toggle(!!c)} />
            <label htmlFor="low-stock-digest-switch" className="flex-1 cursor-pointer self-stretch font-medium text-foreground leading-[2.75rem] sm:leading-normal sm:self-center">
              Email me a daily low-stock digest
            </label>
          </div>
        )}
        <span className="sr-only" role="status" aria-live="polite">
          {status}
        </span>
    </FormSectionCard>
  );
}
