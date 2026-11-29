"use client";

import { usePathname } from "next/navigation";

/** Route-change transition: a 200ms opacity fade keyed on the pathname (query-only changes do not replay it). Opacity only,
 *  so there is no layout shift; disabled under prefers-reduced-motion. */
export function PageTransition({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <div key={pathname} className="min-w-0 animate-in fade-in-0 duration-150 motion-reduce:animate-none">
      {children}
    </div>
  );
}
