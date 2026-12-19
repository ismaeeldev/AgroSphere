"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { CanvasBridgeHost, type CanvasHostState } from "@/lib/editor/canvas-bridge";
import type { BridgeToEditorMessage, EditorToBridgeMessage } from "@/lib/cms/editor-protocol";

// Module 17 step 4: React wrapper for the editor-side bridge host; mounted by components/dashboard/editor/Canvas.tsx (step 5).
// `epoch` makes a retry start a fresh host (handshake state, flood counters) for the reloaded frame.
export function useCanvasBridge(opts: {
  frameRef: RefObject<HTMLIFrameElement | null>;
  pageKey: string;
  buildId: string;
  epoch?: number;
  isKnownSection?: (key: string) => boolean;
  onMessage: (msg: BridgeToEditorMessage) => void;
}) {
  const [state, setState] = useState<CanvasHostState>({ status: "connecting" });
  const cb = useRef(opts);
  useLayoutEffect(() => { cb.current = opts; });
  /* eslint-disable react-hooks/refs -- cb.current is only read lazily inside the host's callbacks (events), never during render */
  const host = useMemo(
    () =>
      typeof window === "undefined"
        ? null
        : new CanvasBridgeHost({
            win: window,
            getFrameWindow: () => cb.current.frameRef.current?.contentWindow ?? null,
            pageKey: opts.pageKey,
            buildId: opts.buildId,
            isKnownSection: (k) => cb.current.isKnownSection?.(k) ?? true,
            onMessage: (m) => cb.current.onMessage(m),
            onState: setState,
          }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [opts.pageKey, opts.buildId, opts.epoch],
  );
  /* eslint-enable react-hooks/refs */
  useEffect(() => {
    host?.start();
    return () => host?.stop();
  }, [host]);
  const send = ((t: EditorToBridgeMessage["type"], p: never) => host?.send(t, p) ?? false) as CanvasBridgeHost["send"];
  return { state, send, host };
}
