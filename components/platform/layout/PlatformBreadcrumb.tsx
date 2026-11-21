"use client";

import { Fragment } from "react";
import { usePathname } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { PLATFORM_BREADCRUMB_LABELS } from "./platform-nav";

export function PlatformBreadcrumb() {
  const pathname = usePathname() ?? "";
  const segs = pathname.split("/").filter(Boolean);
  const crumbs = segs.slice(1).map((s) => PLATFORM_BREADCRUMB_LABELS[s] ?? (s.length > 14 || /^c[a-z0-9]{20,}$/.test(s) ? "Details" : s));
  const trail = ["Platform", ...(crumbs.length ? crumbs : ["Analytics"])];
  return (
    <nav aria-label="Platform location" className="hidden min-w-0 sm:block">
      <ol className="flex items-center gap-1 text-sm text-muted-foreground">
        {trail.map((c, i) => (
          <Fragment key={i}>
            {i > 0 && <ChevronRight className="size-3.5 shrink-0" aria-hidden="true" />}
            <li className={i === trail.length - 1 ? "truncate font-medium text-foreground" : "truncate"} aria-current={i === trail.length - 1 ? "page" : undefined}>{c}</li>
          </Fragment>
        ))}
      </ol>
    </nav>
  );
}
