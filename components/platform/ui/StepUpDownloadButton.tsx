"use client";

import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { stepUpFetch } from "@/components/platform/step-up";
import { TOAST_DURATION } from "@/lib/toasts";

/** Download from a step-up-gated GET route. A plain <a href> would land the operator on a raw JSON 403 when the 10-minute
 *  step-up has lapsed; this goes through stepUpFetch (StepUpHost dialog, one retry) and saves the blob. */
export function StepUpDownloadButton({ href, filename, label = "Export CSV" }: { href: string; filename: string; label?: string }) {
  const [busy, setBusy] = useState(false);
  async function run() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await stepUpFetch(href);
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.message ?? "Could not export. Try again.");
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success("Export downloaded.", { duration: TOAST_DURATION.success });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not export. Try again.", { duration: TOAST_DURATION.error });
    } finally {
      setBusy(false);
    }
  }
  return (
    <button type="button" onClick={() => void run()} disabled={busy} className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border bg-background px-4 text-sm font-medium outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60">
      {busy ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Download className="size-4" aria-hidden="true" />}
      {label}
    </button>
  );
}
