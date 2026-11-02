"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>Low-stock email digest</CardTitle>
        <CardDescription>Get one email a day listing the products that dropped to their low-stock level.</CardDescription>
      </CardHeader>
      <CardContent>
        {state === "loading" && <Skeleton className="h-11 w-full" />}
        {state === "error" && (
          <p role="alert" className="text-sm text-destructive">
            Couldn&apos;t load this setting — refresh the page to try again.
          </p>
        )}
        {state === "ready" && (
          <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
            <input
              type="checkbox"
              checked={enabled}
              disabled={saving}
              onChange={(e) => void toggle(e.target.checked)}
              className="h-5 w-5 accent-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            />
            <span>Email me a daily low-stock digest</span>
          </label>
        )}
        <span className="sr-only" role="status" aria-live="polite">
          {status}
        </span>
      </CardContent>
    </Card>
  );
}
