// Class recipes for hand-rolled tables/lists that cannot use <DataTable> (expandable audit rows, report tables), so they
// still look and behave exactly like it: same shell, header row, row hover/focus rail and card shell.
export const TABLE_SHELL = "relative overflow-x-auto rounded-xl border bg-card shadow-xs [scrollbar-width:thin] [scrollbar-color:color-mix(in_oklab,var(--foreground)_14%,transparent)_transparent]";
export const TABLE_HEAD_ROW = "h-11 border-b bg-muted/60 text-start text-xs font-semibold tracking-wide text-muted-foreground";
export const TABLE_ROW =
  "border-b border-border/70 text-start transition-colors duration-150 last:border-0 hover:bg-primary-ink/[0.035] focus-within:bg-primary-ink/[0.035] motion-reduce:transition-none [&>td:first-child]:transition-shadow hover:[&>td:first-child]:shadow-[inset_3px_0_0_var(--primary-ink)] focus-within:[&>td:first-child]:shadow-[inset_3px_0_0_var(--primary-ink)]";
export const TABLE_ROW_DETAIL = "border-b bg-muted/25";
export const LIST_CARD = "rounded-xl border bg-card p-3 shadow-xs";
