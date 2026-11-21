import Link from "next/link";
import { Info, Lock } from "lucide-react";
import { Container } from "@/components/shared/Container";
import type { StoreNotice } from "@/lib/store-policies/shared";

// SF-C: the storefront announcement / closed bar. Fixed, constant height (h-9, matches --sf-bar-h), rendered by the server layout, so it
// is part of the first paint and never shifts anything. Text comes only from the tenant's own settings; a closed notice wins over an
// announcement; an announcement with an end date disappears by itself (resolveStoreNotice). Plain text + optional link, no countdown.
const ENDS = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export function AnnouncementBar({ notice }: { notice: StoreNotice }) {
  const closed = notice.kind === "closed";
  const Icon = closed ? Lock : Info;
  const body = (
    <>
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="truncate">{notice.text}</span>
      {notice.endsAt && <span className="hidden shrink-0 opacity-90 sm:inline">Ends {ENDS.format(new Date(notice.endsAt))}</span>}
    </>
  );
  return (
    <div role={closed ? "alert" : "region"} aria-label={closed ? "Store closed" : "Announcement"} className="site-fixed-top-chrome fixed inset-x-0 z-[45] h-9 bg-primary-glass text-xs font-medium text-white sm:text-[13px]" data-sf-bar>
      <Container className="flex h-full items-center justify-center gap-2">
        {notice.link ? (
          <Link href={notice.link} className="inline-flex min-h-9 min-w-0 items-center gap-2 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-white">
            {body}
          </Link>
        ) : (
          <p className="inline-flex min-w-0 items-center gap-2">{body}</p>
        )}
      </Container>
    </div>
  );
}
