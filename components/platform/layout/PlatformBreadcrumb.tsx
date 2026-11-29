"use client";

import { Fragment } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { PLATFORM_BREADCRUMB_LABELS } from "./platform-nav";

export function PlatformBreadcrumb() {
  const pathname = usePathname() ?? "";
  const segs = pathname.split("/").filter(Boolean);
  const subSegs = segs.slice(1);
  const crumbs = subSegs.map((s, idx) => ({
    label: PLATFORM_BREADCRUMB_LABELS[s] ?? (s.length > 14 || /^c[a-z0-9]{20,}$/.test(s) ? "Details" : s),
    href: `/super-admin/${subSegs.slice(0, idx + 1).join("/")}`,
  }));
  const trail = [{ label: "Platform", href: "/super-admin" }, ...(crumbs.length ? crumbs : [{ label: "Analytics", href: "/super-admin" }])];
  return (
    <nav aria-label="Platform location" className="hidden min-w-0 sm:block">
      <ol className="flex items-center gap-1 text-sm text-muted-foreground">
        {trail.map((c, i) => {
          const isLast = i === trail.length - 1;
          return (
            <Fragment key={i}>
              {i > 0 && <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/60" aria-hidden="true" />}
              <li className="min-w-0 truncate" aria-current={isLast ? "page" : undefined}>
                {isLast ? (
                  <span className="font-medium text-foreground">{c.label}</span>
                ) : (
                  <Link href={c.href} className="rounded-sm transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    {c.label}
                  </Link>
                )}
              </li>
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
