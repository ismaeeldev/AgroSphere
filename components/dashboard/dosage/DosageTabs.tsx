"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { CROPS_PATH, PRODUCTS_PATH, SEVERITY_PATH } from "@/lib/dosage/shared";

const TABS = [
  { href: CROPS_PATH, label: "Crops", hint: "What you can treat" },
  { href: PRODUCTS_PATH, label: "Product dosage", hint: "Base rates per product" },
  { href: SEVERITY_PATH, label: "Severity multipliers", hint: "Scale by infestation" },
];

export function DosageTabs() {
  const pathname = usePathname();
  return (
    <nav aria-label="Dosage calculator sections" className="-mx-1 overflow-x-auto px-1 pb-1">
      <ol className="grid grid-cols-3 gap-2">
        {TABS.map((tab, i) => {
          const active = pathname === tab.href;
          return (
            <li key={tab.href} className="flex-1">
              <Link
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "group flex min-h-11 items-center gap-2 rounded-xl border px-2.5 py-2.5 sm:gap-3.5 sm:px-3.5 shadow-2xs transition-all duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none motion-reduce:transition-none",
                  active ? "border-primary/40 bg-primary/8 shadow-xs" : "border-border/80 bg-card/80 hover:border-border hover:bg-muted/40"
                )}
              >
                <span
                  className={cn(
                    "flex size-7 shrink-0 items-center justify-center rounded-lg border max-sm:hidden font-mono text-xs font-bold tabular-nums transition-colors duration-150 motion-reduce:transition-none",
                    active ? "border-primary bg-primary text-primary-foreground shadow-2xs" : "border-border/70 bg-muted/60 text-muted-foreground group-hover:text-foreground"
                  )}
                  aria-hidden="true"
                >
                  {i + 1}
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className={cn("text-sm font-semibold max-sm:text-center max-sm:text-xs max-sm:leading-tight sm:whitespace-nowrap transition-colors duration-150 motion-reduce:transition-none", active ? "text-foreground" : "text-muted-foreground group-hover:text-foreground")}>{tab.label}</span>
                  <span className="hidden whitespace-nowrap text-xs text-muted-foreground sm:block">{tab.hint}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
