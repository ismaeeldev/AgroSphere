import Link from "next/link";
import { PageHeader } from "@/components/shared/PageHeader";
import { TABLE_SHELL, TABLE_HEAD_ROW, TABLE_ROW } from "@/components/shared/table-styles";
import { guardSettingsPage } from "@/lib/platform-settings/page-guard";
import { checkDependencies, type DepResult } from "@/lib/system-health";
import { getJobHealth, jobStatus } from "@/lib/job-health";
import { getConnectHealth, maxGapMs, getBackupHistory, getDeletionQueue, PLATFORM_JOBS, type ConnectHealth } from "@/lib/platform-system";

// Audit B: System page - real dependency checks, Stripe Connect health (SA-112), jobs registry, backups, deletion queue.
export const dynamic = "force-dynamic";
export const metadata = { title: "System | AgroSphere" };

const STATUS_STYLE: Record<string, string> = {
  ok: "bg-success/15 text-foreground border-success/40",
  degraded: "bg-warning/15 text-foreground border-warning/50",
  down: "bg-destructive/10 text-destructive border-destructive/40",
  not_configured: "bg-muted text-muted-foreground border-border",
};
const CONNECT_LABEL: Record<string, string> = {
  not_started: "Not started",
  incomplete: "Onboarding incomplete",
  restricted_or_deauthorized: "Restricted by Stripe",
  deauthorized: "Disconnected (deauthorized)",
  healthy: "Healthy",
};

async function safe<T>(fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (err) {
    console.error("[system page]", err);
    return null;
  }
}
const fmt = (d: Date | null | undefined) => (d ? d.toISOString().replace("T", " ").slice(0, 16) + " UTC" : "—");

