"use client";

import { useEffect, useRef, useState } from "react";
import { SearchField } from "@/components/dashboard/lists/SearchField";
import type { UrlListState } from "@/components/dashboard/lists/useUrlList";

/** Debounced search bound to ?q= (page resets to 1). The input keeps the user's typing; the URL follows 300ms later. */
export function UrlSearchField({ list, label, placeholder, delay = 300 }: { list: Pick<UrlListState, "q" | "set" | "pending">; label: string; placeholder?: string; delay?: number }) {
  const [value, setValue] = useState(list.q);
  // The last q this field itself pushed to the URL. A q that differs from it came from outside (chip removed, clear
  // all, back/forward) and updates the input; echoes of our own writes never clobber what the user is typing.
  const pushed = useRef(list.q);
  useEffect(() => {
    if (list.q !== pushed.current) {
      pushed.current = list.q;
      setValue(list.q);
    }
  }, [list.q]);
  return (
    <SearchField
      label={label}
      placeholder={placeholder}
      value={value}
      onChange={setValue}
      busy={list.pending}
      delay={delay}
      onDebouncedChange={(v) => {
        const next = v.trim();
        if (next !== list.q) {
          pushed.current = next;
          list.set({ q: next || null });
        }
      }}
    />
  );
}
