"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition, type MouseEvent, type ReactNode } from "react";
import { Loader2 } from "lucide-react";

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const CHIP = `inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-medium capitalize transition-[background-color,color,border-color,transform] duration-200 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100 ${FOCUS_RING}`;

// Farm Results filter chips. They stay real links (shareable, middle-click, no-JS) but a plain click is a transition navigation that keeps the
// scroll position, highlights the chosen chip at once, and dims the grid (with a spinner on the chip) until the new results stream in, instead of
// a full jump to the top of the page after a silent 2 s wait.
export function CaseFilters({ tags, activeTag, children }: { tags: string[]; activeTag: string | null; children: ReactNode }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // undefined = nothing chosen yet (show the server's answer); null = "All".
  const [chosen, setChosen] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!pending) setChosen(undefined);
  }, [pending, activeTag]);
  const shown = chosen === undefined ? activeTag : chosen;

  const go = (e: MouseEvent<HTMLAnchorElement>, tag: string | null, href: string) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (tag === activeTag) return;
    setChosen(tag);
    startTransition(() => router.push(href, { scroll: false }));
  };
  const chip = (tag: string | null, label: string, href: string) => {
    const on = shown === tag;
    return (
      <Link
        key={label}
        href={href}
        scroll={false}
        onClick={(e) => go(e, tag, href)}
        aria-current={on ? "page" : undefined}
        className={`${CHIP} ${on ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted"}`}
      >
        {label}
        {pending && chosen !== undefined && chosen === tag && <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
      </Link>
    );
  };
  return (
    <>
      {tags.length > 0 && (
        <nav aria-label="Filter case studies by problem" className="mb-8 flex flex-wrap gap-2">
          {chip(null, "All", "/case-studies")}
          {tags.map((t) => chip(t, t, `/case-studies?tag=${encodeURIComponent(t)}`))}
        </nav>
      )}
      <div aria-busy={pending} data-testid="case-results" className={`transition-opacity duration-200 motion-reduce:transition-none ${pending ? "pointer-events-none opacity-50" : "opacity-100"}`}>
        {children}
      </div>
      <p role="status" aria-live="polite" className="sr-only">
        {pending ? "Loading results" : ""}
      </p>
    </>
  );
}
