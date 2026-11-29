"use client"

import * as React from "react"
import { SearchIcon } from "lucide-react"
import { cn } from "@/lib/utils"

/** Presentational pieces for a combobox/listbox command list (no external deps). */
function CommandInput({ className, ...props }: React.ComponentProps<"input">) {
  return (
    <div className="flex h-11 items-center gap-2 border-b px-3">
      <SearchIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <input
        data-slot="command-input"
        role="combobox"
        aria-autocomplete="list"
        autoComplete="off"
        spellCheck={false}
        className={cn("h-full w-full bg-transparent text-base outline-none placeholder:text-muted-foreground md:text-sm", className)}
        {...props}
      />
    </div>
  )
}

function CommandList({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div data-slot="command-list" role="listbox" className={cn("max-h-80 overflow-y-auto p-1", className)} {...props} />
  )
}

function CommandGroup({
  heading,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & { heading?: string }) {
  const id = React.useId()
  return (
    <div role="group" aria-labelledby={heading ? id : undefined} className={className} {...props}>
      {heading && (
        <div id={id} className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
          {heading}
        </div>
      )}
      {children}
    </div>
  )
}

function CommandItem({ className, selected, ...props }: React.ComponentProps<"div"> & { selected?: boolean }) {
  return (
    <div
      data-slot="command-item"
      role="option"
      aria-selected={!!selected}
      data-selected={selected ? "true" : undefined}
      className={cn(
        "flex h-9 max-md:h-11 cursor-default items-center gap-2 rounded-md px-2 text-sm select-none data-[selected=true]:bg-muted data-[selected=true]:text-foreground",
        className
      )}
      {...props}
    />
  )
}

function CommandEmpty({ className, ...props }: React.ComponentProps<"div">) {
  return <div role="status" className={cn("px-3 py-6 text-center text-sm text-muted-foreground [overflow-wrap:anywhere]", className)} {...props} />
}

export { CommandInput, CommandList, CommandGroup, CommandItem, CommandEmpty }
