import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import {
  CheckCircle2,
  Clock,
  Ban,
  RefreshCw,
  Sparkles,
  HelpCircle,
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
  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium border transition-colors select-none",
  {
    variants: {
      status: {
        // Success / Active / Approved / Verified / Completed
        success:
          "bg-emerald-500/10 text-emerald-700 border-emerald-500/20 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-500/30",
        // Warning / Pending / Under Review / Low Stock / Action Needed
        warning:
          "bg-amber-500/10 text-amber-700 border-amber-500/20 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500/30",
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
          "bg-primary/10 text-primary border-primary/20 dark:bg-primary/20 dark:text-primary dark:border-primary/30",
      },
      size: {
        sm: "h-5 px-2 text-[11px] [&>svg]:size-3",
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
      return { category: "success", defaultIcon: CheckCircle2, label: rawStatus };

    case "PENDING":
    case "UNDER_REVIEW":
    case "REVIEW_REQUESTED":
    case "PENDING_VERIFICATION":
    case "LOW_STOCK":
    case "PARTIALLY_REFUNDED":
    case "PROCESSING":
    case "ON_HOLD":
      return { category: "warning", defaultIcon: Clock, label: rawStatus.replace(/_/g, " ") };

    case "SUSPENDED":
    case "DELETED":
    case "CANCELLED":
    case "REJECTED":
    case "OUT_OF_STOCK":
    case "FAILED":
    case "DISPUTED":
    case "EXPIRED":
      return { category: "destructive", defaultIcon: Ban, label: rawStatus.replace(/_/g, " ") };

    case "SHIPPED":
    case "CONFIRMED":
    case "IN_TRANSIT":
    case "REFUNDING":
      return { category: "info", defaultIcon: RefreshCw, label: rawStatus.replace(/_/g, " ") };

    case "PRO":
    case "ENTERPRISE":
    case "FEATURED":
    case "AI_POWERED":
      return { category: "primary", defaultIcon: Sparkles, label: rawStatus };

    case "DRAFT":
    case "INACTIVE":
    case "FREE":
    case "STARTER":
    case "STANDARD":
    case "ARCHIVED":
    default:
      return { category: "neutral", defaultIcon: HelpCircle, label: rawStatus || "Unknown" };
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
  const statusCategory = (status in { success: 1, warning: 1, destructive: 1, neutral: 1, info: 1, primary: 1 }
    ? status
    : resolved.category) as StatusCategory;

  return (
    <span
      className={cn(statusBadgeVariants({ status: statusCategory, size }), className)}
      {...props}
    >
      {showIcon && Icon && <Icon aria-hidden="true" />}
      <span>{children ?? resolved.label}</span>
    </span>
  );
}