export default async function SystemPage() {
  await guardSettingsPage(["platform_owner", "platform_staff"]);
  const [deps, connect, backups, deletions, jobs] = await Promise.all([
    safe(checkDependencies),
    safe(getConnectHealth),
    safe(() => getBackupHistory(20)),
    safe(getDeletionQueue),
    safe(getJobHealth),
  ]);
  return (
    <div className="flex max-w-6xl flex-col gap-8">
      <PageHeader
        title="System"
        description="Live dependency checks, Stripe Connect health, background jobs, backups and the deletion queue."
        breadcrumbs={[{ label: "Platform", href: "/super-admin" }, { label: "System" }]}
      />

      <section aria-labelledby="deps-h" className="flex flex-col gap-3">
        <h2 id="deps-h" className="text-base font-semibold">Dependencies</h2>
        {deps ? <DepsTable deps={deps} /> : <p className="text-sm text-destructive">Dependency checks could not run.</p>}
      </section>

      <section aria-labelledby="connect-h" className="flex flex-col gap-3">
        <h2 id="connect-h" className="text-base font-semibold">Stripe Connect health (active tenants)</h2>
        {connect ? <ConnectBlock c={connect} /> : <p className="text-sm text-destructive">Connect health could not be loaded.</p>}
      </section>

      <section aria-labelledby="jobs-h" className="flex flex-col gap-3">
        <h2 id="jobs-h" className="text-base font-semibold">Background jobs</h2>
        <p className="text-sm text-muted-foreground">Registered Inngest functions. Last healthy run is the last handler invocation that did not throw (recorded by the Inngest middleware); full per-run history lives in the Inngest dashboard.</p>
        <div className={`${TABLE_SHELL} outline-none focus-visible:ring-2 focus-visible:ring-ring`} tabIndex={0}>
          <table className="w-full text-sm">
            <thead><tr className={TABLE_HEAD_ROW}><th className="px-3 py-2.5 text-start">Function</th><th className="px-3 py-2.5 text-start">Area</th><th className="px-3 py-2.5 text-start">Schedule</th><th className="px-3 py-2.5 text-start">Last healthy run</th><th className="px-3 py-2.5 text-start">Status</th><th className="px-3 py-2.5 text-start">Last error</th></tr></thead>
            <tbody>
              {PLATFORM_JOBS.map((j) => (
                <tr key={j.id} className={TABLE_ROW}><td className="px-3 py-2.5 font-mono text-xs">{j.id}</td><td className="px-3 py-2.5">{j.area}</td><td className="px-3 py-2.5">{j.schedule}</td><JobCells jobs={jobs} id={j.id} schedule={j.schedule} /></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="bk-h" className="flex flex-col gap-3">
        <h2 id="bk-h" className="text-base font-semibold">Backups</h2>
        {backups === null ? (
          <p className="text-sm text-destructive">Backup history could not be loaded.</p>
        ) : backups.length === 0 ? (
          <p className="text-sm text-muted-foreground">No backup has run yet.</p>
        ) : (
          <div className={`${TABLE_SHELL} outline-none focus-visible:ring-2 focus-visible:ring-ring`} tabIndex={0}>
            <table className="w-full text-sm">
              <thead><tr className={TABLE_HEAD_ROW}><th className="px-3 py-2.5 text-start">Started</th><th className="px-3 py-2.5 text-start">Status</th><th className="px-3 py-2.5 text-start">Trigger</th><th className="px-3 py-2.5 text-end">Size</th><th className="px-3 py-2.5 text-start">Verified</th><th className="px-3 py-2.5 text-start">Error</th></tr></thead>
              <tbody>
                {backups.map((b) => (
                  <tr key={b.id} className={TABLE_ROW}>
                    <td className="px-3 py-2.5 tabular-nums">{fmt(b.startedAt)}</td><td className="px-3 py-2.5">{b.status}</td><td className="px-3 py-2.5">{b.trigger}</td>
                    <td className="px-3 py-2.5 text-end tabular-nums">{b.sizeBytes != null ? `${(b.sizeBytes / 1048576).toFixed(1)} MB` : "—"}</td>
                    <td className="px-3 py-2.5">{b.verified ? "Yes" : "No"}</td><td className="px-3 py-2.5 text-xs text-muted-foreground">{b.error ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-xs text-muted-foreground">Restore is a manual operator procedure; restore events are not recorded by the app.</p>
      </section>

      <section aria-labelledby="del-h" className="flex flex-col gap-3">
        <h2 id="del-h" className="text-base font-semibold">Deletion queue</h2>
        {deletions === null ? (
          <p className="text-sm text-destructive">Deletion queue could not be loaded.</p>
        ) : deletions.length === 0 ? (
          <p className="text-sm text-muted-foreground">No tenants are pending deletion.</p>
        ) : (
          <div className={`${TABLE_SHELL} outline-none focus-visible:ring-2 focus-visible:ring-ring`} tabIndex={0}>
            <table className="w-full text-sm">
              <thead><tr className={TABLE_HEAD_ROW}><th className="px-3 py-2.5 text-start">Tenant</th><th className="px-3 py-2.5 text-start">Deleted</th><th className="px-3 py-2.5 text-start">Recoverable until</th><th className="px-3 py-2.5 text-start">State</th></tr></thead>
              <tbody>
                {deletions.map((t) => (
                  <tr key={t.id} className={TABLE_ROW}>
                    <td className="px-3 py-2.5"><Link className="underline underline-offset-4" href={`/super-admin/tenants/${t.id}`}>{t.name}</Link> <span className="text-xs text-muted-foreground">{t.subdomain}</span></td>
                    <td className="px-3 py-2.5 tabular-nums">{fmt(t.deletedAt)}</td><td className="px-3 py-2.5 tabular-nums">{fmt(t.deletionRecoveryExpiresAt)}</td>
                    <td className="px-3 py-2.5">{t.hardDeletedAt ? `Purged ${fmt(t.hardDeletedAt)}` : "In recovery window"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function JobCells({ jobs, id, schedule }: { jobs: Record<string, import("@/lib/job-health").JobHealthRow> | null; id: string; schedule: string }) {
  if (!jobs) return <td className="px-3 py-2.5 text-muted-foreground" colSpan={3}>Job health unavailable</td>;
  const key = Object.keys(jobs).find((k) => k === id || k.endsWith("-" + id));
  const row = key ? jobs[key] : undefined;
  const st = jobStatus(row, maxGapMs(schedule));
  const label = { never_ran: "No run recorded", failing: "Failing", stale: "Overdue", healthy: "Healthy" }[st];
  return (
    <>
      <td className="px-3 py-2.5 tabular-nums">{fmt(row?.lastOkAt)}</td>
      <td className="px-3 py-2.5"><span className={`inline-flex rounded-md border px-2 py-0.5 text-xs font-semibold ${st === "healthy" ? STATUS_STYLE.ok : st === "never_ran" ? STATUS_STYLE.not_configured : st === "stale" ? STATUS_STYLE.degraded : STATUS_STYLE.down}`}>{label}</span></td>
      <td className="px-3 py-2.5 text-xs text-muted-foreground" title={row?.lastError ?? undefined}>{row?.lastError ? `${fmt(row.lastErrorAt)}: ${row.lastError.slice(0, 80)}` : "—"}</td>
    </>
  );
}

function DepsTable({ deps }: { deps: DepResult[] }) {
  return (
    <div className={`${TABLE_SHELL} outline-none focus-visible:ring-2 focus-visible:ring-ring`} tabIndex={0}>
      <table className="w-full text-sm">
        <thead><tr className={TABLE_HEAD_ROW}><th className="px-3 py-2.5 text-start">Dependency</th><th className="px-3 py-2.5 text-start">Status</th><th className="px-3 py-2.5 text-end">Latency</th><th className="px-3 py-2.5 text-start">Detail</th></tr></thead>
        <tbody>
          {deps.map((d) => (
            <tr key={d.name} className={TABLE_ROW}>
              <td className="px-3 py-2.5 font-medium capitalize">{d.name}</td>
              <td className="px-3 py-2.5"><span className={`inline-flex rounded-md border px-2 py-0.5 text-xs font-semibold ${STATUS_STYLE[d.status]}`}>{d.status.replace("_", " ")}</span></td>
              <td className="px-3 py-2.5 text-end tabular-nums">{d.latencyMs != null ? `${d.latencyMs} ms` : "—"}</td>
              <td className="px-3 py-2.5 text-xs text-muted-foreground">{d.detail}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ConnectBlock({ c }: { c: ConnectHealth }) {
  return (
    <>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(Object.keys(c.counts) as (keyof typeof c.counts)[]).map((k) => (
          <div key={k} className="rounded-xl border bg-card p-3 shadow-2xs"><dt className="text-xs text-muted-foreground">{CONNECT_LABEL[k]}</dt><dd className="text-2xl font-semibold tabular-nums">{c.counts[k]}</dd></div>
        ))}
      </dl>
      {c.attention.length > 0 && (
        <details open={c.attention.length <= 8} className="group flex flex-col gap-2">
          <summary className="min-h-11 cursor-pointer text-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">{c.attention.length} tenant{c.attention.length === 1 ? "" : "s"} not in a healthy Stripe state (show or hide list)</summary>
        <div className={`${TABLE_SHELL} outline-none focus-visible:ring-2 focus-visible:ring-ring`} tabIndex={0}>
          <table className="w-full text-sm">
            <thead><tr className={TABLE_HEAD_ROW}><th className="px-3 py-2.5 text-start">Tenant</th><th className="px-3 py-2.5 text-start">State</th><th className="px-3 py-2.5 text-start">Disabled reason</th><th className="px-3 py-2.5 text-start">Last Stripe event</th></tr></thead>
            <tbody>
              {c.attention.map((a) => (
                <tr key={a.id} className={TABLE_ROW}>
                  <td className="px-3 py-2.5"><Link className="underline underline-offset-4" href={`/super-admin/tenants/${a.id}`}>{a.name}</Link> <span className="text-xs text-muted-foreground">{a.subdomain}</span></td>
                  <td className="px-3 py-2.5">{CONNECT_LABEL[a.state]}</td>
                  <td className="px-3 py-2.5 text-xs">{a.disabledReason ?? "—"}</td>
                  <td className="px-3 py-2.5 text-xs tabular-nums">{fmt(a.lastEventAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </details>
      )}
    </>
  );
}
