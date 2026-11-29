import { impersonationDurationLabel, type TenantImpersonationRow } from "@/lib/impersonation-history";

// F-614: server-rendered list of AgroSphere support sessions in this store (owner only).
export function SupportAccessList({ rows, timezone }: { rows: TenantImpersonationRow[]; timezone: string }) {
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">AgroSphere support has never opened a session in your store.</p>;
  const fmt = (d: Date) => {
    try {
      return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: timezone }).format(d);
    } catch {
      return d.toISOString();
    }
  };
  return (
    <ul className="flex flex-col divide-y divide-border/70 text-sm" aria-label="Support sessions">
      {rows.map((r) => (
        <li key={r.id} className="flex flex-col gap-0.5 py-2">
          <span className="font-medium text-foreground">{fmt(r.startedAt)} <span className="font-normal text-muted-foreground">· {impersonationDurationLabel(r)}</span></span>
          <span className="break-words text-muted-foreground">Reason: {r.reason}</span>
        </li>
      ))}
    </ul>
  );
}
