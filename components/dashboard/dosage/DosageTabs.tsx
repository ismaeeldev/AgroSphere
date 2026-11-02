"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { CROPS_PATH, PRODUCTS_PATH, SEVERITY_PATH } from "@/lib/dosage/shared";

const TABS = [
  { href: CROPS_PATH, label: "Crops" },
  { href: PRODUCTS_PATH, label: "Product dosage" },
  { href: SEVERITY_PATH, label: "Severity multipliers" },
];

export function DosageTabs() {
  const pathname = usePathname();
  return (
    <nav aria-label="Dosage calculator sections" className="flex gap-1 overflow-x-auto border-b">
      {TABS.map((tab) => {
        const active = pathname === tab.href;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px shrink-0 border-b-2 px-3 py-2 text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
              active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
