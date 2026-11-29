"use client";

import { useEffect } from "react";

/**
 * Sets the tab title on the client. Needed where a streamed notFound() leaves the root metadata title in place: the head metadata
 * arrives after hydration and rewrites <title>, so the value is re-asserted whenever the head changes (until unmount).
 */
export function DocumentTitle({ title }: { title: string }) {
  useEffect(() => {
    const prev = document.title;
    const apply = () => {
      if (document.title !== title) document.title = title;
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
      document.title = prev;
    };
  }, [title]);
  return null;
}
