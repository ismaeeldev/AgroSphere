"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Check, FlaskConical, Loader2, Lock, ShieldCheck, ShoppingBag, Sparkles } from "lucide-react";

// Small presentational pieces for the checkout page: the step indicator, the demo-store notice, and the "taking you to secure payment" overlay.

const STEPS = ["Cart", "Delivery & review", "Secure payment"] as const;

/** Where the customer is: the cart is done, delivery & review is the page they are on, payment happens on Stripe next. */
export function CheckoutSteps() {
  return (
    <ol aria-label="Checkout progress" className="mb-7 flex items-center gap-2 text-sm sm:gap-3">
      {STEPS.map((label, i) => {
        const done = i === 0;
        const current = i === 1;
        return (
          <li key={label} className="flex min-w-0 items-center gap-2 sm:gap-3" aria-current={current ? "step" : undefined}>
            <span
              className={`flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-colors ${
                done ? "bg-primary text-primary-foreground" : current ? "bg-primary/15 text-primary-ink ring-2 ring-primary/40" : "bg-muted text-muted-foreground"
              }`}
            >
              {done ? <Check className="size-4" aria-hidden="true" /> : i + 1}
            </span>
            <span className={`truncate font-medium ${current ? "text-foreground" : "hidden text-muted-foreground sm:inline"} ${done ? "sm:text-foreground/80" : ""}`}>{label}</span>
            {i < STEPS.length - 1 && <span aria-hidden="true" className={`h-px w-5 shrink-0 sm:w-10 ${done ? "bg-primary/50" : "bg-border"}`} />}
          </li>
        );
      })}
    </ol>
  );
}

/** Shown INSTEAD of the generic "payments paused" card on the public demo store: it explains why, and keeps the rest of checkout usable. */
export function DemoStoreNotice({ storeName }: { storeName: string }) {
  return (
    <section aria-labelledby="demo-payments-heading" data-testid="payments-paused" data-demo-store="true" className="relative overflow-hidden rounded-3xl border border-primary/25 bg-gradient-to-br from-primary/10 via-card to-secondary/10 p-5 shadow-sm sm:p-6">
      <div className="flex items-start gap-4">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary-ink ring-1 ring-primary/25" aria-hidden="true">
          <FlaskConical className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-primary-ink">Demo store</p>
          <h2 id="demo-payments-heading" className="mt-1 text-lg font-bold tracking-tight sm:text-xl">
            Payments are switched off here
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            {storeName} is a demonstration, so no payment can be made and no order is placed. Everything else works as it would in a real store: you can fill in your delivery details and see exactly how checkout flows.
            Stores built on AgroSphere take card payments securely through Stripe at this step.
          </p>
          <div className="mt-4 flex flex-wrap gap-2.5">
            <Link href="/products" className="inline-flex min-h-11 items-center gap-2 rounded-xl border bg-background px-4 text-sm font-semibold outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
              <ShoppingBag className="size-4" aria-hidden="true" />
              Keep browsing
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

const PAY_STEPS = ["Checking your order", "Reserving your items", "Opening secure payment"] as const;

/** Full-screen, calm hand-off while the payment session is created and the browser moves to Stripe. It only ever shows while a payment attempt is in flight. */
export function PayingOverlay({ open }: { open: boolean }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!open) return;
    const t1 = window.setTimeout(() => setStep(1), 900);
    const t2 = window.setTimeout(() => setStep(2), 2000);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      setStep(0);
    };
  }, [open]);
  if (!open) return null;
  return (
    <div role="alertdialog" aria-modal="true" aria-live="assertive" aria-labelledby="paying-title" className="fixed inset-0 z-[110] flex items-center justify-center bg-background/80 p-6 backdrop-blur-md animate-in fade-in-0 duration-300 motion-reduce:animate-none">
      <div className="w-full max-w-sm rounded-3xl border bg-card p-7 text-center shadow-[0_30px_80px_-20px_rgb(15_23_42/0.45)] animate-in zoom-in-95 slide-in-from-bottom-3 duration-500 motion-reduce:animate-none">
        <span className="relative mx-auto flex size-16 items-center justify-center rounded-2xl bg-primary/10 text-primary-ink">
          <span className="absolute inset-0 animate-ping rounded-2xl bg-primary/15 motion-reduce:hidden" aria-hidden="true" />
          <Lock className="relative size-7" aria-hidden="true" />
        </span>
        <h2 id="paying-title" className="mt-5 text-xl font-bold tracking-tight">Taking you to secure payment</h2>
        <p className="mt-1.5 text-sm text-muted-foreground">Please keep this page open. You won&apos;t be charged until you confirm on the next page.</p>
        <ul className="mt-6 space-y-3 text-left text-sm">
          {PAY_STEPS.map((label, i) => (
            <li key={label} className={`flex items-center gap-3 transition-opacity duration-300 ${i > step ? "opacity-40" : "opacity-100"}`}>
              <span className={`flex size-6 shrink-0 items-center justify-center rounded-full ${i < step ? "bg-primary text-primary-foreground" : "bg-primary/10 text-primary-ink"}`}>
                {i < step ? <Check className="size-3.5" aria-hidden="true" /> : i === step ? <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />}
              </span>
              <span className={i === step ? "font-semibold" : ""}>{label}</span>
            </li>
          ))}
        </ul>
        <p className="mt-6 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
          <ShieldCheck className="size-3.5 text-primary-ink" aria-hidden="true" /> Payments are processed securely by Stripe
        </p>
      </div>
    </div>
  );
}

/** Reassurance chips under the pay button. */
export function SecureChips() {
  return (
    <ul className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground" aria-label="Why checkout is safe">
      <li className="inline-flex items-center gap-1.5"><Lock className="size-3.5 text-primary-ink" aria-hidden="true" />Encrypted</li>
      <li className="inline-flex items-center gap-1.5"><ShieldCheck className="size-3.5 text-primary-ink" aria-hidden="true" />Card details never stored here</li>
      <li className="inline-flex items-center gap-1.5"><Sparkles className="size-3.5 text-primary-ink" aria-hidden="true" />No charge until you confirm</li>
    </ul>
  );
}
