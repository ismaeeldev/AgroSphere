"use client";

import { useId, useRef, useState } from "react";
import { FEE_COPY } from "@/lib/payments/fee-copy";
import { Loader2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { cn } from "@/lib/utils";
import { formatMoney } from "@/lib/orders/money";

// Module 8.5 (SRS 6.11) - the "Issue Refund" confirmation Dialog: full/partial radio, amount input
// pre-filled with what is still refundable, validated INLINE (before the destructive confirm can be
// pressed) against total - alreadyRefunded. The server re-validates against Stripe's own figure.

/** Minor-unit exponent of a currency (JPY 0, USD 2, KWD 3). */
export function currencyExponent(currency: string): number {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

function newRequestId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  }
}

export function validateRefundAmount(
  raw: string,
  remaining: number,
  refunded: number,
  total: number,
  currency: string,
): string | null {
  const trimmed = raw.trim();
  if (trimmed === "") return "Enter the amount to refund.";
  const n = Number(trimmed);
  if (!Number.isFinite(n)) return "Enter a valid amount, for example 12.50.";
  if (n <= 0) return "The refund must be greater than zero.";
  const exp = currencyExponent(currency);
  const pattern = exp === 0 ? /^\d+$/ : new RegExp(`^\\d+(\\.\\d{1,${exp}})?$`);
  if (!pattern.test(trimmed))
    return exp === 0
      ? "This currency has no decimal places - enter a whole number."
      : `Use at most ${exp} decimal places.`;
  const f = 10 ** exp;
  if (Math.round(n * f) > Math.round(remaining * f)) {
    return refunded > 0
      ? `You can refund at most ${formatMoney(remaining, currency)} more - ${formatMoney(refunded, currency)} of ${formatMoney(total, currency)} has already been refunded.`
      : `You can refund at most ${formatMoney(remaining, currency)} (the order total).`;
  }
  return null;
}

const FOCUS_RING =
  "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

interface RefundDialogProps {
  orderId: string;
  total: number;
  refundedAmount: number;
  remaining: number;
  currency: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmitted: (amount: number) => void;
}

export function RefundDialog(props: RefundDialogProps) {
  const [submitting, setSubmitting] = useState(false);
  return (
    <Dialog
      open={props.open}
      onOpenChange={(next) => !submitting && props.onOpenChange(next)}
    >
      <DialogContent>
        {/* Mounted only while open, so every opening starts from a fresh full-refund state. */}
        <RefundForm
          {...props}
          submitting={submitting}
          setSubmitting={setSubmitting}
        />
      </DialogContent>
    </Dialog>
  );
}

function RefundForm({
  orderId,
  total,
  refundedAmount,
  remaining,
  currency,
  onOpenChange,
  onSubmitted,
  submitting,
  setSubmitting,
}: RefundDialogProps & {
  submitting: boolean;
  setSubmitting: (v: boolean) => void;
}) {
  const uid = useId();
  const [mode, setMode] = useState<"full" | "partial">("full");
  const exp = currencyExponent(currency);
  const [amount, setAmount] = useState(remaining.toFixed(exp));
  // One token per dialog open (the form is mounted only while open) and REUSED on every retry, so a
  // retry after a lost response replays the first refund instead of creating a second one.
  const requestIdRef = useRef<string>(newRequestId());
  const inFlightRef = useRef(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const effective = mode === "full" ? remaining.toFixed(exp) : amount;
  const fieldError =
    mode === "partial"
      ? validateRefundAmount(amount, remaining, refundedAmount, total, currency)
      : null;
  const canConfirm =
    !submitting && fieldError === null && Number(effective) > 0;

  async function confirm() {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setSubmitting(true);
    setServerError(null);
    try {
      const res = await fetch(`/api/dashboard/orders/${orderId}/refund`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          mode === "full"
            ? { mode: "full", requestId: requestIdRef.current }
            : { mode: "partial", amount: Number(amount), requestId: requestIdRef.current },
        ),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      onSubmitted(
        typeof body?.amount === "number" ? body.amount : Number(effective),
      );
      onOpenChange(false);
    } catch (err) {
      const message = apiErrorMessage(
        err,
        "The refund may or may not have gone through. Check this order's refunded total before trying again - retrying from this dialog will not refund twice.",
      );
      setServerError(message);
      toast.error(message);
      inFlightRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Issue a refund</DialogTitle>
        <DialogDescription>
          Money is returned to the customer&apos;s original payment method and
          taken back from your Stripe balance. This can&apos;t be undone. {FEE_COPY.refundRule}
        </DialogDescription>
      </DialogHeader>

      <fieldset className="flex flex-col gap-2" disabled={submitting}>
        <legend className="sr-only">Refund type</legend>
        {(
          [
            ["full", `Full refund - ${formatMoney(remaining, currency)}`],
            ["partial", "Partial refund"],
          ] as const
        ).map(([value, label]) => (
          <label
            key={value}
            className={cn(
              "flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
              submitting && "cursor-not-allowed opacity-60",
            )}
          >
            <input
              type="radio"
              name={`${uid}-mode`}
              value={value}
              checked={mode === value}
              onChange={() => setMode(value)}
              className="size-4 accent-[var(--primary)]"
            />
            {label}
          </label>
        ))}
      </fieldset>

      {mode === "partial" && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${uid}-amount`}>Amount to refund ({currency})</Label>
          <Input
            id={`${uid}-amount`}
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            disabled={submitting}
            aria-invalid={fieldError !== null}
            aria-describedby={`${uid}-amount-help`}
            autoComplete="off"
            className={cn("h-11 font-mono md:h-10", FOCUS_RING)}
          />
          <p
            id={`${uid}-amount-help`}
            role={fieldError ? "alert" : undefined}
            className={cn(
              "text-xs",
              fieldError ? "text-destructive" : "text-muted-foreground",
            )}
          >
            {fieldError ??
              `Up to ${formatMoney(remaining, currency)} can still be refunded${refundedAmount > 0 ? ` (${formatMoney(refundedAmount, currency)} already refunded)` : ""}.`}
          </p>
        </div>
      )}

      {serverError && (
        <p
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {serverError}
        </p>
      )}

      <DialogFooter className="gap-2 sm:flex-row sm:justify-end">
        <Button
          variant="outline"
          onClick={() => onOpenChange(false)}
          disabled={submitting}
          className={FOCUS_RING}
        >
          Go back
        </Button>
        <Button
          variant="destructive"
          onClick={() => void confirm()}
          disabled={!canConfirm}
          className={cn(
            "min-w-36 bg-destructive text-destructive-foreground hover:bg-destructive/90",
            FOCUS_RING,
          )}
        >
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />{" "}
              Refunding…
            </>
          ) : (
            `Refund ${formatMoney(Number(effective) || 0, currency)}`
          )}
        </Button>
      </DialogFooter>
    </>
  );
}
