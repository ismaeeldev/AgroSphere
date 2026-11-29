"use client"

import * as React from "react"
import { cn } from "@/lib/utils"

function Table({ className, ...props }: React.ComponentProps<"table">) {
  return (
    <div
      data-slot="table-container"
      // Horizontally scrollable: keyboard users must be able to focus it to scroll (axe scrollable-region-focusable).
      tabIndex={0}
      className="relative w-full overflow-x-auto outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset [scrollbar-width:thin] [scrollbar-color:color-mix(in_oklab,var(--foreground)_14%,transparent)_transparent]"
    >
      <table
        data-slot="table"
        className={cn("w-full caption-bottom text-sm", className)}
        {...props}
      />
    </div>
  )
}

function TableHeader({ className, sticky = false, ...props }: React.ComponentProps<"thead"> & { sticky?: boolean }) {
  return (
    <thead
      data-slot="table-header"
      className={cn("bg-muted/40 [&_tr]:border-b", sticky && "sticky top-0 z-10 bg-background shadow-sm", className)}
      {...props}
    />
  )
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return (
    <tbody
      data-slot="table-body"
      className={cn("[&_tr:last-child]:border-0", className)}
      {...props}
    />
  )
}

function TableFooter({ className, ...props }: React.ComponentProps<"tfoot">) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn(
        "border-t bg-muted/50 font-medium [&>tr]:last:border-b-0",
        className
      )}
      {...props}
    />
  )
}

function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        "group/row border-b border-border/70 transition-colors duration-150 hover:bg-primary-ink/[0.035] focus-within:bg-primary-ink/[0.035] has-aria-expanded:bg-primary-ink/[0.05] data-[state=selected]:bg-primary-ink/[0.07] motion-reduce:transition-none",
        // Accent rail: a 3px brand bar on the row's first cell for hover, keyboard focus and selection (box-shadow, no layout shift).
        "[&>td:first-child]:transition-shadow [&>td:first-child]:duration-150 hover:[&>td:first-child]:shadow-[inset_3px_0_0_var(--primary-ink)] focus-within:[&>td:first-child]:shadow-[inset_3px_0_0_var(--primary-ink)] data-[state=selected]:[&>td:first-child]:shadow-[inset_3px_0_0_var(--primary-ink)] motion-reduce:[&>td:first-child]:transition-none",
        className
      )}
      {...props}
    />
  )
}

function TableHead({ className, ...props }: React.ComponentProps<"th">) {
  return (
    <th
      scope="col"
      data-slot="table-head"
      className={cn(
        "h-10 px-3 text-start align-middle text-xs font-semibold tracking-wide whitespace-nowrap text-muted-foreground [&:has([role=checkbox])]:pe-0",
        className
      )}
      {...props}
    />
  )
}

function TableCell({ className, ...props }: React.ComponentProps<"td">) {
  return (
    <td
      data-slot="table-cell"
      className={cn(
        "h-10 px-3 py-2 text-start align-middle whitespace-nowrap [&:has([role=checkbox])]:pe-0",
        className
      )}
      {...props}
    />
  )
}

function TableCaption({
  className,
  ...props
}: React.ComponentProps<"caption">) {
  return (
    <caption
      data-slot="table-caption"
      className={cn("mt-4 text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
}
