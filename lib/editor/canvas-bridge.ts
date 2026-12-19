// Module 17 step 4 (17.3 "postMessage protocol"): the editor-side host of the canvas bridge. Framework-free (takes a window and an iframe-window getter),
// so it is unit-tested with a fake window pair; components/dashboard/editor/useCanvasBridge.ts wraps it for React. Step 5 mounts it in the real Canvas.
//
// Every inbound message is untrusted data: accepted only when event.source === the iframe's contentWindow AND event.origin === our own origin, then
// strictly validated (lib/cms/editor-protocol.ts), flood-limited (drop + count, never queue), and checked against the editor's working copy
// (`isKnownSection`, current pageKey). Nothing from a message is evaluated or inserted as HTML. Outbound messages use our own origin, never "*".
import { PROTOCOL_VERSION, envelope, parseBridgeMessage, editorToBridgeSchema, type BridgeToEditorMessage, type EditorToBridgeMessage } from "@/lib/cms/editor-protocol";
import { EDITOR_INBOUND_LIMITS, FloodGuard } from "@/lib/cms/editor-bridge-logic";

/** `update-required` is the 426-style state: the canvas build or protocol differs from this editor shell (a deploy happened). Writes stay blocked. */
export type CanvasHostState =
  | { status: "connecting" }
  | { status: "connected"; buildId: string }
  | { status: "ready"; buildId: string }
  | { status: "update-required"; reason: "protocol" | "build"; canvasVersion?: number; canvasBuildId?: string };

export interface CanvasHostStats {
  accepted: number;
  /** wrong source / wrong origin */
  foreign: number;
  /** failed validation (shape, size, unsafe data, unknown field) */
  invalid: number;
  /** dropped by the flood guard */
  dropped: number;
  /** valid but referencing a section / page this editor does not know */
  unknown: number;
}

export interface CanvasHostOptions {
  win: Window;
  /** The iframe's current contentWindow (null while unmounted). */
  getFrameWindow: () => Window | null;
  pageKey: string;
  /** The build id of this editor shell (from the session / page props). */
  buildId: string;
  /** True when the working copy contains this section key (default: accept any well-formed key). */
  isKnownSection?: (key: string) => boolean;
  onMessage: (msg: BridgeToEditorMessage) => void;
  onState?: (state: CanvasHostState) => void;
  now?: () => number;
}

function sectionKeyOf(m: BridgeToEditorMessage): string | null | undefined {
  switch (m.type) {
    case "hover":
    case "text-edit":
    case "edit-commit":
    case "edit-start":
    case "edit-cancel":
    case "list-item-focus":
    case "measure-result":
      return m.payload.sectionKey;
    case "select":
      return m.payload.sectionKey;
    default:
      return undefined;
  }
}

export class CanvasBridgeHost {
  state: CanvasHostState = { status: "connecting" };
  readonly stats: CanvasHostStats = { accepted: 0, foreign: 0, invalid: 0, dropped: 0, unknown: 0 };
  private readonly guard = new FloodGuard(EDITOR_INBOUND_LIMITS);
  private listener: ((e: MessageEvent) => void) | null = null;

  constructor(private readonly o: CanvasHostOptions) {}

  start(): void {
    if (this.listener) return;
    this.listener = (e) => this.onEvent(e);
    this.o.win.addEventListener("message", this.listener);
  }

  stop(): void {
    if (this.listener) this.o.win.removeEventListener("message", this.listener);
    this.listener = null;
  }

  private set(next: CanvasHostState) {
    this.state = next;
    this.o.onState?.(next);
  }

  private onEvent(e: MessageEvent): void {
    const frame = this.o.getFrameWindow();
    if (!frame || e.source !== frame || e.origin !== this.o.win.location.origin) {
      this.stats.foreign++;
      return;
    }
    const parsed = parseBridgeMessage(e.data);
    if (!parsed.ok) {
      this.stats.invalid++;
      if (parsed.reason === "version" && this.state.status !== "update-required") this.set({ status: "update-required", reason: "protocol", canvasVersion: parsed.v });
      return;
    }
    const m = parsed.msg;
    if (this.state.status === "update-required") {
      this.stats.dropped++; // writes and selections are blocked until the shell reloads
      return;
    }
    if (!this.guard.allow(m.type, (this.o.now ?? Date.now)())) {
      this.stats.dropped++;
      return;
    }
    if (m.type === "hello") {
      if (m.payload.protocolVersion !== PROTOCOL_VERSION) {
        this.set({ status: "update-required", reason: "protocol", canvasVersion: m.payload.protocolVersion });
        return;
      }
      if (m.payload.buildId !== this.o.buildId) {
        this.set({ status: "update-required", reason: "build", canvasBuildId: m.payload.buildId });
        return;
      }
      if (m.payload.pageKey !== this.o.pageKey) {
        this.stats.unknown++;
        return;
      }
      this.stats.accepted++;
      this.set({ status: "connected", buildId: m.payload.buildId });
      this.o.onMessage(m);
      return;
    }
    // everything else needs a completed handshake and must refer to the current page / a known section
    if (this.state.status === "connecting") {
      this.stats.unknown++;
      return;
    }
    const pk = "pageKey" in m.payload ? (m.payload as { pageKey?: string }).pageKey : undefined;
    if (pk !== undefined && pk !== this.o.pageKey) {
      this.stats.unknown++;
      return;
    }
    const key = sectionKeyOf(m);
    if (typeof key === "string" && this.o.isKnownSection && !this.o.isKnownSection(key)) {
      this.stats.unknown++;
      return;
    }
    this.stats.accepted++;
    if (m.type === "ready" && this.state.status === "connected") this.set({ status: "ready", buildId: this.state.buildId });
    this.o.onMessage(m);
  }

  /** Validates and posts a message to the canvas (own origin only). False when blocked, invalid or no frame. */
  send<T extends EditorToBridgeMessage["type"]>(type: T, payload: Extract<EditorToBridgeMessage, { type: T }>["payload"]): boolean {
    if (this.state.status === "update-required") return false;
    const frame = this.o.getFrameWindow();
    if (!frame) return false;
    const msg = envelope(type, payload);
    if (!editorToBridgeSchema.safeParse(msg).success) return false;
    try {
      frame.postMessage(msg, this.o.win.location.origin);
      return true;
    } catch {
      return false;
    }
  }
}
