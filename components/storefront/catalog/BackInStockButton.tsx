"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BellRing, Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { TOAST_DURATION } from "@/lib/toasts";
import { BACK_IN_STOCK_CONFIRMATION, BACK_IN_STOCK_UPGRADE_MESSAGE } from "@/lib/storefront/catalog-copy";
import { requestBackInStockAction } from "@/app/(storefront)/products/actions";

// Module 7.3 — "Notify when back in stock" STUB (SRS 3.14.8, Standard+). Replaces Add to Cart when
// `stock === 0`.
//
// PLAN-GATED, unlike WishlistButton: `enabled` is the page's server-side
// `requirePlan(tenantId, "standard")` result. On a Startup-tier store the button stays visible and
// clickable but only shows the upgrade-prompt toast. On Standard+ it captures the opt-in for real
// (a BackInStockRequest row). The client-side gate is only UX — requestBackInStockAction
// re-verifies the plan server-side, so bypassing this component writes nothing on a Startup store.
//
// Sending the actual "back in stock" email is SRS 3.14.8's own later module (stock-watch trigger).

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const BUTTON =
  "inline-flex items-center justify-center gap-3 px-8 h-14 rounded-full bg-primary-glass text-white text-lg font-bold shadow-lg hover:bg-primary-glass/90 transition-colors disabled:opacity-70";

export function BackInStockButton({
  productId,
  enabled,
  isCustomer,
  className,
}: {
  productId: string;
  /** Server-side plan check result (Standard+). */
  enabled: boolean;
  /** Logged-in storefront customer — recorded by account, no email needed. */
  isCustomer: boolean;
  className?: string;
}) {
  const router = useRouter();
  const emailId = useId();
  const errorId = useId();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, startTransition] = useTransition();

  function submit(emailValue?: string) {
    setError(null);
    startTransition(async () => {
      try {
        const result = await requestBackInStockAction({ productId, email: emailValue });
        if (result.ok) {
          setDone(true);
          setOpen(false);
          toast.success(BACK_IN_STOCK_CONFIRMATION, { duration: TOAST_DURATION.success });
          return;
        }
        if (result.error === "invalid_email") {
          setError(result.message);
          return;
        }
        if (result.error === "plan_upgrade_required") {
          toast.info(result.message, { duration: TOAST_DURATION.info });
          return;
        }
        toast.error(result.message, { duration: TOAST_DURATION.error });
        if (result.error === "in_stock" || result.error === "not_available") router.refresh();
      } catch {
        toast.error("Couldn't save your request — check your connection and try again.", { duration: TOAST_DURATION.error });
      }
    });
  }

  function onButtonClick() {
    if (!enabled) {
      toast.info(BACK_IN_STOCK_UPGRADE_MESSAGE, { duration: TOAST_DURATION.info });
      return;
    }
    if (isCustomer) submit();
    else setOpen(true);
  }

  if (done) {
    return (
      <p role="status" className={cn("inline-flex items-center gap-2 h-14 px-6 rounded-full bg-[color:var(--secondary)]/10 border border-[color:var(--secondary)]/30 text-[color:var(--primary)] font-semibold", className)}>
        <Check className="w-5 h-5" aria-hidden="true" />
        You&apos;re on the list — we&apos;ll email you when it&apos;s back.
      </p>
    );
  }

  if (open) {
    return (
      <form
        className={cn("w-full max-w-md space-y-2", className)}
        onSubmit={(e) => {
          e.preventDefault();
          submit(email);
        }}
        noValidate
      >
        <label htmlFor={emailId} className="block text-sm font-semibold text-foreground">
          Email me when this is back in stock
        </label>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            id={emailId}
            type="email"
            inputMode="email"
            autoComplete="email"
            autoFocus
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            className="h-12 flex-1 rounded-xl border border-border bg-card px-4 text-base text-foreground outline-none focus-visible:border-[color:var(--secondary)] focus-visible:ring-2 focus-visible:ring-[color:var(--secondary)]/30"
          />
          <button type="submit" disabled={pending} aria-busy={pending} className={cn(BUTTON, "h-12 px-6 text-base", FOCUS_RING)}>
            {pending ? <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" /> : <BellRing className="w-5 h-5" aria-hidden="true" />}
            Notify me
          </button>
        </div>
        {error && (
          <p id={errorId} role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        )}
        <button
          type="button"
          onClick={() => setOpen(false)}
          className={cn("text-sm text-muted-foreground underline-offset-4 hover:underline rounded", FOCUS_RING)}
        >
          Cancel
        </button>
      </form>
    );
  }

  return (
    <button type="button" onClick={onButtonClick} disabled={pending} aria-busy={pending} className={cn(BUTTON, FOCUS_RING, className)}>
      {pending ? <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" /> : <BellRing className="w-6 h-6" aria-hidden="true" />}
      Notify when back in stock
    </button>
  );
}
