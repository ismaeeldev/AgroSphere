import { OrderDetailSkeleton } from "@/components/storefront/profile/OrderDetailSkeleton";

// SF-B: without this file the segment inherits the much taller /profile skeleton (live order-not-found CLS 0.0855 @390 / 0.1069 @1440).
// A real 404 status is not reachable either way: /profile/loading.tsx already streams the shell before notFound() runs.
export default function OrderDetailLoading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading your order">
      <OrderDetailSkeleton />
    </div>
  );
}
