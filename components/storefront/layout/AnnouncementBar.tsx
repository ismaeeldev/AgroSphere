import Link from "next/link";
import { Info, Lock, Tag, TriangleAlert } from "lucide-react";
import { Container } from "@/components/shared/Container";
import { isSafeAnnouncementLink, type StoreNotice } from "@/lib/store-policies/shared";

// SF-C: the storefront announcement / closed bar. Fixed, constant height (h-9, matches --sf-bar-h), rendered by the server layout, so it
// is part of the first paint and never shifts anything. Text comes only from the tenant's own settings; a closed notice wins over an
// announcement; an announcement with an end date disappears by itself (resolveStoreNotice). Plain text + optional link, no countdown.
const ENDS = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

// M4 variants (17.11), literal classes on existing tokens, each readable in light and dark (the -foreground tokens are paired with their fills):
//   null / info -> the original bar (bg-primary-glass + white, Info icon), markup byte-identical to before M4 when the variant is null.
//   offer       -> bg-accent / text-accent-foreground + Tag icon;   warning -> bg-warning / text-warning-foreground + TriangleAlert icon.
// The icon differs per variant, so meaning is never carried by colour alone.
const TONE = {
  info: { Icon: Info, bg: "bg-primary-glass", fg: "text-white", ring: "focus-visible:outline-white" },
  offer: { Icon: Tag, bg: "bg-accent", fg: "text-accent-foreground", ring: "focus-visible:outline-current" },
  warning: { Icon: TriangleAlert, bg: "bg-warning", fg: "text-warning-foreground", ring: "focus-visible:outline-current" },
} as const;

export function AnnouncementBar({ notice }: { notice: StoreNotice }) {
  const closed = notice.kind === "closed";
  const variant = !closed && notice.variant ? notice.variant : null;
  const tone = TONE[variant ?? "info"];
  const Icon = closed ? Lock : tone.Icon;
  const body = (
    <>
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="truncate">{notice.text}</span>
      {notice.endsAt && <span className="hidden shrink-0 opacity-90 sm:inline">Ends {ENDS.format(new Date(notice.endsAt))}</span>}
    </>
  );
  return (
    <div role={closed ? "alert" : "region"} aria-label={closed ? "Store closed" : "Announcement"} className={`site-fixed-top-chrome fixed inset-x-0 z-[45] h-9 ${closed ? TONE.info.bg : tone.bg} text-xs font-medium ${closed ? TONE.info.fg : tone.fg} sm:text-[13px]`} data-sf-bar {...(variant ? { "data-variant": variant } : {})}>
      <Container className="flex h-full items-center justify-center gap-2">
        {notice.link && isSafeAnnouncementLink(notice.link) ? ( // 17.14 L3: re-validated at read time; an unsafe stored link is dropped, the text stays
          <Link href={notice.link} className={`inline-flex min-h-9 min-w-0 items-center gap-2 underline-offset-4 hover:underline focus-visible:outline-2 ${closed ? TONE.info.ring : tone.ring}`}>
            {body}
          </Link>
        ) : (
          <p className="inline-flex min-w-0 items-center gap-2">{body}</p>
        )}
      </Container>
    </div>
  );
}
