"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, CheckCircle2, Clock, Loader2, PackageCheck, PackageSearch, Truck, XCircle } from "lucide-react";
import { orderReference } from "@/lib/checkout/shared";
import { clearAttemptKey } from "@/lib/checkout/attempt-key";

// ============================================================================================
// Module 7.6 — /checkout/success's status shell. The order is only "confirmed" once Module 8's
// payment webhook has moved it pending -> payment_confirmed, which may land a moment AFTER Stripe
// redirects the browser here. So: "Confirming your order..." while polling
// GET /api/storefront/orders/[id]/status, then settle.
//
// BOUNDED: one request every POLL_INTERVAL_MS, at most MAX_POLLS requests / POLL_WINDOW_MS total —
// whichever comes first — then the "we'll email you" fallback. Never an infinite spinner. Requests
// are sequential (setTimeout chained AFTER each response, never setInterval, so a slow response can
// never stack overlapping requests), and unmounting clears the pending timer and aborts the
// in-flight fetch (no leaked timers, no setState after unmount).
//
// Until Module 8 exists every order stays `pending`, so this page always ends on the fallback —
// expected (see the status route's comment), not a bug.
// ============================================================================================

export const POLL_INTERVAL_MS = 1500;
export const POLL_WINDOW_MS = 10_000;
export const MAX_POLLS = 7;

type Phase = "confirming" | "confirmed" | "failed" | "attention" | "closed" | "fallback" | "not_found";

function phaseFor(status: string): Phase | null {
  switch (status) {
    case "pending":
      return null; // keep polling
    case "payment_failed":
      return "failed";
    case "cancelled":
    case "refunded":
      return "closed"; // F-2440: the order is closed, so it is never described as received
    case "payment_confirmed_oversold":
    case "disputed":
      return "attention";
    default:
      return "confirmed"; // payment_confirmed, processing, shipped, delivered
  }
}

