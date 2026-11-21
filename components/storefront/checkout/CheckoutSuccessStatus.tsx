"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Clock, Loader2, PackageSearch, XCircle } from "lucide-react";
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

type Phase = "confirming" | "confirmed" | "failed" | "attention" | "fallback" | "not_found";

function phaseFor(status: string): Phase | null {
  switch (status) {
    case "pending":
      return null; // keep polling
    case "payment_failed":
      return "failed";
    case "payment_confirmed_oversold":
    case "cancelled":
    case "refunded":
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

  return (
    <div className="mx-auto flex max-w-lg flex-col items-center gap-4 rounded-xl border bg-card p-6 text-center text-card-foreground shadow-sm sm:p-10">
      <div aria-hidden="true">{c.icon}</div>
      <div role="status" aria-live="polite" className="flex flex-col gap-2">
        <h1 className="text-xl font-semibold sm:text-2xl">{c.title}</h1>
        <p className="text-sm text-muted-foreground">{c.body}</p>
      </div>
      {phase !== "not_found" && (
        <p className="rounded-full bg-muted px-3 py-1 text-sm">
          Order <span className="font-mono font-semibold">{ref}</span>
        </p>
      )}
      {phase !== "confirming" && (
        <div className="mt-2 flex flex-wrap justify-center gap-3">
          {phase === "failed" ? (
            <Link
              href="/checkout"
              className="inline-flex min-h-11 items-center rounded-lg bg-[color:var(--primary)] px-5 text-sm font-semibold text-primary-foreground outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              Try again
            </Link>
          ) : (
            <Link
              href="/products"
              className="inline-flex min-h-11 items-center rounded-lg bg-[color:var(--primary)] px-5 text-sm font-semibold text-primary-foreground outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              Continue shopping
            </Link>
          )}
          <Link
            href={phase === "not_found" ? "/profile" : `/profile/orders/${encodeURIComponent(orderId)}`}
            className="inline-flex min-h-11 items-center rounded-lg border px-5 text-sm font-semibold outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            {phase === "not_found" ? "My account" : "View order and track"}
          </Link>
        </div>
      )}
    </div>
  );
}
