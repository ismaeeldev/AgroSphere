"use client";

import { stepUpFetch } from "@/components/platform/step-up";
import { useEffect, useState } from "react";
import { toast } from "@/lib/toast";
import { handleSessionExpired } from "@/components/platform/settings/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// Module 13.1 - /super-admin/settings/billing (platform_owner only; the API enforces it again server-side).
interface Impact {
  midGrace: number;
  wouldSuspend: number;
}

export function BillingSettingsClient({ initialDays, initialImpact }: { initialDays: number; initialImpact: Impact }) {
  const [saved, setSaved] = useState(initialDays);
  const [value, setValue] = useState(String(initialDays));
  const [impact, setImpact] = useState<Impact>(initialImpact);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const n = Number(value);
  const valid = Number.isInteger(n) && n >= 1 && n <= 90;

  useEffect(() => {
    if (!valid) return;
    const ctl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/super-admin/billing/grace?days=${n}`, { signal: ctl.signal })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error("impact"))))
        .then((j) => setImpact(j.impact))
        .catch(() => undefined);
    }, 300);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [n, valid]);

  const dirty = valid && n !== saved;
  useEffect(() => {
    if (!dirty) return;
    const f = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", f);
    return () => window.removeEventListener("beforeunload", f);
  }, [dirty]);
  const plural = (c: number, one: string, many: string) => (c === 1 ? one : many);

  async function save() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await stepUpFetch("/api/super-admin/billing/grace", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ days: n }),
      });
      if (!res.ok) {
        if (handleSessionExpired(res.status)) return;
        const j = await res.json().catch(() => null);
        throw new Error(j?.message ?? "Could not save the grace period.");
      }
      setSaved(n);
      setOpen(false);
      toast.success(`Grace period set to ${n} ${plural(n, "day", "days")}.`);
    } catch (e) {
      const m = e instanceof Error ? e.message : "Could not save the grace period.";
      setError(m);
      toast.error(m);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="max-w-xl">
      <CardHeader>
        <CardTitle>Grace period</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor="grace-days">Days after a failed payment before auto-suspend</Label>
          <Input id="grace-days" type="number" inputMode="numeric" min={1} max={90} value={value} onChange={(e) => { setValue(e.target.value); setError(null); }} className="min-h-11 w-32" aria-invalid={!valid} aria-describedby={valid ? "grace-help" : "grace-help grace-err"} />
          {!valid && <p id="grace-err" className="text-sm text-destructive">Enter a whole number of days from 1 to 90.</p>}
          <p id="grace-help" className="text-sm text-muted-foreground">
            Whole days, 1 to 90. The clock starts at the invoice&apos;s first failed payment and is never reset by retries. Changes also apply to tenants already in their grace period.
          </p>
        </div>
        <p className="text-sm text-foreground" role="status">
          {impact.midGrace} {plural(impact.midGrace, "tenant is", "tenants are")} currently in their grace period
          {valid && n !== saved ? `; ${impact.wouldSuspend} would be suspended on the next hourly run with ${n} ${plural(n, "day", "days")}.` : "."}
        </p>
        {error && !open && <p className="text-sm text-destructive" role="alert">{error}</p>}
        <div>
          <Button type="button" className="min-h-11" disabled={!valid || n === saved} onClick={() => setOpen(true)}>
            Save grace period
          </Button>
        </div>
      </CardContent>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Change the grace period to {valid ? `${n} ${plural(n, "day", "days")}` : "a new value"}?</DialogTitle>
            <DialogDescription>
              This is a platform-wide policy and takes effect immediately. {impact.wouldSuspend > 0 && n < saved ? `${impact.wouldSuspend} ${plural(impact.wouldSuspend, "tenant would", "tenants would")} be suspended on the next run.` : "No tenant is suspended by this change right now."}
            </DialogDescription>
          </DialogHeader>
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => { setOpen(false); setError(null); }}>Cancel</Button>
            <Button type="button" className="min-h-11" disabled={busy} onClick={save}>{busy ? "Saving…" : "Confirm change"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
