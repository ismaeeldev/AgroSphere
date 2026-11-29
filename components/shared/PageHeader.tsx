import * as React from "react";
import Link from "next/link";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Standard page header. Flat (no entry animation), text-xl title, accessible breadcrumb that
 * collapses middle crumbs on mobile, optional back link.
 */

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

export interface PageHeaderProps extends React.HTMLAttributes<HTMLDivElement> {
  title: string;
  description?: React.ReactNode;
  breadcrumbs?: BreadcrumbItem[];
  actions?: React.ReactNode;
  badge?: React.ReactNode;
  /** Optional "Back" link rendered above the title. */
  backHref?: string;
  backLabel?: string;
}

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

export function PageHeader({
  title,
  description,
  breadcrumbs,
  actions,
  badge,
  backHref,
  backLabel = "Back",
  className,
  children,
  ...props
}: PageHeaderProps) {
  // The dashboard topbar already shows "Dashboard > Section"; a two-crumb trail that starts at the dashboard home would just repeat it.
  if (breadcrumbs && breadcrumbs.length <= 2 && (breadcrumbs[0]?.href === "/dashboard" || breadcrumbs[0]?.href === "/super-admin")) breadcrumbs = undefined;
  const last = breadcrumbs ? breadcrumbs.length - 1 : -1;
  return (
    <div className={cn("relative flex flex-col gap-3 pb-4 pt-1", className)} {...props}>
      {backHref && (
        <Link
          href={backHref}
          className={cn("inline-flex min-h-8 max-md:min-h-11 w-fit items-center gap-1 rounded-md pe-2 text-xs font-medium text-muted-foreground transition-colors duration-150 hover:text-foreground", FOCUS)}
        >
          <ArrowLeft className="size-4 rtl:-scale-x-100" aria-hidden="true" />
          {backLabel}
        </Link>
      )}
      {breadcrumbs && breadcrumbs.length > 0 && (
        <nav aria-label="Breadcrumb" className="min-w-0">
          <ol className="flex items-center gap-1 text-xs text-muted-foreground">
            {breadcrumbs.map((crumb, idx) => {
              const isLast = idx === last;
              // On mobile show only the first and last crumb; middle ones collapse.
              const middle = idx > 0 && idx < last;
              return (
                <React.Fragment key={idx}>
                  {idx > 0 && (
                    <li aria-hidden="true" className={cn("flex shrink-0", middle && "hidden sm:flex")}>
                      <ChevronRight className="size-3.5 text-muted-foreground/60 rtl:-scale-x-100" />
                    </li>
                  )}
                  {idx === 1 && last > 1 && (
                    <li aria-hidden="true" className="flex shrink-0 items-center gap-1 sm:hidden">
                      <span>…</span>
                      <ChevronRight className="size-3.5 text-muted-foreground/60 rtl:-scale-x-100" />
                    </li>
                  )}
                  <li className={cn("min-w-0", middle && "hidden sm:block")}>
                    {crumb.href && !isLast ? (
                      <Link
                        href={crumb.href}
                        className={cn("inline-flex items-center max-md:min-h-11 rounded-sm px-1 py-1 transition-colors duration-150 hover:text-foreground", FOCUS)}
                      >
                        {crumb.label}
                      </Link>
                    ) : (
                      <span
                        title={crumb.label}
                        className={cn("block truncate px-1 py-1 font-medium", isLast && "text-foreground")}
                        aria-current={isLast ? "page" : undefined}
                      >
                        {crumb.label}
                      </span>
                    )}
                  </li>
                </React.Fragment>
              );
            })}
          </ol>
        </nav>
      )}

      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between sm:gap-6">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span aria-hidden="true" className="h-6 w-1 shrink-0 self-center rounded-full bg-primary-ink sm:h-7" />
            <h1 className="relative font-heading text-xl font-semibold tracking-[-0.015em] text-foreground text-balance [overflow-wrap:anywhere] sm:text-2xl">
              {title}
            </h1>
            {badge && <div className="shrink-0">{badge}</div>}
          </div>
          {description && (
            <div className="max-w-2xl text-sm leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">{description}</div>
          )}
        </div>

        {actions && (
          <div className="flex shrink-0 flex-wrap items-center gap-2 sm:self-end">{actions}</div>
        )}
      </div>

      {children}
      <div aria-hidden="true" className="mt-1 h-px w-full bg-gradient-to-r from-primary-ink/40 via-border to-transparent" />
    </div>
  );
}
