import { cn } from "@/lib/utils";
import { formatWhen } from "@/components/dashboard/audit/AuditLogView";
import type { ImpersonationSessionDTO } from "@/lib/audit/platform-shared";

// Module 13.5 - impersonation sub-view: one card per canonical ImpersonationSession row. The reason is rendered in full
// (whitespace preserved, wrapped, never clamped or truncated) because it is the primary oversight artifact.

export function formatDuration(sec: number | null): string {
  if (sec === null) return "In progress";
  if (!Number.isFinite(sec) || sec < 0) return "Unknown";
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  return m < 60 ? `${m}m ${sec % 60}s` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

const STATE_LABEL = { active: "Active", ended: "Ended", expired: "Expired (timed out)" } as const;

export function ImpersonationList({ sessions }: { sessions: ImpersonationSessionDTO[] }) {
  return (
    <ul className="flex flex-col gap-3" aria-label="Impersonation sessions, newest first">
      {sessions.map((s) => (
        <li key={s.id} className="rounded-lg border bg-card p-4" data-testid="impersonation-session">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="min-w-0 break-words text-sm font-medium text-foreground">
              {s.adminName}
              {s.adminEmail && <span className="font-normal text-muted-foreground"> ({s.adminEmail})</span>}
              <span className="font-normal text-muted-foreground"> impersonated </span>
              {s.tenantName ?? "a deleted store"}
              {s.tenantSubdomain && <span className="font-normal text-muted-foreground"> ({s.tenantSubdomain})</span>}
            </p>
            <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", s.state === "active" ? "bg-warning/15 text-warning-ink" : "bg-muted text-muted-foreground")}>
              {STATE_LABEL[s.state]}
            </span>
          </div>
          <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
            <div><dt className="text-xs text-muted-foreground">Started</dt><dd><time dateTime={s.startedAt}>{formatWhen(s.startedAt)}</time></dd></div>
            <div><dt className="text-xs text-muted-foreground">Ended</dt><dd>{s.endedAt ? <time dateTime={s.endedAt}>{formatWhen(s.endedAt)}</time> : s.state === "expired" ? "Timed out" : "Not ended yet"}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Duration</dt><dd>{formatDuration(s.durationSeconds)}</dd></div>
          </dl>
          <div className="mt-3">
            <p className="text-xs text-muted-foreground">Reason given</p>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm text-foreground" data-testid="impersonation-reason">{s.reason}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
