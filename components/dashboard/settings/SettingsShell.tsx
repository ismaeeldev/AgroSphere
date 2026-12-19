import type { ReactNode } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { SettingsTabs } from "./SettingsTabs";
import { buttonVariants } from "@/components/ui/button-variants";
import { cn } from "@/lib/utils";

// Coherent hub frame for the settings pages: title, section nav, then the editor (the top bar already carries the breadcrumb).
// Server pages pass their editor as children; behaviour of the editors is untouched.
export function SettingsShell({
  title,
  description,
  showAppearance = false,
  liveEditor = false,
  children,
}: {
  title: string;
  description: string;
  showAppearance?: boolean;
  /** Module 17.2: show the ONE "Open Live Editor" entry (the page decides: role, kill switch, flag). */
  liveEditor?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex w-full flex-col gap-6">
      <PageHeader
        className="pb-0"
        title={title}
        description={description}
      />
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <SettingsTabs showAppearance={showAppearance} showStore={showAppearance} />
        {/* LIVE-EDITOR-ENTRY:start */}
        {liveEditor && (
          <Link href="/dashboard/editor" data-testid="open-live-editor" className={cn(buttonVariants({ size: "lg" }), "min-h-11 sm:ml-auto")}>
            Open Live Editor
          </Link>
        )}
        {/* LIVE-EDITOR-ENTRY:end */}
        {/* Same host as the dashboard: "/" is this store's public storefront. */}
        <a href="/" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1.5 rounded-md text-sm font-medium text-primary-ink outline-none underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring">
          View live store<span aria-hidden="true">↗</span><span className="sr-only"> (opens in a new tab)</span>
        </a>
      </div>
      <div className="flex flex-col gap-6 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-150">{children}</div>
    </div>
  );
}
