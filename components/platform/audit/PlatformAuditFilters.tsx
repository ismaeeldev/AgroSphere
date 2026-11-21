import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { FOCUS_RING } from "@/components/dashboard/audit/AuditLogView";

// Module 13.5 - filter bar: actor and store are search-then-pick (there can be hundreds of stores and thousands of users), plus
// action type, UTC date range and free-text search. Presentational only.

export interface PlatformFilterState { actorId: string; tenantId: string; action: string; from: string; to: string; search: string }
export interface Opt { value: string; label: string }

export interface FilterBarProps {
  filters: PlatformFilterState;
  onChange: (patch: Partial<PlatformFilterState>) => void;
  onClear: () => void;
  hasFilters: boolean;
  actors: Opt[];
  tenants: Opt[];
  actions: Opt[];
  onActorSearch: (q: string) => void;
  onTenantSearch: (q: string) => void;
  hideAction?: boolean;
}

function Pick(p: { id: string; label: string; items: Opt[]; value: string; onValue: (v: string) => void; onSearch: (q: string) => void; allLabel: string }) {
  const items = [{ value: "all", label: p.allLabel }, ...p.items];
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={`${p.id}-q`} className="text-[11px] font-medium uppercase leading-none tracking-[0.06em] text-muted-foreground">{p.label}</Label>
      <div className="flex gap-2">
        <Input id={`${p.id}-q`} type="search" placeholder="Search..." maxLength={100} onChange={(e) => p.onSearch(e.target.value)} className={cn("h-11 w-28", FOCUS_RING)} />
        <Select value={p.value} onValueChange={(v) => p.onValue(String(v))} items={items}>
          <SelectTrigger aria-label={`${p.label} filter`} className={cn("h-11 w-full md:w-48", FOCUS_RING)}><SelectValue placeholder={p.allLabel} /></SelectTrigger>
          <SelectContent>{items.map((i) => (<SelectItem key={i.value} value={i.value}>{i.label}</SelectItem>))}</SelectContent>
        </Select>
      </div>
    </div>
  );
}

export function PlatformFilterBar(p: FilterBarProps) {
  const actionItems = [{ value: "all", label: "All activity" }, ...p.actions];
  const tenants = [{ value: "platform", label: "Platform (no store)" }, ...p.tenants];
  return (
    <form role="search" aria-label="Filter the platform audit log" onSubmit={(e) => e.preventDefault()} className="flex flex-col gap-3 rounded-xl border bg-card p-3 shadow-xs md:flex-row md:flex-wrap md:items-end">
      <div className="flex flex-col gap-1">
        <Label htmlFor="paudit-search" className="text-[11px] font-medium uppercase leading-none tracking-[0.06em] text-muted-foreground">Search</Label>
        <Input id="paudit-search" type="search" placeholder="Activity, actor, store or detail..." value={p.filters.search} maxLength={100} onChange={(e) => p.onChange({ search: e.target.value })} className={cn("h-11 w-full md:w-64", FOCUS_RING)} />
      </div>
      <Pick id="paudit-actor" label="Actor" items={p.actors} value={p.filters.actorId} onValue={(v) => p.onChange({ actorId: v })} onSearch={p.onActorSearch} allLabel="All actors" />
      <Pick id="paudit-tenant" label="Store" items={tenants} value={p.filters.tenantId} onValue={(v) => p.onChange({ tenantId: v })} onSearch={p.onTenantSearch} allLabel="All stores" />
      {!p.hideAction && (
        <div className="flex flex-col gap-1">
          <span id="paudit-action-label" className="text-[11px] font-medium uppercase leading-none tracking-[0.06em] text-muted-foreground">Activity type</span>
          <Select value={p.filters.action} onValueChange={(v) => p.onChange({ action: String(v) })} items={actionItems}>
            <SelectTrigger aria-labelledby="paudit-action-label" className={cn("min-h-11 w-full md:min-h-9 md:w-60", FOCUS_RING)}><SelectValue placeholder="All activity" /></SelectTrigger>
            <SelectContent>{actionItems.map((i) => (<SelectItem key={i.value} value={i.value}>{i.label}</SelectItem>))}</SelectContent>
          </Select>
        </div>
      )}
      <div className="flex gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <Label htmlFor="paudit-from" className="text-[11px] font-medium uppercase leading-none tracking-[0.06em] text-muted-foreground">From (UTC)</Label>
          <Input id="paudit-from" type="date" value={p.filters.from} max={p.filters.to || undefined} onChange={(e) => p.onChange({ from: e.target.value })} className={cn("h-11 md:w-40", FOCUS_RING)} />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <Label htmlFor="paudit-to" className="text-[11px] font-medium uppercase leading-none tracking-[0.06em] text-muted-foreground">To (UTC)</Label>
          <Input id="paudit-to" type="date" value={p.filters.to} min={p.filters.from || undefined} onChange={(e) => p.onChange({ to: e.target.value })} className={cn("h-11 md:w-40", FOCUS_RING)} />
        </div>
      </div>
      {p.hasFilters && <Button type="button" variant="ghost" onClick={p.onClear} className={cn("min-h-11 self-start md:self-end", FOCUS_RING)}>Clear filters</Button>}
    </form>
  );
}
