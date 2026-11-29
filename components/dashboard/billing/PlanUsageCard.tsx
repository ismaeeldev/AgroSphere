import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import type { TenantUsage } from "@/lib/billing/metering";

export interface UsageRow {
  key: string;
  label: string;
  used: number;
  /** null = no cap on this plan (shown as a plain total, no meter). */
  cap: number | null;
  /** Pre-formatted "used of cap" / "used" text. */
  text: string;
  note: string;
  /** 0-100, null when uncapped. */
  pct: number | null;
  near: boolean;
}

const n = (v: number) => v.toLocaleString("en-US");
const gb = (b: number) => `${(Number.isFinite(b) ? b / 1024 ** 3 : 0).toFixed(2)} GB`;

/** Pure: turns metering output into display rows (percent clamped 0-100, "near limit" from 90%). Exported for tests. */
export function usageRows(u: Pick<TenantUsage, "aiChatMessages" | "diagnoses" | "staffSeats" | "products" | "storage" | "resetsInDays">): UsageRow[] {
  const reset = `Resets in ${u.resetsInDays} day${u.resetsInDays === 1 ? "" : "s"}`;
  const mk = (key: string, label: string, used: number, cap: number | null, note: string, fmt: (v: number) => string = n): UsageRow => {
    const pct = cap && cap > 0 ? Math.max(0, Math.min(100, Math.round((used / cap) * 100))) : null;
    return { key, label, used, cap, text: cap === null ? `${fmt(used)}` : `${fmt(used)} of ${fmt(cap)}`, note: cap === null ? `${note} - no cap on your plan` : note, pct, near: pct !== null && pct >= 90 };
  };
  return [
    mk("chat", "AI chat messages", u.aiChatMessages.used, u.aiChatMessages.cap, reset),
    mk("diag", "Image diagnoses", u.diagnoses.used, u.diagnoses.cap, reset),
    mk("seats", "Staff seats", u.staffSeats.used, u.staffSeats.cap, "Running total"),
    mk("storage", "Storage", u.storage.usedBytes, u.storage.capBytes, "Running total", gb),
    { key: "products", label: "Active products", used: u.products, cap: null, text: n(u.products), note: "Running total", pct: null, near: false },
  ];
}

export function PlanUsageCard({ usage }: { usage: TenantUsage }) {
  const rows = usageRows(usage);
  return (
    <Card className="gap-4 rounded-xl border border-border/80 bg-card/70 p-5 shadow-2xs backdrop-blur-xs">
      <div>
        <h2 className="font-sans text-base font-semibold tracking-normal text-foreground">Usage this period</h2>
        <p className="text-sm text-muted-foreground">Monthly allowances reset on your billing anniversary, in {usage.resetsInDays} day{usage.resetsInDays === 1 ? "" : "s"}.</p>
      </div>
      <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
        {rows.map((r) => (
          <div key={r.key} className="min-w-0">
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-sm font-medium text-foreground">{r.label}</dt>
              <dd className="font-mono text-xs tabular-nums text-muted-foreground">{r.text}</dd>
            </div>
            {r.pct !== null && <Progress value={r.pct} aria-label={`${r.label}: ${r.text}`} className="mt-2 h-1.5" />}
            <dd className="mt-1 text-xs text-muted-foreground">{r.near ? <span className="font-medium text-warning-ink">Near your limit. </span> : null}{r.note}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}
