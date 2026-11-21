import { ChevronRight } from "lucide-react";
import { TABLE_SHELL, TABLE_HEAD_ROW, TABLE_ROW, TABLE_ROW_DETAIL, LIST_CARD } from "@/components/shared/table-styles";
import { cn } from "@/lib/utils";
import { DetailPanel, FOCUS_RING, formatWhen } from "@/components/dashboard/audit/AuditLogView";
import type { PlatformAuditEntryDTO } from "@/lib/audit/platform-shared";

// Module 13.5 - desktop table row + mobile card for one platform audit entry. Same expandable-detail pattern as Module 12.7
// (DetailPanel is imported, not forked). Everything is rendered as React text (never HTML); tokens only.

export type FullState = { key: string; value: string }[] | "loading" | "error" | undefined;
export interface RowProps {
  e: PlatformAuditEntryDTO;
  open: boolean;
  onToggle: (id: string) => void;
  full: FullState;
  onViewFull: (id: string) => void;
}

export function TenantCell({ e }: { e: PlatformAuditEntryDTO }) {
  if (!e.tenantId) return <span className="text-muted-foreground">Platform</span>;
  if (e.tenantDeleted) return <span className="text-muted-foreground" title={e.tenantId}>Deleted store <span className="text-xs">({e.tenantId.slice(0, 8)})</span></span>;
  return (
    <div className="flex min-w-0 flex-col">
      <span className="truncate font-medium text-foreground">{e.tenantName}</span>
      <span className="truncate text-xs text-muted-foreground">{e.tenantSubdomain}</span>
    </div>
  );
}

function ActorCell({ e }: { e: PlatformAuditEntryDTO }) {
  return (
    <div className="flex min-w-0 flex-col">
      <span className="truncate font-medium text-foreground">{e.actorName}</span>
      {e.actorEmail && <span className="truncate text-xs text-muted-foreground">{e.actorEmail}</span>}
    </div>
  );
}

function ImpersonationBadge() {
  return <span className="ml-2 inline-flex items-center rounded-full bg-warning/15 px-2 py-0.5 text-xs font-medium text-foreground">Impersonation</span>;
}

function Toggle({ e, open, onToggle }: Pick<RowProps, "e" | "open" | "onToggle">) {
  return (
    <button
      type="button"
      onClick={() => onToggle(e.id)}
      aria-expanded={open}
      aria-controls={`audit-detail-${e.id}`}
      aria-label={`${open ? "Hide" : "Show"} details: ${e.description}`}
      className={cn("inline-flex size-11 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground", FOCUS_RING)}
    >
      <ChevronRight className={cn("size-4 transition-transform motion-reduce:transition-none", open && "rotate-90")} aria-hidden="true" />
    </button>
  );
}

export function PlatformDesktopRow({ e, open, onToggle, full, onViewFull }: RowProps) {
  return (
    <>
      <tr className={cn("min-h-12 align-top", TABLE_ROW)} data-testid="audit-row">
        <td className="w-12 px-2 py-1"><Toggle e={e} open={open} onToggle={onToggle} /></td>
        <td className="whitespace-nowrap px-4 py-3 text-muted-foreground"><time dateTime={e.createdAt}>{formatWhen(e.createdAt)}</time></td>
        <td className="max-w-[16rem] px-4 py-3"><ActorCell e={e} /></td>
        <td className="max-w-[14rem] px-4 py-3"><TenantCell e={e} /></td>
        <td className="break-words px-4 py-3 text-foreground">{e.description}{e.isImpersonation && <ImpersonationBadge />}</td>
      </tr>
      {open && (
        <tr className={TABLE_ROW_DETAIL}>
          <td />
          <td colSpan={4} className="px-4 pb-4 pt-1"><DetailPanel e={e} full={full} onViewFull={onViewFull} /></td>
        </tr>
      )}
    </>
  );
}

export function PlatformMobileCard({ e, open, onToggle, full, onViewFull }: RowProps) {
  return (
    <li className={LIST_CARD} data-testid="audit-card">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <p className="break-words text-sm font-medium text-foreground">{e.description}{e.isImpersonation && <ImpersonationBadge />}</p>
          <div className="space-y-0.5 text-xs text-muted-foreground">
            <ActorCell e={e} />
            <TenantCell e={e} />
            <time dateTime={e.createdAt}>{formatWhen(e.createdAt)}</time>
          </div>
        </div>
        <Toggle e={e} open={open} onToggle={onToggle} />
      </div>
      {open && <div className="mt-2 border-t pt-2"><DetailPanel e={e} full={full} onViewFull={onViewFull} /></div>}
    </li>
  );
}
