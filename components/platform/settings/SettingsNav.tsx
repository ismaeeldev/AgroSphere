import Link from "next/link";
import { cn } from "@/lib/utils";
import { PLATFORM_SETTINGS_CHILDREN } from "@/components/platform/layout/platform-nav";

// Derived from the sidebar's PLATFORM_SETTINGS_CHILDREN so the two navs cannot drift (D-01).
export const SETTINGS_ITEMS: readonly { href: string; label: string; ownerOnly: boolean }[] = [
  { href: "/super-admin/settings", label: "Overview", ownerOnly: false },
  ...PLATFORM_SETTINGS_CHILDREN,
];

// Horizontal, scrollable on narrow screens (usable mobile pattern). Owner-only items are visibly disabled for platform_staff (5.1 convention).
export function SettingsNav({ current, isOwner }: { current: string; isOwner: boolean }) {
  return (
    <nav aria-label="Settings sections" className="-mx-1 flex gap-1 overflow-x-auto border-b border-border px-1 pb-2">
      {SETTINGS_ITEMS.map((i) => {
        const disabled = i.ownerOnly && !isOwner;
        const cls = cn("inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 transition-colors motion-reduce:transition-none",
          "relative", i.href === current ? "text-foreground after:absolute after:inset-x-3 after:-bottom-2 after:h-0.5 after:rounded-full after:bg-primary-ink after:content-['']" : "text-muted-foreground hover:bg-muted hover:text-foreground", disabled && "cursor-not-allowed opacity-40");
        return disabled ? (
          <span key={i.href} role="link" aria-disabled="true" tabIndex={0} title="Restricted to Platform Owner" className={cls}>{i.label}<span className="rounded bg-muted px-1 text-[10px] font-bold uppercase text-muted-foreground">Owner</span></span>
        ) : (
          <Link key={i.href} href={i.href} aria-current={i.href === current ? "page" : undefined} className={cls}>{i.label}</Link>
        );
      })}
    </nav>
  );
}
