import Link from "next/link";
import { StepUpDownloadButton } from "@/components/platform/ui/StepUpDownloadButton";
import { NativeSelect } from "@/components/shared/NativeSelect";
import { PageHeader } from "@/components/shared/PageHeader";
import { TABLE_HEAD_ROW, TABLE_ROW, TABLE_SHELL } from "@/components/shared/table-styles";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SettingsNav } from "@/components/platform/settings/SettingsNav";
import { requireOwnerPage } from "@/lib/billing/owner-page";
import { LEGAL_DOCS, PAGE_SIZE, listAcceptances, parseAcceptanceFilters, tenantsBehindLatest } from "@/lib/platform-settings/legal-acceptance-view";

export const dynamic = "force-dynamic";
export const metadata = { title: "Legal acceptances | AgroSphere" };

export default async function LegalAcceptancePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireOwnerPage();
  const f = parseAcceptanceFilters(await searchParams);
  const [list, behind] = await Promise.all([listAcceptances(f).catch(() => null), tenantsBehindLatest().catch(() => null)]);
  const pages = list ? Math.max(1, Math.ceil(list.total / PAGE_SIZE)) : 1;
  const filterParams = { ...(f.doc ? { doc: f.doc } : {}), ...(f.version !== undefined ? { version: String(f.version) } : {}) };
  const q = (p: number) => `?${new URLSearchParams({ ...filterParams, page: String(p) })}`;
  const exportHref = `/api/super-admin/settings/legal-acceptance/export?${new URLSearchParams(filterParams)}`;
  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <PageHeader title="Legal acceptances" description="Which version of the Terms, Privacy Policy and DPA each tenant accepted at signup." breadcrumbs={[{ label: "Platform", href: "/super-admin" }, { label: "Settings", href: "/super-admin/settings" }, { label: "Legal acceptances" }]} />
      <SettingsNav current="/super-admin/settings/legal-acceptance" isOwner />
      {behind ? (
        <p className="rounded-xl border bg-card p-4 text-sm shadow-2xs">
          Current versions: {LEGAL_DOCS.map((d) => `${d} v${behind.current[d] ?? "-"}`).join(", ")}. <strong>{behind.behind}</strong> of {behind.totalActive} active tenants accepted an older version; <strong>{behind.noRecord}</strong> have no acceptance record (signed up before records were kept). The IP address is not stored with acceptances.
        </p>
      ) : null}
      <form method="get" className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">Document
          <NativeSelect name="doc" defaultValue={f.doc ?? ""}>
            <option value="">All</option>
            {LEGAL_DOCS.map((d) => <option key={d} value={d}>{d}</option>)}
          </NativeSelect>
        </label>
        <label className="flex flex-col gap-1 text-sm">Version
          <Input name="version" inputMode="numeric" pattern="[0-9]*" defaultValue={f.version ?? ""} className="min-h-11 w-24 bg-background" />
        </label>
        <Button type="submit" className="min-h-11 px-4">Filter</Button>
        <StepUpDownloadButton href={exportHref} filename={`legal-acceptance-${new Date().toISOString().slice(0, 10)}.csv`} />
      </form>
      {list === null ? (
        <p role="alert" className="text-sm text-destructive">Could not load acceptance records.</p>
      ) : list.rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No acceptance records match.</p>
      ) : (
        <div className={`${TABLE_SHELL} outline-none focus-visible:ring-2 focus-visible:ring-ring`} tabIndex={0}>
          <table className="w-full text-sm">
            <thead><tr className={TABLE_HEAD_ROW}><th className="px-3 py-2 text-start">Accepted (UTC)</th><th className="px-3 py-2 text-start">Tenant</th><th className="px-3 py-2 text-start">Applicant</th><th className="px-3 py-2 text-start">Terms</th><th className="px-3 py-2 text-start">Privacy</th><th className="px-3 py-2 text-start">DPA</th></tr></thead>
            <tbody>
              {list.rows.map((r) => (
                <tr key={r.id} className={TABLE_ROW}>
                  <td className="px-3 py-2 tabular-nums whitespace-nowrap">{r.acceptedAt.slice(0, 16).replace("T", " ")}</td>
                  <td className="px-3 py-2 break-words">{r.tenantName ?? "Deleted store"}</td>
                  <td className="px-3 py-2 break-all">{r.applicant}</td>
                  <td className="px-3 py-2 tabular-nums">v{r.versions.terms ?? "-"}</td>
                  <td className="px-3 py-2 tabular-nums">v{r.versions.privacy ?? "-"}</td>
                  <td className="px-3 py-2 tabular-nums">v{r.versions.dpa ?? "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list && pages > 1 ? (
        <nav aria-label="Pagination" className="flex items-center gap-3 text-sm">
          {f.page > 1 ? <Link className="min-h-11 content-center underline" href={q(f.page - 1)}>Previous</Link> : null}
          <span className="tabular-nums">Page {Math.min(f.page, pages)} of {pages} ({list.total} records)</span>
          {f.page < pages ? <Link className="min-h-11 content-center underline" href={q(f.page + 1)}>Next</Link> : null}
        </nav>
      ) : null}
    </div>
  );
}
