// Module 17.3 step 5: the canvas load state machine (17.16 section 6 items 2-4, 17.3 "version skew"). Pure reducer, unit-tested.
//   waiting-session -> loading -> ready
//   loading -> failed (frame error or 5 s timeout) | offline (the same, while the browser is offline)
//   any -> update-required (protocol / build mismatch: terminal, only a reload leaves it) | disabled (kill switch: terminal)
//   failed / offline -> waiting-session on retry (a fresh editor token is requested before the frame is loaded again)
export const CANVAS_TIMEOUT_MS = 5000;
/** Bug hunt 1 (C-05): a cold storefront compile / slow network can take longer than 5 s. The shell may show "still loading" at CANVAS_TIMEOUT_MS and only
 *  fail at CANVAS_HARD_TIMEOUT_MS (the `slow` flag below; wired in Canvas.tsx). */
export const CANVAS_HARD_TIMEOUT_MS = 20000;

export type CanvasPhase = "waiting-session" | "loading" | "ready" | "failed" | "update-required" | "offline" | "disabled";

export interface CanvasMachine {
  phase: CanvasPhase;
  /** Bumped on every (re)load: the iframe is keyed by it so a retry really reloads the frame. */
  attempt: number;
  online: boolean;
  /** True once the bridge said hello in this attempt (the frame is the storefront in edit mode). */
  connected: boolean;
  /** True while the frame is still loading after CANVAS_TIMEOUT_MS: show "still loading" instead of failing yet. */
  slow: boolean;
}

export type CanvasEvent =
  | { t: "session-ok" }
  | { t: "session-disabled" }
  | { t: "session-failed" }
  | { t: "connected" }
  | { t: "ready" }
  | { t: "slow" }
  | { t: "timeout" }
  | { t: "frame-error" }
  | { t: "update-required" }
  | { t: "retry" }
  /** Restart from any non-terminal phase (the frame source changed, e.g. read-only toggled). */
  | { t: "reset" }
  | { t: "offline" }
  | { t: "online" };

export const initialMachine = (online = true): CanvasMachine => ({ phase: "waiting-session", attempt: 0, online, connected: false, slow: false });

const restart = (m: CanvasMachine): CanvasMachine => ({ ...m, phase: "waiting-session", attempt: m.attempt + 1, connected: false, slow: false });
const failure = (m: CanvasMachine): CanvasMachine => ({ ...m, slow: false, phase: m.online ? "failed" : "offline" });

export function canvasReducer(m: CanvasMachine, e: CanvasEvent): CanvasMachine {
  // Terminal states: only a page reload leaves them.
  if (m.phase === "update-required" || m.phase === "disabled") return m;
  switch (e.t) {
    case "update-required":
      return { ...m, phase: "update-required" };
    case "session-disabled":
      return { ...m, phase: "disabled" };
    case "session-ok":
      return m.phase === "waiting-session" ? { ...m, phase: "loading" } : m;
    case "session-failed":
      return m.phase === "waiting-session" ? failure(m) : m;
    case "connected":
      return m.phase === "loading" ? { ...m, connected: true } : m;
    case "ready":
      return m.phase === "loading" ? { ...m, phase: "ready", connected: true, slow: false } : m;
    case "slow":
      return m.phase === "loading" && !m.connected ? { ...m, slow: true } : m;
    case "timeout":
    case "frame-error":
      return m.phase === "loading" ? failure(m) : m;
    case "retry":
      return m.phase === "failed" || m.phase === "offline" ? restart(m) : m;
    case "reset":
      return restart(m);
    case "offline":
      // Editing continues offline; only a frame that is still loading cannot finish.
      return m.phase === "loading" || m.phase === "waiting-session" ? { ...m, online: false, phase: "offline" } : { ...m, online: false };
    case "online":
      return m.phase === "offline" ? restart({ ...m, online: true }) : { ...m, online: true };
  }
}
