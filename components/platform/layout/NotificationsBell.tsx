"use client";

import Link from "next/link";
import { AlertTriangle, Bell, CircleAlert } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { NotificationFeed } from "@/lib/platform-notifications";

/** Items currently requiring action. Count and list come from server data; severity is carried by icon + text, not colour alone. */
export function NotificationsBell({ feed }: { feed: NotificationFeed }) {
  const n = feed.items.length;
  return (
    <Popover>
      <PopoverTrigger
        aria-label={n === 0 ? "Notifications: nothing needs action" : `Notifications: ${n} item${n === 1 ? "" : "s"} need action`}
        className="relative inline-flex size-11 cursor-pointer items-center justify-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none lg:size-9"
      >
        <Bell className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
        {n > 0 && (
          <span aria-hidden="true" className="absolute end-1 top-1 inline-flex min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[0.625rem] font-semibold leading-4 tabular-nums text-destructive-foreground">
            {n > 99 ? "99+" : n}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(22rem,calc(100vw-1.5rem))] p-0">
        <div className="border-b border-border px-3 py-2.5">
          <p className="text-sm font-semibold">Needs action</p>
          <p className="text-xs text-muted-foreground">Live from support, applications, jobs and the audit chain.</p>
        </div>
        {n === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-muted-foreground">Nothing needs action right now.</p>
        ) : (
          <ul aria-label="Items needing action" className="max-h-80 divide-y divide-border overflow-y-auto">
            {feed.items.map((i) => (
              <li key={i.id}>
                <Link href={i.href} className="flex min-h-11 items-start gap-2.5 px-3 py-2.5 outline-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                  {i.severity === "critical" ? <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" /> : <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning-ink" aria-hidden="true" />}
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{i.title}</span>
                    <span className="block truncate text-xs text-muted-foreground" title={i.detail}>{i.detail}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {feed.unavailable.length > 0 && (
          <p role="status" className="border-t border-border px-3 py-2 text-xs text-warning-ink">
            Could not load: {feed.unavailable.join(", ")}. The list above may be incomplete.
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}
