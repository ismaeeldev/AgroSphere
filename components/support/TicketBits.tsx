import { Flame } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

// Module 13.4 - shared ticket primitives (tokens only, light-only safe).
export const STATUS_LABEL: Record<string, string> = { open: "Open", in_progress: "In progress", resolved: "Resolved", closed: "Closed", reopened: "Reopened" };
export const TYPE_LABEL: Record<string, string> = { pre_sales: "Pre-sales", platform_issue: "Platform issue", billing: "Billing", tenant_support: "Tenant support" };

// Unknown enum values (a status added server-side before this UI knows it) read as words, never as snake_case.
const humanize = (v: string) => { const t = v.replace(/_/g, " ").trim(); return t ? t.charAt(0).toUpperCase() + t.slice(1) : "Unknown"; };

export function StatusBadge({ status }: { status: string }) {
  const tone = status === "resolved" || status === "closed" ? "border-border/70 bg-muted/60 text-muted-foreground" : status === "reopened" ? "border-warning/30 bg-warning/15 text-warning-ink" : "border-primary/20 bg-primary/10 text-primary-ink";
  return <Badge className={cn("min-h-5 rounded-md border shadow-2xs font-medium text-xs", tone)}>{STATUS_LABEL[status] ?? humanize(status)}</Badge>;
}
export function TypeBadge({ type }: { type: string }) {
  return <Badge variant="outline" className="min-h-5 rounded-md border-border/70 bg-background/80 shadow-2xs text-xs font-medium">{TYPE_LABEL[type] ?? humanize(type)}</Badge>;
}
export function PriorityMark({ priority }: { priority: string }) {
  if (priority !== "priority") return <span className="font-mono text-xs text-muted-foreground">Normal</span>;
  return (
    <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-foreground">
      <Flame className="size-3.5 text-warning-ink" aria-hidden="true" />
      Priority
    </span>
  );
}
const SLA_TONE = { ok: "bg-muted text-muted-foreground", warning: "bg-warning/20 text-warning-ink", breached: "bg-destructive/10 text-destructive" } as const;
const SLA_TEXT = { ok: "Within SLA", warning: "Nearing breach", breached: "SLA breached" } as const;
export function SlaBadge({ sla }: { sla: string }) {
  if (sla !== "ok" && sla !== "warning" && sla !== "breached") return <span className="text-xs text-muted-foreground" aria-label="No SLA">&mdash;</span>;
  return <Badge className={SLA_TONE[sla]}>{SLA_TEXT[sla]}</Badge>;
}
export function fmtDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Date unavailable";
  return d.toLocaleString("en-GB", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" }) + " UTC";
}
export const selectClass =
  "min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50";
