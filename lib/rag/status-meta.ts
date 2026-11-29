import { CheckCircle2, Clock, Flag, Loader2, OctagonX, TriangleAlert, type LucideIcon } from "lucide-react";
import type { DocumentStatus } from "@prisma/client";

// Exact badge colors/icons from the 11.1 UI reference. pending_review (Clock) and flagged (Flag)
// share the warning color on purpose; the icon AND the label are what tell them apart.
export interface StatusMeta {
  label: string;
  /** Chip background (spec colors). Label text is text-foreground: the semantic text colors measured 2.1-3.3:1 on these tints in light mode (WCAG AA needs 4.5). */
  className: string;
  /** Semantic color is carried by the icon, which sits next to a text label. */
  iconClassName: string;
  icon: LucideIcon;
  spin?: boolean;
}

export const DOCUMENT_STATUS_META: Record<DocumentStatus, StatusMeta> = {
  processing: { label: "Processing", className: "bg-secondary/20 text-foreground", iconClassName: "text-primary-ink", icon: Loader2, spin: true },
  ready: { label: "Ready", className: "bg-success/20 text-foreground", iconClassName: "text-success-ink", icon: CheckCircle2 },
  pending_review: { label: "Pending review", className: "bg-warning/20 text-foreground", iconClassName: "text-warning-ink", icon: Clock },
  flagged: { label: "Flagged", className: "bg-warning/20 text-foreground", iconClassName: "text-warning-ink", icon: Flag },
  failed: { label: "Failed", className: "bg-destructive/20 text-foreground", iconClassName: "text-destructive", icon: TriangleAlert },
  rejected: { label: "Rejected", className: "bg-destructive/10 text-foreground", iconClassName: "text-destructive", icon: OctagonX },
};

export const PENDING_REVIEW_NOTE = "Under platform review — typically completed within 1 business day";
export const REPLACE_TIP =
  "Updating a document? Delete the old version first, then upload the new one — there's a brief gap where the old content won't be used by the chatbot.";