export function CheckoutSuccessStatus({ orderId }: { orderId: string }) {
  const [phase, setPhase] = useState<Phase>("confirming");

  // F-2400: the attempt key now survives the redirect to Stripe (so Back + Pay again reuses it and cannot create a second order).
  // It is cleared here, once the customer has actually come back from a payment.
  useEffect(() => {
    clearAttemptKey();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let polls = 0;
    const startedAt = Date.now();
    // ABSOLUTE deadline, independent of response latency: a slow or hung status request must not
    // stretch the spinner past the window (fetch itself has no timeout). At the deadline, abort
    // whatever is in flight and settle on the fallback.
    const deadline = setTimeout(() => {
      controller.abort();
      if (timer) clearTimeout(timer);
      setPhase((p) => (p === "confirming" ? "fallback" : p));
    }, POLL_WINDOW_MS);

    const settleOrContinue = () => {
      if (controller.signal.aborted) return;
      const elapsedAfterNextWait = Date.now() - startedAt + POLL_INTERVAL_MS;
      if (polls >= MAX_POLLS || elapsedAfterNextWait > POLL_WINDOW_MS) {
        setPhase("fallback");
        return;
      }
      timer = setTimeout(poll, POLL_INTERVAL_MS);
    };

    async function poll() {
      polls += 1;
      try {
        const res = await fetch(`/api/storefront/orders/${encodeURIComponent(orderId)}/status`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (res.status === 404) {
          setPhase("not_found");
          return;
        }
        if (res.ok) {
          const body = (await res.json()) as { status?: string };
          const next = typeof body.status === "string" ? phaseFor(body.status) : null;
          if (next) {
            setPhase(next);
            return;
          }
        }
      } catch {
        if (controller.signal.aborted) return;
        // A transient network error is just one more unanswered poll — the window still bounds it.
      }
      settleOrContinue();
    }

    void poll();
    return () => {
      controller.abort();
      clearTimeout(deadline);
      if (timer) clearTimeout(timer);
    };
  }, [orderId]);

  const ref = orderReference(orderId);

  const content: Record<Phase, { icon: React.ReactNode; title: string; body: string }> = {
    confirming: {
      icon: <Loader2 className="size-10 animate-spin text-muted-foreground" aria-hidden="true" />,
      title: "Confirming your order…",
      body: "This usually takes just a few seconds. Please keep this page open.",
    },
    confirmed: {
      icon: <CheckCircle2 className="size-10 text-success-ink" aria-hidden="true" />,
      title: "Thank you — your order is confirmed",
      body: "We've received your payment. You'll get an email when your order ships.",
    },
    fallback: {
      icon: <Clock className="size-10 text-muted-foreground" aria-hidden="true" />,
      title: "Thank you — we've received your order",
      body: "Your payment confirmation is taking a little longer than usual. You don't need to do anything — we'll email you as soon as it's confirmed.",
    },
    failed: {
      icon: <XCircle className="size-10 text-destructive" aria-hidden="true" />,
      title: "Your payment didn't go through",
      body: "No order was placed. Your cart is still saved — you can try checking out again.",
    },
    closed: {
      icon: <XCircle className="size-10 text-muted-foreground" aria-hidden="true" />,
      title: "This order is closed",
      body: "It will not be fulfilled. If you were charged, the payment is refunded to your card. The store can answer any questions by email.",
    },
    attention: {
      icon: <PackageSearch className="size-10 text-warning-ink" aria-hidden="true" />,
      title: "We've received your order",
      body: "The store needs to review something about this order and will contact you by email shortly.",
    },
    not_found: {
      icon: <PackageSearch className="size-10 text-muted-foreground" aria-hidden="true" />,
      title: "We couldn't find this order",
      body: "Check that you're signed in to the account you checked out with.",
    },
  };
  const c = content[phase];
  const tone = phase === "confirmed" ? "success" : phase === "failed" ? "danger" : phase === "attention" ? "warn" : "neutral";
  const TONE: Record<string, string> = {
    success: "bg-success/15 text-success-ink ring-success/30",
    danger: "bg-destructive/10 text-destructive ring-destructive/25",
    warn: "bg-warning/20 text-warning-ink ring-warning/40",
    neutral: "bg-muted text-muted-foreground ring-border",
  };
  // What happens next (only for a good outcome): paid -> packed -> on the way.
  const steps = [
    { label: "Order placed", icon: Check, done: true },
    { label: phase === "confirmed" ? "Payment confirmed" : "Confirming payment", icon: PackageCheck, done: phase === "confirmed" },
    { label: "On its way", icon: Truck, done: false },
  ];
  const showSteps = phase === "confirming" || phase === "confirmed" || phase === "fallback";

  return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-5 overflow-hidden rounded-[28px] border bg-card p-7 text-center text-card-foreground shadow-[0_24px_56px_-30px_rgba(15,42,20,0.45)] animate-in fade-in-0 zoom-in-95 slide-in-from-bottom-3 duration-500 motion-reduce:animate-none sm:p-10">
      <div key={phase} aria-hidden="true" className={`relative flex size-20 items-center justify-center rounded-3xl ring-1 animate-in zoom-in-50 fade-in-0 duration-500 [animation-timing-function:cubic-bezier(0.34,1.56,0.64,1)] motion-reduce:animate-none ${TONE[tone]}`}>
        {phase === "confirmed" && <span className="absolute inset-0 rounded-3xl bg-success/20 animate-ping motion-reduce:hidden [animation-iteration-count:2]" />}
        <span className="relative [&>svg]:size-10">{c.icon}</span>
      </div>
      <div role="status" aria-live="polite" className="flex flex-col gap-2">
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{c.title}</h1>
        <p className="mx-auto max-w-md text-[0.9375rem] leading-relaxed text-muted-foreground">{c.body}</p>
      </div>
      {phase !== "not_found" && (
        <p className="rounded-full border bg-muted/60 px-4 py-1.5 text-sm">
          Order <span className="font-mono font-semibold">{ref}</span>
        </p>
      )}
      {showSteps && (
        <ol aria-label="What happens next" className="mt-1 flex w-full max-w-md items-start justify-between gap-2 text-xs">
          {steps.map((st, i) => (
            <li key={st.label} className="flex flex-1 flex-col items-center gap-2">
              <span className={`flex size-9 items-center justify-center rounded-full transition-colors duration-500 ${st.done ? "bg-primary text-primary-foreground" : i === steps.findIndex((x) => !x.done) ? "bg-primary/10 text-primary-ink ring-2 ring-primary/30" : "bg-muted text-muted-foreground"}`}>
                {i === steps.findIndex((x) => !x.done) && phase === "confirming" ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <st.icon className="size-4" aria-hidden="true" />}
              </span>
              <span className={st.done ? "font-semibold text-foreground" : "text-muted-foreground"}>{st.label}</span>
            </li>
          ))}
        </ol>
      )}
      {phase !== "confirming" && (
        <div className="mt-1 flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:justify-center animate-in fade-in-0 slide-in-from-bottom-2 duration-500 motion-reduce:animate-none">
          {phase === "failed" ? (
            <Link href="/checkout" className="inline-flex min-h-12 items-center justify-center rounded-2xl bg-[color:var(--primary)] px-6 text-sm font-bold text-primary-foreground shadow-lg shadow-primary/25 outline-none transition-[transform,opacity] duration-300 hover:opacity-90 active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none">
              Try again
            </Link>
          ) : (
            <Link href="/products" className="inline-flex min-h-12 items-center justify-center rounded-2xl bg-[color:var(--primary)] px-6 text-sm font-bold text-primary-foreground shadow-lg shadow-primary/25 outline-none transition-[transform,opacity] duration-300 hover:opacity-90 active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none">
              Continue shopping
            </Link>
          )}
          <Link href={phase === "not_found" ? "/profile" : `/profile/orders/${encodeURIComponent(orderId)}`} className="inline-flex min-h-12 items-center justify-center rounded-2xl border px-6 text-sm font-semibold outline-none transition-[transform,background-color] duration-300 hover:bg-muted active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none">
            {phase === "not_found" ? "My account" : "View order and track"}
          </Link>
        </div>
      )}
    </div>
  );
}
