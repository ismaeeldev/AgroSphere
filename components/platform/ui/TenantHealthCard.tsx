import * as React from "react";
import { cn } from "@/lib/utils";

export type HealthSignal = { label: string; value: string; state: "ok" | "warn" | "bad" | "unknown" };
const STATE = { ok: "Healthy", warn: "Needs attention", bad: "Critical", unknown: "No data" } as const;
const DOT = { ok: "bg-success-ink", warn: "bg-warning-ink", bad: "bg-destructive", unknown: "bg-muted-foreground/40" } as const;

/** Tenant health summary. Each signal states its status in text (not colour alone). Pass only real signals: an
 *  unmeasured signal is "unknown", never a fabricated "ok". */
export function TenantHealthCard({ name, signals, className }: { name: string; signals: HealthSignal[]; className?: string }) {
  const worst = signals.some((s) => s.state === "bad") ? "bad" : signals.some((s) => s.state === "warn") ? "warn" : signals.every((s) => s.state === "unknown") ? "unknown" : "ok";
  return (
    <section aria-label={`Health of ${name}`} className={cn("rounded-xl border bg-card p-5", className)}>
      <header className="flex items-center justify-between gap-3">
        <h2 className="min-w-0 truncate text-sm font-semibold" title={name}>{name}</h2>
        <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium"><span aria-hidden="true" className={cn("size-2 rounded-full", DOT[worst])} />{STATE[worst]}</span>
      </header>
      <dl className="mt-4 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
        {signals.map((s) => (
          <div key={s.label} className="min-w-0">
            <dt className="text-xs text-muted-foreground">{s.label}</dt>
            <dd className="flex items-center gap-1.5 text-sm font-medium tabular-nums">
              <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", DOT[s.state])} />
              <span className="min-w-0 [overflow-wrap:anywhere]">{s.value}</span>
              <span className="sr-only"> ({STATE[s.state]})</span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
