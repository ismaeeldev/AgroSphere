"use client";

import { FileText } from "lucide-react";
import { InvoiceDownload } from "@/components/shared/InvoiceDownload";
import { Button } from "@/components/ui/button";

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
      <Button type="button" variant="outline" size="sm" disabled className="min-h-11 md:min-h-0" aria-label="Download invoice (unavailable)" title="Invoice is not available for this order">
        <FileText aria-hidden="true" />
        Download invoice
      </Button>
    );
  }
  if (onClick) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => onClick(orderId)} className="min-h-11 md:min-h-0" aria-label="Download invoice">
        <FileText aria-hidden="true" />
        Download invoice
      </Button>
    );
  }
  return <InvoiceDownload endpoint={`/api/storefront/profile/orders/${encodeURIComponent(orderId)}/invoice`} />;
}
