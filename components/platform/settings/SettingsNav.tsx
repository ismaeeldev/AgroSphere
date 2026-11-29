import Link from "next/link";
import { cn } from "@/lib/utils";
import { PLATFORM_SETTINGS_CHILDREN } from "@/components/platform/layout/platform-nav";

// Derived from the sidebar's PLATFORM_SETTINGS_CHILDREN so the two navs cannot drift (D-01).
export const SETTINGS_ITEMS: readonly { href: string; label: string; ownerOnly: boolean }[] = [
  { href: "/super-admin/settings", label: "Overview", ownerOnly: false },
  ...PLATFORM_SETTINGS_CHILDREN,
];

// Responsive pill/segmented nav: wraps cleanly on tablet/desktop (zero ugly horizontal scrollbar) and scrolls smoothly with hidden scrollbar on small mobile screens. Owner-only items are visibly disabled for platform_staff (5.1 convention).
export function SettingsNav({ current, isOwner }: { current: string; isOwner: boolean }) {
  return (
    <nav
      aria-label="Settings sections"
      className="flex gap-1.5 overflow-x-auto scroll-smooth rounded-xl border border-border/80 bg-muted/40 p-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:flex-wrap md:overflow-x-visible"
    >
      {SETTINGS_ITEMS.map((i) => {
        const disabled = i.ownerOnly && !isOwner;
        const active = i.href === current;
        const cls = cn(
          "relative inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none md:min-h-8",
          active
            ? "bg-card text-foreground shadow-2xs ring-1 ring-border/80"
            : "text-muted-foreground hover:bg-card/60 hover:text-foreground",
          disabled && "cursor-not-allowed opacity-40"
        );
        return disabled ? (
          <span key={i.href} role="link" aria-disabled="true" tabIndex={0} title="Restricted to Platform Owner" className={cls}>
            {i.label}
            <span className="rounded bg-muted px-1 text-[10px] font-bold uppercase text-muted-foreground">Owner</span>
          </span>
        ) : (
          <Link key={i.href} href={i.href} aria-current={active ? "page" : undefined} className={cls}>
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}
