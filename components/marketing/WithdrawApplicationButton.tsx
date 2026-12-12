"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// F-102: withdraw a pending application from the status page. Two steps (the first click only asks), so it cannot happen by accident.
export function WithdrawApplicationButton({ token }: { token: string }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function withdraw() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/get-started/withdraw", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(typeof body?.message === "string" ? body.message : "Could not withdraw the application.");
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  if (!asking) {
    return (
      <button type="button" onClick={() => setAsking(true)} className="mx-auto mt-2 flex min-h-11 w-fit items-center text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
        Withdraw this application
      </button>
    );
  }
  return (
    <div role="alertdialog" aria-label="Withdraw application" className="mt-6 rounded-xl border bg-muted/30 p-4 text-left text-sm">
      <p className="font-medium">Withdraw this application?</p>
      <p className="mt-1 text-muted-foreground">Your store name and address are released so you can apply again with corrected details. This cannot be undone.</p>
      {error && <p role="alert" className="mt-2 text-destructive">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => void withdraw()} disabled={busy} aria-busy={busy} className="inline-flex min-h-11 items-center rounded-full bg-destructive px-5 text-sm font-semibold text-white disabled:opacity-60">{busy ? "Withdrawing..." : "Yes, withdraw"}</button>
        <button type="button" autoFocus onClick={() => setAsking(false)} disabled={busy} className="inline-flex min-h-11 items-center rounded-full border px-5 text-sm font-medium">Keep it</button>
      </div>
    </div>
  );
}
