import { AlertCircle, CheckCircle2, Info, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const ICON = { info: Info, success: CheckCircle2, warning: TriangleAlert, error: AlertCircle } as const;

/** Inline banner. Errors use role="alert" (assertive); everything else role="status" (polite). */
export function AuthNotice({ tone = "info", children, className, live = true }: { tone?: keyof typeof ICON; children: ReactNode; className?: string; live?: boolean }) {
  const Icon = ICON[tone];
  return (
    <div role={live ? (tone === "error" ? "alert" : "status") : undefined} data-tone={tone} className={cn("auth-notice", className)}>
      <Icon className="size-4" strokeWidth={1.8} aria-hidden="true" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
