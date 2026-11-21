import type { Metadata } from "next";
import Link from "next/link";
import { OrderDetailSkeleton } from "@/components/storefront/profile/OrderDetailSkeleton";

// SF-B-06: "order not found" (missing, or not THIS customer's order: indistinguishable on purpose). The invisible skeleton gives it exactly
// the loading skeleton's box at every width, so swapping skeleton -> not-found moves nothing (live CLS was 0.0225 / 0.0069).
export const metadata: Metadata = { title: "Order not found", robots: { index: false, follow: false } };

export default function OrderNotFound() {
  return (
    <div className="relative">
      <OrderDetailSkeleton className="invisible" />
      <div className="absolute inset-x-0 top-0 flex justify-center px-4 pt-32 lg:pt-40">
        <div className="w-full max-w-md space-y-4 text-center">
          <h1 className="text-2xl font-bold tracking-tight">We couldn&apos;t find that page</h1>
          <p className="text-muted-foreground">We couldn&apos;t find that order in your account. It may have been placed with a different account.</p>
          <Link href="/profile#orders-heading" className="inline-flex min-h-11 items-center rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
            Back to my orders
          </Link>
        </div>
      </div>
    </div>
  );
}
