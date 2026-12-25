"use client";

import { useEffect, useState } from "react";
import { LIVE_EDITOR_LAUNCH, NEW_PILL_SEEN_KEY, liveEditorNewPillVisible } from "@/lib/editor/launch";
import { navT } from "@/lib/editor/nav-strings";

function readSeen(userId: string): boolean {
  try {
    return window.localStorage.getItem(`${NEW_PILL_SEEN_KEY}:${userId}`) === "1";
  } catch {
    return false;
  }
}
/** Remember that this user opened the editor. Storage may be unavailable; the pill then simply stays until the 60 days end. */
export function markLiveEditorSeen(userId: string): void {
  try {
    window.localStorage.setItem(`${NEW_PILL_SEEN_KEY}:${userId}`, "1");
  } catch {
    /* private mode / blocked storage */
  }
}

// A fixed-width slot is ALWAYS rendered (server and client, identical markup), so the row never shifts; the pill itself mounts after
// hydration, once localStorage can be read. The one shimmer is a single CSS animation (opacity/transform), none under reduced motion.
export function LiveEditorNewPill({ userId, active }: { userId: string; active: boolean }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (active) markLiveEditorSeen(userId);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- storage can only be read after mount (no hydration mismatch)
    setShow(!active && liveEditorNewPillVisible(new Date(), readSeen(userId), LIVE_EDITOR_LAUNCH));
  }, [userId, active]);
  return (
    <span className="sh-newslot sh-hide-rail" data-testid="live-editor-new-slot">
      {show && (
        <span className="sh-new" data-testid="live-editor-new">
          <span aria-hidden="true">{navT("nav.liveEditor.new")}</span>
          <span className="sr-only">{navT("nav.liveEditor.newSr")}</span>
        </span>
      )}
    </span>
  );
}
