"use client";

import { useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Bookmark, Trash2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { deleteView, readViews, saveView, type SavedView } from "./saved-views";

const EMPTY: SavedView[] = [];

/** Saved views for a URL-driven list: stores the current query string under a name; applying a view replaces the query. */
export function SavedViews({ list }: { list: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [name, setName] = useState("");
  const [version, setVersion] = useState(0);
  // Read lazily (only needed once the popover opens, never during SSR); `version` re-reads after a save/delete.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const views = useMemo(() => (typeof window === "undefined" ? EMPTY : readViews(list, window.localStorage)), [list, version]);
  const notify = () => setVersion((v) => v + 1);
  const query = params.toString();

  return (
    <Popover>
      <PopoverTrigger render={<Button variant="outline" size="sm" className="min-h-11 gap-1.5 sm:min-h-9" />}>
        <Bookmark className="size-4" aria-hidden="true" />
        Views
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 space-y-3">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (saveView(list, { name, query }, window.localStorage)) { setName(""); notify(); toast.success("View saved"); }
            else toast.error("Could not save this view (name is empty or browser storage is unavailable).");
          }}
        >
          <Input aria-label="View name" placeholder="Name this view" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} className="min-h-11 sm:min-h-9" />
          <Button type="submit" size="sm" className="min-h-11 sm:min-h-9">Save</Button>
        </form>
        {views.length === 0 ? (
          <p className="text-xs text-muted-foreground">No saved views yet. Set filters, then name and save them.</p>
        ) : (
          <ul className="flex flex-col gap-1" aria-label="Saved views">
            {views.map((v) => (
              <li key={v.name} className="flex items-center gap-1">
                <button type="button" className="min-h-11 min-w-0 flex-1 truncate rounded-md px-2 text-start text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9" title={v.name} onClick={() => router.replace(v.query ? `${pathname}?${v.query}` : pathname)}>
                  {v.name}
                </button>
                <button type="button" aria-label={`Delete view ${v.name}`} className="inline-flex size-11 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring sm:size-9" onClick={() => { deleteView(list, v.name, window.localStorage); notify(); }}>
                  <Trash2 className="size-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
