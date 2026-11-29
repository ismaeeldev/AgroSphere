import * as React from "react"
import { cn } from "@/lib/utils"

/** One-line empty row for widgets and cards. */
export function InlineEmpty({
  icon: Icon,
  children,
  action,
  className,
}: {
  icon?: React.ComponentType<{ className?: string }>
  children: React.ReactNode
  action?: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn("flex min-h-10 items-center gap-2 px-1 py-2 text-sm text-muted-foreground", className)}>
      {Icon && <Icon className="size-4 shrink-0" aria-hidden="true" />}
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{children}</span>
      {action}
    </div>
  )
}
