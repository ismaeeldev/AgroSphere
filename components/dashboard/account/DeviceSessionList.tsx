import type { DeviceSessionRow } from "@/lib/auth/device-sessions";

// F-433: server-rendered list of the staff member's signed-in devices.
export function DeviceSessionList({ rows, timezone }: { rows: DeviceSessionRow[]; timezone: string }) {
  if (rows.length === 0) return null;
  const fmt = (d: Date | null) => {
    if (!d) return "unknown";
    try {
      return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: timezone }).format(d);
    } catch {
      return d.toISOString();
    }
  };
  return (
    <ul className="flex flex-col divide-y divide-border/70 text-sm" aria-label="Signed-in devices">
      {rows.map((r) => (
        <li key={r.id} className="flex flex-col gap-0.5 py-2">
          <span className="font-medium text-foreground">
            {r.deviceLabel}
            {r.current ? <span className="ml-2 rounded-full border border-success/40 bg-success/10 px-2 py-0.5 text-xs font-medium text-success-ink">This device</span> : null}
          </span>
          <span className="text-muted-foreground">Last active {fmt(r.lastSeenAt)}{r.ipMasked ? ` · network ${r.ipMasked}` : ""}</span>
        </li>
      ))}
    </ul>
  );
}
