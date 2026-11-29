import Link from "next/link";
import { SearchX } from "lucide-react";
import { DocumentTitle } from "@/components/dashboard/layout/DocumentTitle";
import { EmptyState } from "@/components/shared/EmptyState";
import type { NavSection } from "@/lib/dashboard-nav";

const LINK = "inline-flex min-h-11 items-center rounded-md border bg-card px-3 text-sm font-medium text-foreground outline-none transition-colors duration-150 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none";

/** Presentational 404 body. Takes only the role/plan-filtered sections; it never receives or renders the requested URL. */
export function DashboardNotFoundView({ sections }: { sections: NavSection[] }) {
  const primary = sections.filter((s) => s.key !== "home" && s.key !== "support").slice(0, 6);
  return (
    <div className="page-rise flex min-h-[50vh] flex-col items-center justify-center gap-5 px-4 text-center">
      {/* React 19 hoists this into <head>: a streamed notFound() keeps the root metadata title otherwise. */}
      <title>Page not found | AgroSphere</title>
      <DocumentTitle title="Page not found | AgroSphere" />
      <EmptyState
        icon={SearchX}
        illustration="search"
        titleAs="h1"
        title="We couldn't find that page"
        description="The page may have moved, the item may have been deleted, or the link is out of date."
      />
      <nav aria-label="Where to go next" className="flex max-w-xl flex-wrap items-center justify-center gap-2">
        <Link href="/dashboard" className={LINK}>Dashboard home</Link>
        {primary.map((s) => (
          <Link key={s.key} href={s.href} className={LINK}>{s.label}</Link>
        ))}
      </nav>
      <p className="text-xs text-muted-foreground">
        Looking for something else? Press <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-[11px]">Ctrl K</kbd> or use Search in the top bar.
      </p>
    </div>
  );
}
