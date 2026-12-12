"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// F-102: correct the owner email or plan of a pending application from the status page.
const PLANS = [
  { value: "startup", label: "Startup" },
  { value: "standard", label: "Standard" },
  { value: "business", label: "Business" },
] as const;

export function EditApplicationForm({ token, ownerEmail, plan }: { token: string; ownerEmail: string | null; plan: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState(ownerEmail ?? "");
  const [selected, setSelected] = useState(plan);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const body: Record<string, string> = { token };
    if (email.trim().toLowerCase() !== (ownerEmail ?? "").toLowerCase()) body.ownerEmail = email.trim();
    if (selected !== plan) body.plan = selected;
    if (Object.keys(body).length === 1) { setError("Change the email or the plan first."); return; }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/get-started/update", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(typeof data?.message === "string" ? data.message : "Could not update the application.");
      setDone(data?.emailChanged ? "Saved. We sent a new status link to the new email address." : "Saved.");
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <div className="mt-6 text-center">
        {done && <p role="status" className="mb-2 text-sm text-foreground">{done}</p>}
        <button type="button" onClick={() => { setOpen(true); setDone(null); }} className="mx-auto inline-flex min-h-11 items-center rounded-full border border-border px-5 text-sm font-medium text-primary-ink outline-none transition-colors hover:bg-secondary/10 focus-visible:ring-2 focus-visible:ring-ring">
          Change owner email or plan
        </button>
      </div>
    );
  }
  return (
    <form onSubmit={save} aria-label="Change application details" className="mt-6 rounded-xl border bg-muted/30 p-4 text-left text-sm">
      <label htmlFor="app-owner-email" className="font-medium">Owner email</label>
      <input id="app-owner-email" type="email" value={email} maxLength={254} required onChange={(e) => setEmail(e.target.value)} className="mt-1 block min-h-11 w-full rounded-md border bg-background px-3" />
      <label htmlFor="app-plan" className="mt-3 block font-medium">Plan</label>
      <select id="app-plan" value={selected} onChange={(e) => setSelected(e.target.value)} className="mt-1 block min-h-11 w-full rounded-md border bg-background px-3">
        {PLANS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
      </select>
      {error && <p role="alert" className="mt-2 text-destructive">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="submit" disabled={busy} aria-busy={busy} className="inline-flex min-h-11 items-center rounded-full bg-brand-action px-5 text-sm font-semibold text-white disabled:opacity-60">{busy ? "Saving..." : "Save changes"}</button>
        <button type="button" onClick={() => setOpen(false)} disabled={busy} className="inline-flex min-h-11 items-center rounded-full border px-5 text-sm font-medium">Cancel</button>
      </div>
    </form>
  );
}
