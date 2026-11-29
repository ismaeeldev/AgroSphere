import { PageHeader } from "@/components/shared/PageHeader";
import { TABLE_HEAD_ROW, TABLE_ROW, TABLE_SHELL } from "@/components/shared/table-styles";
import { SettingsNav } from "@/components/platform/settings/SettingsNav";
import { requireOwnerPage } from "@/lib/billing/owner-page";
import { withPlatformContext } from "@/lib/auth-db";
import { envHealth } from "@/lib/platform-settings/env-health";

export const dynamic = "force-dynamic";
export const metadata = { title: "Email log and environment | AgroSphere" };

// Owner-only. Environment health shows presence booleans ONLY (never a value); the email log shows masked recipients and subjects, never bodies.
export default async function SystemHealthPage() {
  await requireOwnerPage();
  const [rows, health] = await Promise.all([
    withPlatformContext((tx) => tx.platformEmailLog.findMany({ orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 100 })).catch(() => null),
    Promise.resolve(envHealth()),
  ]);
  const failed = rows?.filter((r) => r.status === "failed").length ?? 0;
  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <PageHeader title="Email log and environment" description="Delivery results of the last 100 transactional emails and which integrations are configured." breadcrumbs={[{ label: "Platform", href: "/super-admin" }, { label: "Settings", href: "/super-admin/settings" }, { label: "Email log and environment" }]} />
      <SettingsNav current="/super-admin/settings/system-health" isOwner />
      <section aria-labelledby="env-h" className="rounded-xl border bg-card p-4 shadow-2xs">
        <h2 id="env-h" className="mb-3 text-base font-semibold">Environment</h2>
        <ul className="grid gap-2 sm:grid-cols-2">
          {health.map((h) => (
            <li key={h.key} className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm">
              <span>{h.label}</span>
              <span className={h.configured ? "inline-flex items-center rounded-md border border-success/40 bg-success/15 px-2 py-0.5 text-xs font-semibold text-foreground" : "inline-flex items-center rounded-md border border-destructive/40 bg-destructive/10 px-2 py-0.5 text-xs font-semibold text-destructive"}>{h.configured ? "Configured" : "Missing"}</span>
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="mail-h" className="rounded-xl border bg-card p-4 shadow-2xs">
        <h2 id="mail-h" className="mb-1 text-base font-semibold">Recent emails</h2>
        {rows === null ? (
          <p role="alert" className="text-sm text-destructive">Could not load the email log.</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No emails have been sent since logging began.</p>
        ) : (
          <>
            <p className="mb-3 text-sm text-muted-foreground">{rows.length} shown, {failed} failed. Entries are kept 90 days.</p>
            <div className={`${TABLE_SHELL} outline-none focus-visible:ring-2 focus-visible:ring-ring`} tabIndex={0}>
              <table className="w-full text-sm">
                <thead><tr className={TABLE_HEAD_ROW}><th className="px-3 py-2 text-start">Time (UTC)</th><th className="px-3 py-2 text-start">To</th><th className="px-3 py-2 text-start">Subject</th><th className="px-3 py-2 text-start">Result</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className={TABLE_ROW}>
                      <td className="px-3 py-2 tabular-nums whitespace-nowrap">{r.createdAt.toISOString().slice(0, 16).replace("T", " ")}</td>
                      <td className="px-3 py-2 break-all">{r.toMasked}</td>
                      <td className="px-3 py-2 break-words">{r.subject}</td>
                      <td className={`px-3 py-2 ${r.status === "sent" ? "" : "text-destructive"}`}>{r.status === "sent" ? "Sent" : `Failed${r.errorName ? ` (${r.errorName})` : ""}`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
