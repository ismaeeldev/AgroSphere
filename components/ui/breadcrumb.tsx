import * as React from "react"
import Link from "next/link"
import { ChevronRightIcon, MoreHorizontalIcon } from "lucide-react"
import { cn } from "@/lib/utils"

function Breadcrumb({ className, ...props }: React.ComponentProps<"nav">) {
  return <nav aria-label="Breadcrumb" data-slot="breadcrumb" className={className} {...props} />
}

function BreadcrumbList({ className, ...props }: React.ComponentProps<"ol">) {
  return (
    <ol
      data-slot="breadcrumb-list"
      className={cn("flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

function BreadcrumbItem({ className, ...props }: React.ComponentProps<"li">) {
  return <li data-slot="breadcrumb-item" className={cn("inline-flex min-w-0 items-center gap-1.5 break-words", className)} {...props} />
}

function BreadcrumbLink({ className, href, ...props }: React.ComponentProps<typeof Link>) {
  return (
    <Link
      data-slot="breadcrumb-link"
      href={href}
      className={cn(
        "rounded-sm transition-colors duration-150 hover:text-foreground max-md:inline-flex max-md:min-h-11 max-md:items-center focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none motion-reduce:transition-none",
        className
      )}
      {...props}
    />
  )
}

function BreadcrumbPage({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="breadcrumb-page"
      aria-current="page"
      className={cn("font-medium text-foreground", className)}
      {...props}
    />
  )
}

function BreadcrumbSeparator({ className, children, ...props }: React.ComponentProps<"li">) {
  return (
    <li
      data-slot="breadcrumb-separator"
      role="presentation"
      aria-hidden="true"
      className={cn("[&>svg]:size-4", className)}
      {...props}
    >
      {children ?? <ChevronRightIcon className="rtl:-scale-x-100" />}
    </li>
  )
}

function BreadcrumbEllipsis({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="breadcrumb-ellipsis"
      aria-hidden="true"
      className={cn("inline-flex size-6 items-center justify-center", className)}
      {...props}
    >
      <MoreHorizontalIcon className="size-4" />
    </span>
  )
}

export type BreadcrumbEntry = { label: string; href?: string }

/** Renders items; the last is the current page. On small screens middle items collapse to an ellipsis. */
function Breadcrumbs({ items, className }: { items: BreadcrumbEntry[]; className?: string }) {
  const lastIdx = items.length - 1
  const collapsible = items.length > 2
  return (
    <Breadcrumb className={className}>
      <BreadcrumbList>
        {items.map((it, i) => {
          const isMiddle = collapsible && i > 0 && i < lastIdx
          const isLast = i === lastIdx
          return (
            <React.Fragment key={`${i}-${it.label}`}>
              {i > 0 && <BreadcrumbSeparator className={isMiddle ? "hidden sm:block" : undefined} />}
              {isMiddle && i === 1 && (
                <>
                  <BreadcrumbItem className="sm:hidden">
                    <BreadcrumbEllipsis />
                    <span className="sr-only">
                      {items
                        .slice(1, lastIdx)
                        .map((m) => m.label)
                        .join(", ")}
                    </span>
                  </BreadcrumbItem>
                  <BreadcrumbSeparator className="sm:hidden" />
                </>
              )}
              <BreadcrumbItem className={isMiddle ? "hidden sm:inline-flex" : undefined}>
                {isLast ? (
                  <BreadcrumbPage>{it.label}</BreadcrumbPage>
                ) : it.href ? (
                  <BreadcrumbLink href={it.href}>{it.label}</BreadcrumbLink>
                ) : (
                  <span>{it.label}</span>
                )}
              </BreadcrumbItem>
            </React.Fragment>
          )
        })}
      </BreadcrumbList>
    </Breadcrumb>
  )
}

export {
  Breadcrumb,
  BreadcrumbList,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbPage,
  BreadcrumbSeparator,
  BreadcrumbEllipsis,
  Breadcrumbs,
}
