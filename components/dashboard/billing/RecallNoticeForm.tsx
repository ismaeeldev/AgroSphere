"use client";

import { useState } from "react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { apiErrorMessage as errorMessage, parseApiError } from "@/lib/api-error";
import { RECALL_MESSAGE_MAX, RECALL_MESSAGE_MIN } from "@/lib/orders/recall-notice-limits";

// F-1114: email a safety notice to every buyer of a lot. Two steps on purpose: nothing is sent until the owner ticks the confirmation.
export function RecallNoticeForm() {
  const [lot, setLot] = useState("");
  const [message, setMessage] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const ready = lot.trim().length > 0 && message.trim().length >= RECALL_MESSAGE_MIN && confirm && !busy;

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    try {
      const res = await fetch("/api/dashboard/orders/recall/notify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lot: lot.trim(), message: message.trim(), confirm: true }) });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      toast.success(`Notice sent to ${body.sent} of ${body.recipients} buyers${body.failed ? ` (${body.failed} could not be delivered)` : ""}.${typeof body.totalNotified === "number" ? ` ${body.totalNotified} customers are now recorded as notified for this lot.` : ""}`);
      setMessage("");
      setConfirm(false);
    } catch (err) {
      toast.error(errorMessage(err, "Could not send the notice."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={send} className="flex flex-col gap-3 rounded-xl border border-border/80 bg-muted/15 p-4 shadow-2xs backdrop-blur-xs" aria-label="Send a recall notice">
      <h3 className="text-sm font-semibold text-foreground">Email a safety notice to the buyers of a lot</h3>
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground/80">Lot / batch number</span>
        <Input value={lot} maxLength={60} onChange={(e) => setLot(e.target.value)} className="min-h-11 rounded-xl border-border/80 bg-background/80 shadow-2xs transition-colors focus:bg-background md:min-h-9" />
      </label>
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground/80">Message to the buyers</span>
        <Textarea rows={4} value={message} maxLength={RECALL_MESSAGE_MAX} onChange={(e) => setMessage(e.target.value)} className="rounded-xl border-border/80 bg-background/80 shadow-2xs transition-colors focus:bg-background" />
        <span className="text-xs text-muted-foreground">Say what is wrong and what they must do (stop using it, return it, contact you). The lot and product names are added automatically.</span>
      </label>
      <label className="flex items-start gap-2.5 text-sm">
        <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} className="mt-0.5 size-4 rounded border-border" />
        <span className="text-foreground/90">I understand this emails every buyer of this lot now and cannot be undone.</span>
      </label>
      <div className="pt-1">
        <Button type="submit" variant="destructive" disabled={!ready} aria-busy={busy} className="min-h-11 rounded-xl shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none md:min-h-9">{busy ? "Sending..." : "Send notice"}</Button>
      </div>
    </form>
  );
}
