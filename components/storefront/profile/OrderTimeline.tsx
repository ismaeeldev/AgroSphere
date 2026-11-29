import { AlertTriangle, Check } from "lucide-react";
import type { TimelineStep } from "@/lib/profile/order-timeline";

// SF2: vertical order tracking timeline. Server-safe (no state). Colour is token-based; every state also has a non-colour cue
// (check mark, ring, warning icon) and the current step is announced via aria-current.

export function OrderTimeline({ steps, timeZone }: { steps: TimelineStep[]; timeZone: string }) {
  const fmt = (iso: string | null) => {
    if (!iso) return null;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    try {
      return d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone });
    } catch {
      return d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "UTC" });
    }
  };
  return (
    <ol className="relative flex flex-col" aria-label="Order progress">
      {steps.map((s, i) => {
        const last = i === steps.length - 1;
        const when = fmt(s.at);
        return (
          <li key={s.key} aria-current={s.state === "current" ? "step" : undefined} className="relative flex gap-4 pb-7 last:pb-0 animate-in fade-in-0 slide-in-from-left-2 duration-500 [animation-fill-mode:backwards] motion-reduce:animate-none">
            {!last && (
              <span
                aria-hidden="true"
                className={`absolute left-[15px] top-8 h-[calc(100%-2rem)] w-0.5 origin-top rounded-full ${s.state === "done" ? "bg-primary animate-in zoom-in-y-0 duration-700 [animation-fill-mode:backwards] motion-reduce:animate-none" : "bg-border"}`}
              />
            )}
            <span
              aria-hidden="true"
              className={`relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold ${
                s.state === "done"
                  ? "border-primary bg-primary text-primary-foreground"
                  : s.state === "current"
                    ? "border-primary bg-card text-primary-ink ring-4 ring-primary/15 animate-pulse motion-reduce:animate-none"
                    : s.state === "problem"
                      ? "border-warning bg-warning/15 text-foreground"
                      : "border-border bg-card text-muted-foreground"
              }`}
            >
              {s.state === "done" ? <Check className="size-4" strokeWidth={3} /> : s.state === "problem" ? <AlertTriangle className="size-4" /> : i + 1}
            </span>
            <div className="min-w-0 pt-0.5">
              <p className={`text-sm font-semibold ${s.state === "upcoming" ? "text-muted-foreground" : "text-foreground"}`}>
                {s.label}
                {s.state === "current" && <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary-ink">Now</span>}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">{s.hint}{when ? ` · ${when}` : ""}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
