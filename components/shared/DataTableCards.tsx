"use client";

import type { ReactNode } from "react";
import { flexRender, type Row, type Table } from "@tanstack/react-table";
import { ArrowDown, ArrowUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { MobileCardSkeleton } from "@/components/shared/LoadingSkeleton";
import { NativeSelect } from "@/components/shared/NativeSelect";

// Mobile (below md) card rendering for the shared DataTable. Pure column planning is exported for tests.
export type MobileRole = "title" | "subtitle" | "badge" | "field" | "actions" | "hidden";
export interface PlanCol { id: string; header: string; mobile?: MobileRole }
export interface MobilePlan { title?: string; subtitle: string[]; badges: string[]; fields: string[]; actions?: string }

const BADGE_ID = /status|state|outcome|published/i;
const MAX_DEFAULT_FIELDS = 4;

/** Explicit `meta.mobile` wins; otherwise: id "actions" -> actions, first column -> title, status-like -> badge, next 4 -> fields, rest hidden. */
export function planMobileColumns(cols: PlanCol[]): MobilePlan {
  const plan: MobilePlan = { subtitle: [], badges: [], fields: [] };
  const rest: PlanCol[] = [];
  for (const c of cols) {
    const m = c.mobile;
    if (m === "hidden") continue;
    if (m === "actions" || (!m && c.id === "actions")) { plan.actions = c.id; continue; }
    if (m === "title" && !plan.title) { plan.title = c.id; continue; }
    if (m === "subtitle") { plan.subtitle.push(c.id); continue; }
    if (m === "badge") { plan.badges.push(c.id); continue; }
    if (m === "field") { plan.fields.push(c.id); continue; }
    rest.push(c);
  }
  if (!plan.title) {
    const first = rest.find((c) => !BADGE_ID.test(c.id)) ?? rest[0];
    if (first) { plan.title = first.id; rest.splice(rest.indexOf(first), 1); }
  }
  const badge = plan.badges.length === 0 ? rest.find((c) => BADGE_ID.test(c.id)) : undefined;
  if (badge) { plan.badges.push(badge.id); rest.splice(rest.indexOf(badge), 1); }
  plan.fields.push(...rest.slice(0, Math.max(0, MAX_DEFAULT_FIELDS - plan.fields.length)).map((c) => c.id));
  return plan;
}

export { MobileCardSkeleton };

export function MobileSortBar<TData>({ table, ariaLabel }: { table: Table<TData>; ariaLabel?: string }) {
  const sortable = table.getAllLeafColumns().filter((c) => c.getCanSort() && typeof c.columnDef.header === "string");
  if (sortable.length === 0) return null;
  const active = table.getState().sorting[0];
  const dir = active?.desc ? "desc" : "asc";
  const id = `mobile-sort-${(ariaLabel ?? "table").replace(/\s+/g, "-")}`;
  return (
    <div className="flex items-center gap-2 border-b bg-muted/25 px-3 py-2 md:hidden" data-mobile-sort>
      <label className="text-xs font-medium text-muted-foreground" htmlFor={id}>Sort by</label>
      <NativeSelect
        id={id}
        value={active?.id ?? ""}
        onChange={(e) => table.setSorting(e.target.value ? [{ id: e.target.value, desc: dir === "desc" }] : [])}
        wrapperClassName="min-w-0 flex-1"
      >
        <option value="">Default</option>
        {sortable.map((c) => <option key={c.id} value={c.id}>{c.columnDef.header as string}</option>)}
      </NativeSelect>
      <button
        type="button"
        disabled={!active}
        aria-label={dir === "asc" ? "Sorted ascending, switch to descending" : "Sorted descending, switch to ascending"}
        onClick={() => active && table.setSorting([{ id: active.id, desc: !active.desc }])}
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg border bg-background text-foreground shadow-xs outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 motion-reduce:transition-none"
      >
        {dir === "asc" ? <ArrowUp className="size-4" aria-hidden="true" /> : <ArrowDown className="size-4" aria-hidden="true" />}
      </button>
    </div>
  );
}

export function MobileCards<TData>({
  table,
  rows,
  selectionHeader,
  renderCard,
}: {
  table: Table<TData>;
  rows: Row<TData>[];
  selectionHeader?: ReactNode;
  renderCard?: (row: TData) => ReactNode;
}) {
  const visible = table.getVisibleLeafColumns().filter((c) => c.id !== "__selection");
  const plan = planMobileColumns(visible.map((c) => ({
    id: c.id,
    header: typeof c.columnDef.header === "string" ? c.columnDef.header : c.id,
    mobile: c.columnDef.meta?.mobile,
  })));
  const label = (id: string) => {
    const h = visible.find((c) => c.id === id)?.columnDef.header;
    return typeof h === "string" ? h : id.replace(/[-_]+/g, " ").replace(/^./, (x) => x.toUpperCase());
  };
  return (
    <div className="md:hidden" data-mobile-cards>
      {selectionHeader}
      <ul className="divide-y">
        {rows.map((row) => {
          const cell = (id: string) => {
            const c = row.getVisibleCells().find((x) => x.column.id === id);
            return c ? flexRender(c.column.columnDef.cell, c.getContext()) : null;
          };
          const selectCell = row.getVisibleCells().find((x) => x.column.id === "__selection");
          return (
            <li
              key={row.id}
              data-state={row.getIsSelected() ? "selected" : undefined}
              className={cn("flex flex-wrap items-start gap-2 p-3 transition-colors duration-150 motion-reduce:transition-none", "active:bg-primary-ink/[0.04]", row.getIsSelected() && "bg-primary-ink/[0.07] shadow-[inset_3px_0_0_var(--primary-ink)]")}
            >
              {selectCell && <div className="flex size-11 shrink-0 items-center justify-center [&_[role=checkbox]]:relative [&_[role=checkbox]]:after:absolute [&_[role=checkbox]]:after:-inset-4 [&_[role=checkbox]]:after:content-['']">{flexRender(selectCell.column.columnDef.cell, selectCell.getContext())}</div>}
              <div className="min-w-0 flex-1 basis-48">
                {renderCard ? renderCard(row.original) : (
                  <>
                    <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 basis-44 overflow-hidden break-words text-sm font-semibold text-foreground [&_.whitespace-nowrap]:whitespace-normal [&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center">
                        {plan.title ? cell(plan.title) : null}
                      </div>
                      {plan.badges.length > 0 && <div className="flex shrink-0 flex-wrap justify-end gap-1">{plan.badges.map((bid) => <span key={bid}>{cell(bid)}</span>)}</div>}
                    </div>
                    {plan.subtitle.map((sid) => <div key={sid} className="min-w-0 break-words text-xs text-muted-foreground">{cell(sid)}</div>)}
                    {plan.fields.length > 0 && (
                      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                        {plan.fields.map((fid) => (
                          <div key={fid} className="min-w-0">
                            <dt className="text-xs text-muted-foreground">{label(fid)}</dt>
                            <dd className="min-w-0 break-words text-foreground tabular-nums">{cell(fid)}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  </>
                )}
              </div>
              {plan.actions && <div className="ml-auto shrink-0 [&_button]:min-h-11 [&_button]:min-w-11" data-mobile-actions>{cell(plan.actions)}</div>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
