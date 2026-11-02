import type { OrderStatus } from "@prisma/client";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  ORDER_STATUS_LABELS,
  isPartiallyRefunded,
  orderStatusBadgeClass,
  type PaymentStatusLabel,
} from "@/lib/orders/transitions";

function money(amount: number, currency: string) {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

// Module 8.5: a partially-refunded order keeps its fulfilment status badge and gains a distinct
// outlined "Partially Refunded ($x)" marker (dashed warning outline - not the solid grey of the
// full `refunded` status badge). Pass refundedAmount/total/currency to enable it.
export function OrderStatusBadge({
  status,
  className,
  refundedAmount = 0,
  total = 0,
  currency = "USD",
}: {
  status: OrderStatus;
  className?: string;
  refundedAmount?: number;
  total?: number;
  currency?: string;
}) {
  const badge = <Badge className={cn(orderStatusBadgeClass(status), className)}>{ORDER_STATUS_LABELS[status]}</Badge>;
  if (!isPartiallyRefunded(status, refundedAmount, total)) return badge;
  return (
    <>
      {badge}
      <Badge variant="outline" className="border-dashed border-warning bg-warning/10 text-foreground">
        Partially Refunded ({money(refundedAmount, currency)})
      </Badge>
    </>
  );
}

// The smaller, secondary payment-status badge (UI Reference). Outline style so it never competes
// with the primary status badge it sits beside.
export function PaymentStatusBadge({ label }: { label: PaymentStatusLabel }) {
  const tone =
    label === "Failed" || label === "Disputed"
      ? "text-destructive border-destructive/30"
      : label === "Paid" || label === "Paid (off-platform)"
        ? "text-success border-success/30"
        : "text-muted-foreground";
  return (
    <Badge variant="outline" className={cn("h-4 px-1.5 text-[11px] font-normal", tone)}>
      {label}
    </Badge>
  );
}
