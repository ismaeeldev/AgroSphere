"use client";

import { InvoiceDownload } from "@/components/shared/InvoiceDownload";

// Module 10.5 integration point for SRS 3.14.3, flipped on by Module 12.2: `enabled` now defaults to
// true and the click calls the same generateInvoicePdf code path as the Dashboard (through the
// customer-scoped route). Props are unchanged; `enabled={false}` renders an inert disabled button.
export function InvoiceDownloadButton({
  enabled = true,
  orderId,
  onClick,
}: {
  enabled?: boolean;
  orderId: string;
  onClick?: (orderId: string) => void;
}) {
  if (!enabled) {
    return (
      <button type="button" disabled className="min-h-11 cursor-not-allowed rounded-lg border px-3 text-sm opacity-50 md:min-h-0" aria-label="Download invoice (unavailable)">
        Download Invoice
      </button>
    );
  }
  if (onClick) {
    return (
      <button
        type="button"
        onClick={() => onClick(orderId)}
        className="min-h-11 rounded-lg border px-3 text-sm focus-visible:ring-2 focus-visible:ring-ring md:min-h-0"
        aria-label="Download invoice"
      >
        Download Invoice
      </button>
    );
  }
  return <InvoiceDownload endpoint={`/api/storefront/profile/orders/${encodeURIComponent(orderId)}/invoice`} />;
}
