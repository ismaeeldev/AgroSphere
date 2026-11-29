import Link from "next/link";
import { CircleCheck, CircleHelp, TriangleAlert, OctagonAlert } from "lucide-react";
import { Eyebrow } from "@/components/marketing/ui";
import type { CheckHealth, OverallHealth, PlatformStatus } from "@/lib/status-page";

type StatusKey = CheckHealth | OverallHealth;
const LABEL: Record<StatusKey, string> = { operational: "Operational", degraded: "Degraded", outage: "Outage", unknown: "No recent data" };
const HEADLINE: Record<OverallHealth, string> = {
  operational: "All systems operational",
  degraded: "Partial service degradation",
  outage: "Service disruption",
  unknown: "Live checks are catching up",
};
const NAME: Record<string, string> = { checkout: "Checkout", chat: "AI chat assistant", diagnose: "Crop diagnosis" };
const ICON = { operational: CircleCheck, degraded: TriangleAlert, outage: OctagonAlert, unknown: CircleHelp } as const;
const BANNER: Record<StatusKey, string> = {
  operational: "border-success/30 bg-success/10",
  degraded: "border-warning/30 bg-warning/10",
  outage: "border-destructive/30 bg-destructive/10",
  unknown: "border-border bg-card",
};
const TONE: Record<StatusKey, string> = {
  operational: "text-success-ink",
  degraded: "text-warning-ink",
  outage: "text-destructive",
  unknown: "text-muted-foreground",
};

function when(iso: string | null): string {
  if (!iso) return "Not checked yet";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Not checked yet";
  return `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

/** Pure presentational (SSR-tested). No PII: check names, states, timestamps, critical announcement text only. */
export function PlatformStatusView({ status }: { status: PlatformStatus }) {
  const Overall = ICON[status.overall];
  // An incident still open after a day while no live check confirms it is shown as "awaiting a fresh check", not as a red major incident.
  const generated = new Date(status.generatedAt).getTime();
  const isStale = (iso: string) => status.overall !== "outage" && generated - new Date(iso).getTime() > 24 * 60 * 60 * 1000;
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-24 pt-32 sm:px-6">
      <div className="mx-auto max-w-2xl text-center">
      <Eyebrow className="mb-4">Status</Eyebrow>
      <h1 className="font-display text-4xl font-semibold leading-[1.02] tracking-[-0.035em] text-balance text-foreground sm:text-6xl">System status</h1>
      <p className="mt-4 text-base leading-relaxed text-muted-foreground">Live health of AgroSphere&apos;s most important flows, checked every few minutes. Updated at most once a minute.</p>
      </div>

      <div role="status" data-overall={status.overall} className={`mt-12 flex items-center gap-4 rounded-[2rem] border p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.6),0_24px_48px_-32px_rgba(16,64,32,0.3)] sm:p-8 ${BANNER[status.overall]}`}>
        <Overall className={`size-9 shrink-0 ${TONE[status.overall]}`} aria-hidden="true" />
        <p className="font-display text-xl font-semibold tracking-tight text-foreground sm:text-2xl">{HEADLINE[status.overall]}</p>
      </div>

      {(status.announcements.length > 0 || (status.incidents ?? []).length > 0) && (
        <section aria-labelledby="status-incidents" className="mt-8">
          <h2 id="status-incidents" className="text-base font-semibold text-foreground">Active notices</h2>
          <ul className="mt-3 space-y-3 animate-in fade-in-0 slide-in-from-bottom-2 duration-500 motion-reduce:animate-none">
            {(status.incidents ?? []).map((i, n) => {
              const stale = isStale(i.startedAt);
              return (
                <li key={`inc-${n}`} data-incident={i.severity} data-stale={stale ? "true" : undefined} className={`rounded-2xl border p-4 text-sm text-foreground ${stale ? "border-warning/30 bg-warning/10" : "border-destructive/30 bg-destructive/10"}`}>
                  <p className="font-semibold">{i.title}</p>
                  <p className="mt-1 text-muted-foreground">
                    {stale ? `Opened ${when(i.startedAt)}. Awaiting a fresh check to confirm it.` : `${i.severity === "sev1" ? "Major incident" : "Incident"} (${i.status}) since ${when(i.startedAt)}`}
                  </p>
                </li>
              );
            })}
            {status.announcements.map((a) => (
              <li key={a.id} data-severity={a.severity} className={`rounded-2xl border p-4 text-sm text-foreground ${a.severity === "warning" ? "border-warning/30 bg-warning/10" : "border-destructive/30 bg-destructive/10"}`}>
                <p className="font-semibold">{a.title}</p>
                <p className="mt-1 break-words">{a.body}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="status-checks" className="mt-8">
        <h2 id="status-checks" className="text-base font-semibold text-foreground">Services</h2>
        <ul className="mt-3 divide-y divide-border rounded-[1.5rem] border-0 bg-card ring-1 ring-border/70 shadow-[0_24px_48px_-32px_rgba(16,64,32,0.25)]">
          {status.checks.map((c) => {
            const Icon = ICON[c.health];
            return (
              <li key={c.name} data-check={c.name} data-health={c.health} className="flex flex-wrap items-center justify-between gap-2 px-5 py-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">{NAME[c.name] ?? c.name}</p>
                  <p className="text-xs text-muted-foreground">{c.lastCheckedAt ? `Last checked ${when(c.lastCheckedAt)}` : "Not checked yet"}</p>
                </div>
                <span className={`inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-sm font-medium ${TONE[c.health]}`}>
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  {LABEL[c.health]}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      <p className="mt-8 text-center text-sm text-muted-foreground">
        Seeing a problem that is not listed here? <Link href="/contact" className="font-medium text-primary-ink underline underline-offset-4">Contact us</Link> and we will look into it.
      </p>
    </div>
  );
}
