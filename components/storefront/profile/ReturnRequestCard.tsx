"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { CheckCircle2, Loader2, Undo2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { TOAST_DURATION } from "@/lib/toasts";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { REFUND_TIMING_NOTE } from "@/lib/orders/refund-timing";
import { mapApiErrorToFields } from "@/lib/form-errors";
import { RETURN_NOTE_MAX, RETURN_REASONS, RETURN_STATUS_LABELS, type ReturnStatus } from "@/lib/store-policies/shared";

// SF2: "Return or refund" card on the order detail page. Reason list + note; eligibility comes from the server (status, window).
// The server re-checks everything on submit, so this card is convenience only.

export type ReturnCardState =
  | { kind: "form"; daysLeft: number }
  | { kind: "submitted"; status: ReturnStatus; reasonLabel: string; createdAt: string; staffNote: string }
  | { kind: "closed"; message: string };

export function ReturnRequestCard({ orderId, initial, hasPolicy }: { orderId: string; initial: ReturnCardState; hasPolicy: boolean }) {
  const [state, setState] = useState<ReturnCardState>(initial);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setErrors({});
    setFormError(null);
    try {
      const res = await fetch(`/api/storefront/profile/orders/${encodeURIComponent(orderId)}/return`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(30000),
        body: JSON.stringify({ reason, note }),
      });
      if (res.status === 401) {
        toast.error("Your session has expired - please sign in again.", { duration: TOAST_DURATION.error });
        window.location.assign(`/login?returnTo=${encodeURIComponent(`/profile/orders/${orderId}`)}`);
        return;
      }
      const body = await res.json().catch(() => null);
      if (res.ok) {
        const label = RETURN_REASONS.find((r) => r.code === reason)?.label ?? reason;
        setState({ kind: "submitted", status: "new", reasonLabel: label, createdAt: new Date().toISOString(), staffNote: "" });
        toast.success("Return request sent. The store will email you.", { duration: TOAST_DURATION.success });
        return;
      }
      const mapped = mapApiErrorToFields(body);
      setErrors(mapped.fields);
      if (Object.keys(mapped.fields).length === 0) setFormError(mapped.error.message);
    } catch {
      setFormError("We could not reach the store. Check your connection and try again. Nothing was sent twice.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="return-heading" className="rounded-2xl border bg-card p-5 shadow-sm sm:p-6" data-testid="return-card">
      <h2 id="return-heading" className="flex items-center gap-2 text-base font-semibold">
        <Undo2 className="size-4 text-muted-foreground" aria-hidden="true" />
        Return or refund
      </h2>
      {state.kind === "submitted" && (
        <div className="mt-3 text-sm" role="status">
          <p className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="size-4 text-success-ink" aria-hidden="true" />
            Request {RETURN_STATUS_LABELS[state.status].toLowerCase()}
          </p>
          <p className="mt-1 text-muted-foreground">Reason: {state.reasonLabel}. The store will email you with the outcome. {REFUND_TIMING_NOTE}</p>
          {state.staffNote && <p className="mt-1 text-muted-foreground">Note from the store: {state.staffNote}</p>}
        </div>
      )}
      {state.kind === "closed" && (
        <p className="mt-3 text-sm text-muted-foreground">
          {state.message}{" "}
          {hasPolicy && (
            <Link href="/returns" className="font-medium text-primary-ink underline underline-offset-4">
              Read the returns policy
            </Link>
          )}
        </p>
      )}
      {state.kind === "form" && (
        <form onSubmit={submit} noValidate className="mt-3 grid gap-4">
          <p className="text-sm text-muted-foreground">
            Something wrong with this order? Tell the store. You can ask within {state.daysLeft} more {state.daysLeft === 1 ? "day" : "days"}.{" "}
            {hasPolicy && (
              <Link href="/returns" className="font-medium text-primary-ink underline underline-offset-4">
                Returns policy
              </Link>
            )}
          </p>
          <p className="text-sm text-muted-foreground">{REFUND_TIMING_NOTE}</p>
          <fieldset className="grid gap-1" aria-describedby={errors.reason ? "return-reason-err" : undefined}>
            <legend className="text-sm font-medium">Why are you returning it?</legend>
            {RETURN_REASONS.map((r) => (
              <label key={r.code} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
                <input type="radio" name="return-reason" value={r.code} checked={reason === r.code} onChange={() => setReason(r.code)} className="size-5 accent-[color:var(--primary)]" />
                {r.label}
              </label>
            ))}
            {errors.reason && (
              <p id="return-reason-err" role="alert" className="text-sm text-destructive">
                {errors.reason}
              </p>
            )}
          </fieldset>
          <div className="grid gap-1.5">
            <Label htmlFor="return-note">Details (optional)</Label>
            <Textarea id="return-note" rows={3} maxLength={RETURN_NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} aria-invalid={!!errors.note} aria-describedby={errors.note ? "return-note-err" : undefined} />
            {errors.note && (
              <p id="return-note-err" role="alert" className="text-sm text-destructive">
                {errors.note}
              </p>
            )}
          </div>
          {formError && (
            <p role="alert" className="text-sm text-destructive">
              {formError}
            </p>
          )}
          <div>
            <Button type="submit" className="min-h-11 md:min-h-0" disabled={busy}>
              {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
              Send return request
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
