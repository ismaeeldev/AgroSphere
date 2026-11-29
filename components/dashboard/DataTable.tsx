"use client";

import { DataTable as BaseDataTable, type DataTableProps, type RowAction } from "@/components/shared/DataTable";

export type { RowAction };

// Below md every row renders as a card (no horizontal scroll); pass mobileCards={false} to opt out.
// Dashboard flavour of the shared DataTable: the density toggle and column-visibility menu are on by
// default once a table has enough rows for them to matter (the shared table, also used by Super Admin
// and the storefront profile, keeps them opt-in so those surfaces are unchanged).
export function DataTable<TData>(props: DataTableProps<TData>) {
  return <BaseDataTable<TData> {...props} toolbar={props.toolbar ?? props.data.length > 5} richFooter={props.richFooter ?? true} mobileCards={props.mobileCards ?? true} />;
}
