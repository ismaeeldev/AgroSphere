import { Badge } from "@/components/ui/badge";
import type { PlatformLiveModeStatus } from "@/lib/stripe/platform-status";

// Module 15.6 - three states with the project's established status tokens (UI Reference): success / warning / neutral.
const STATES = {
  active: { label: "Live mode: active", className: "border-transparent bg-primary/10 text-primary-ink" },
  pending: { label: "Live mode: pending verification", className: "border-transparent bg-warning/20 text-foreground" },
  not_started: { label: "Live mode: not started", className: "border-transparent bg-muted text-muted-foreground" },
} as const;

export function PlatformStripeStatusBadge({ s }: { s: PlatformLiveModeStatus }) {
  const st = STATES[s.status];
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card px-4 py-3 text-sm" data-testid="platform-stripe-status">
      <span className="font-medium text-foreground">Platform Stripe account</span>
      <Badge variant="outline" className={st.className}>{st.label}</Badge>
      {!s.authoritative && s.reason ? <span className="text-xs text-muted-foreground">{s.reason}</span> : null}
      {s.authoritative && s.status === "pending" && s.reason ? <span className="text-xs text-muted-foreground">{s.reason}</span> : null}
    </div>
  );
}
