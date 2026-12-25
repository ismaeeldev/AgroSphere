import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

// Module 17.2 primitive: a small status pill. Colour is never the only signal: every tone carries an icon and words (17.16 section 2).
export type StatusTone = "neutral" | "success" | "warning" | "error" | "info";
const TONE: Record<StatusTone, string> = {
  neutral: "bg-muted text-muted-foreground",
  success: "bg-success/10 text-success-ink",
  warning: "bg-warning/10 text-warning-ink",
  error: "bg-destructive/10 text-destructive",
  info: "bg-primary/10 text-primary-ink",
};

export function StatusChip({ tone = "neutral", icon, children, className, role }: { tone?: StatusTone; icon?: ReactNode; children: ReactNode; className?: string; role?: "status" | "alert" }) {
  return (
    <span role={role} className={cn("inline-flex min-h-6 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium", TONE[tone], className)}>
      {icon}
      {children}
    </span>
  );
}
