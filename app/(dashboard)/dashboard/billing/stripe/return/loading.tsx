import { Card } from "@/components/ui/card";

// The return page makes a live Stripe call; show a status while it resolves.
export default function StripeReturnLoading() {
  return (
    <Card role="status" aria-busy="true" aria-label="Checking your Stripe account" className="mx-auto w-full max-w-xl p-6 sm:p-8">
      <p className="text-sm text-muted-foreground">Checking your Stripe account…</p>
    </Card>
  );
}
