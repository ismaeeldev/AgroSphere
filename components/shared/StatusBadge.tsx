import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import {
  CheckCircle2,
  Clock,
  Ban,
  RefreshCw,
  Sparkles,
  HelpCircle,
  Circle,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Universal Semantic Status Badge
 * Step 1 Foundation Primitive (Strictly additive, tenant-theme safe)
 *
 * Honors Quality Checklist items:
 * B: One status-color mapping everywhere (never conveyed by color alone — always includes text/icon)
 * J: WCAG AA contrast on arbitrary tenant backgrounds (uses semantic tokens or computed contrasts)
 */

export const statusBadgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap border transition-colors motion-reduce:transition-none select-none [&>svg]:shrink-0",
  {
    variants: {
      status: {
        // Success / Active / Approved / Verified / Completed
        success:
          "bg-success/10 text-success-ink border-success/30 dark:bg-success/20",
        // Warning / Pending / Under Review / Low Stock / Action Needed
        warning:
          "bg-warning/15 text-warning-ink border-warning/40 dark:bg-warning/20",
        // Destructive / Suspended / Rejected / Out of Stock / Cancelled / Failed
        destructive:
          "bg-destructive/10 text-destructive border-destructive/20 dark:bg-destructive/20 dark:text-destructive dark:border-destructive/30",
        // Neutral / Draft / Inactive / Idle / Unknown
        neutral:
          "bg-muted text-muted-foreground border-border",
        // Info / In Progress / Shipped / Processing
        info:
          "bg-sky-500/10 text-sky-700 border-sky-500/20 dark:bg-sky-500/20 dark:text-sky-300 dark:border-sky-500/30",
        // Primary / Featured / Pro Plan / Verified Enterprise
        primary:
          "bg-primary/10 text-primary-ink border-primary/20 dark:bg-primary/20 dark:text-primary-ink dark:border-primary/30",
      },
      size: {
        sm: "h-5 px-2 text-xs [&>svg]:size-3",
        default: "h-6 px-2.5 text-xs [&>svg]:size-3.5",
        lg: "h-7 px-3 text-sm [&>svg]:size-4",
      },
    },
    defaultVariants: {
      status: "neutral",
      size: "default",
    },
  }
);

export type StatusCategory =
  | "success"
  | "warning"
  | "destructive"
  | "neutral"
  | "info"
  | "primary";

// Raw enum values (PENDING_VERIFICATION) are never shown to users: humanise to sentence case.
function humanizeStatus(raw: string): string {
  const t = (raw || "").trim();
  if (!t) return "Unknown";
  if (!/^[A-Z0-9_ ]+$/.test(t) && !/^[a-z0-9_ ]+$/.test(t)) return t;
  const l = t.replace(/_/g, " ").toLowerCase();
  return l.charAt(0).toUpperCase() + l.slice(1);
}

// Mapping dictionary for recognized system statuses across modules 5, 6, 7, 9, 10
export function resolveStatusCategory(rawStatus: string): {
  category: StatusCategory;
  defaultIcon: LucideIcon;
  label: string;
} {
  const s = (rawStatus || "").trim().toUpperCase();

  switch (s) {
    // Tenant & Account Statuses
    case "ACTIVE":
    case "APPROVED":
    case "VERIFIED":
    case "LIVE":
    case "PUBLISHED":
    case "PAID":
    case "COMPLETED":
    case "DELIVERED":
    case "RESOLVED":
    case "PAYMENT_CONFIRMED":
    case "READY":
    case "COMPLETE":
    case "AVAILABLE":
    case "IMPORTED":
    case "WON":
      return { category: "success", defaultIcon: CheckCircle2, label: humanizeStatus(rawStatus) };

    case "PENDING":
    case "UNDER_REVIEW":
    case "REVIEW_REQUESTED":
    case "PENDING_VERIFICATION":
    case "LOW_STOCK":
    case "PARTIALLY_REFUNDED":
    case "PROCESSING":
    case "ON_HOLD":
    case "PAYMENT_CONFIRMED_OVERSOLD":
    case "PENDING_REVIEW":
    case "FLAGGED":
    case "OPEN":
    case "REOPENED":
    case "BUSY":
    case "WARNING":
      return { category: "warning", defaultIcon: Clock, label: humanizeStatus(rawStatus) };

    case "SUSPENDED":
    case "DELETED":
    case "CANCELLED":
    case "REJECTED":
    case "OUT_OF_STOCK":
    case "FAILED":
    case "DISPUTED":
    case "EXPIRED":
    case "PAYMENT_FAILED":
    case "LOST":
    case "CRITICAL":
      return { category: "destructive", defaultIcon: Ban, label: humanizeStatus(rawStatus) };

    case "SHIPPED":
    case "CONFIRMED":
    case "IN_TRANSIT":
    case "REFUNDING":
    case "REFUNDED":
    case "IN_PROGRESS":
    case "ACKNOWLEDGED":
    case "UPLOADED":
    case "QUEUED":
    case "INFO":
      return { category: "info", defaultIcon: RefreshCw, label: humanizeStatus(rawStatus) };

    case "PRO":
    case "ENTERPRISE":
    case "FEATURED":
    case "AI_POWERED":
    case "BUSINESS":
    case "PRIORITY":
      return { category: "primary", defaultIcon: Sparkles, label: humanizeStatus(rawStatus) };

    case "DRAFT":
    case "INACTIVE":
    case "FREE":
    case "STARTER":
    case "STANDARD":
    case "ARCHIVED":
    case "CLOSED":
    case "OFFLINE":
    case "DISMISSED":
    case "NORMAL":
    case "STARTUP":
    case "NOT_REQUIRED":
    case "NEUTRAL":
      // Known-neutral states get a plain dot; only a genuinely unrecognised value shows the "?" icon.
      return { category: "neutral", defaultIcon: Circle, label: humanizeStatus(rawStatus) };

    default:
      return { category: "neutral", defaultIcon: HelpCircle, label: humanizeStatus(rawStatus) };
  }
}

export interface StatusBadgeProps
  extends Omit<React.HTMLAttributes<HTMLSpanElement>, "children">,
    Omit<VariantProps<typeof statusBadgeVariants>, "status"> {
  status?: string;
  icon?: LucideIcon | null;
  showIcon?: boolean;
  children?: React.ReactNode;
}

export function StatusBadge({
  status = "neutral",
  icon: CustomIcon,
  showIcon = true,
  size,
  className,
  children,
  ...props
}: StatusBadgeProps) {
  const resolved = React.useMemo(() => resolveStatusCategory(status), [status]);
  const Icon = CustomIcon !== undefined ? CustomIcon : resolved.defaultIcon;
  const statusCategory = (["success", "warning", "destructive", "neutral", "info", "primary"].includes(status)
    ? status
    : resolved.category) as StatusCategory;

  return (
    <span
      className={cn(statusBadgeVariants({ status: statusCategory, size }), className)}
      {...props}
    >
      {showIcon && CustomIcon ? (
        <CustomIcon aria-hidden="true" />
      ) : showIcon && Icon ? (
        // Default marker is a status dot (the label already carries the meaning); a custom icon still wins.
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current opacity-80" />
      ) : null}
      <span>{children ?? resolved.label}</span>
    </span>
  );
}
