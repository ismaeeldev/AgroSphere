"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { startVisiblePolling } from "@/lib/visible-polling";
import Link from "next/link";
import { AlertTriangle, Bell, Bot, CreditCard, Inbox, LifeBuoy, MessageSquareWarning, PackageOpen, ShieldAlert, ShoppingCart, type LucideIcon } from "lucide-react";
import { toast } from "@/lib/toast";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import type { NotificationItem, NotificationKey } from "@/lib/dashboard-notifications-shared";

const ICONS: Record<NotificationKey, LucideIcon> = {
  pending: ShoppingCart,
  lowStock: PackageOpen,
  disputes: ShieldAlert,
  tickets: LifeBuoy,
  reviews: MessageSquareWarning,
  messages: Inbox,
  payments: CreditCard,
  aiCap: Bot,
  aiPaused: Bot,
};

/** Pure label so the accessible name always states the unread total (never colour or a badge alone). */
export function notificationsLabel(unread: number): string {
  return unread === 0 ? "Notifications, nothing new" : `Notifications, ${unread} ${unread === 1 ? "item" : "items"} need attention`;
}

async function persistRead(items: NotificationItem[]): Promise<boolean> {
  try {
    const res = await fetch("/api/dashboard/notifications/read", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: items.map((i) => ({ key: i.key, fingerprint: i.fingerprint })) }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

// Real counts only, already filtered to what the signed-in role may see. Read state is per user (server stored),
// updated optimistically and rolled back with a toast if the save fails.
export function NotificationsMenu({ items }: { items: NotificationItem[] }) {
  const [state, setState] = useState(items);
  const [seen, setSeen] = useState(items);
  if (items !== seen) { setSeen(items); setState(items); } // new server data after a refresh replaces the local copy
  const router = useRouter();
  // F-1356: re-read the counts every 60 s while the tab is visible, so a left-open dashboard shows new orders without a manual reload.
  useEffect(() => startVisiblePolling(() => router.refresh(), 60_000), [router]);
  const [, startTransition] = useTransition();
  if (state.length === 0) return null;
  const unread = state.filter((i) => i.unread);

  function markRead(targets: NotificationItem[]) {
    if (targets.length === 0) return;
    const keys = new Set(targets.map((t) => t.key));
    const before = state;
    setState((s) => s.map((i) => (keys.has(i.key) ? { ...i, unread: false } : i)));
    startTransition(async () => {
      if (!(await persistRead(targets))) {
        setState(before);
        toast.error("Could not save that. Notifications are unchanged.");
      }
    });
  }

  return (
    <Popover>
      <PopoverTrigger
        aria-label={notificationsLabel(unread.length)}
        className="relative inline-flex size-11 items-center justify-center rounded-lg text-muted-foreground outline-none transition-colors duration-150 hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-reduce:transition-none md:size-9"
      >
        <Bell className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
        {unread.length > 0 && (
          <span aria-hidden="true" className="absolute end-1 top-1 inline-flex min-w-4 ring-2 ring-background items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-4 tabular-nums text-primary-foreground">
            {unread.length > 9 ? "9+" : unread.length}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-2" aria-label="Notifications">
        <div className="flex items-center justify-between gap-2 px-2 pb-1 pt-1">
          <p className="text-xs font-medium text-muted-foreground">Needs your attention</p>
          <button
            type="button"
            disabled={unread.length === 0}
            onClick={() => markRead(unread)}
            className="min-h-11 rounded-sm px-1 text-xs font-medium text-primary-ink underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:text-muted-foreground disabled:no-underline sm:min-h-8"
          >
            Mark all as read
          </button>
        </div>
        <ul className="flex flex-col">
          {state.map((i) => {
            const Icon = i.count > 0 && i.key === "aiCap" ? AlertTriangle : ICONS[i.key];
            return (
              <li key={i.key}>
                <Link
                  href={i.href}
                  onClick={() => markRead(i.unread ? [i] : [])}
                  className="flex min-h-11 items-center gap-3 rounded-md px-2 text-sm outline-none transition-colors duration-150 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
                >
                  <Icon className="size-4 shrink-0 text-primary-ink" aria-hidden="true" />
                  <span className={cn("min-w-0 flex-1 truncate", i.unread ? "font-semibold text-foreground" : "text-foreground")}>{i.label}</span>
                  {i.unread && <span className="rounded-full border px-1.5 text-[10px] font-semibold uppercase text-primary-ink">New</span>}
                  <span className={cn("shrink-0 tabular-nums", i.count > 0 ? "font-semibold text-foreground" : "text-muted-foreground")}>
                    {i.count}
                    {i.key === "aiCap" ? "%" : ""}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
        {state.every((i) => i.count === 0) && <p className="px-2 pb-2 pt-1 text-xs text-muted-foreground">All clear. New orders, stock alerts, reviews and tickets show up here.</p>}
      </PopoverContent>
    </Popover>
  );
}
