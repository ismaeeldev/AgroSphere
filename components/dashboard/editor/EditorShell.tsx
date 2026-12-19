"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { TooltipProvider } from "@/components/ui/tooltip";
import { toast } from "@/lib/toast";
import { comboFromEvent, isTypingTarget, matchShortcut, mayIntercept, type ShortcutAction } from "@/lib/editor/shortcuts";
import { t } from "@/lib/editor/strings";
import { DEVICE_WIDTH, isEditorDevice, type EditorDevice } from "@/lib/editor/devices";
import type { EditorBootData } from "@/lib/editor/load-editor-page";
import { publishNeedsOwnerOrAdmin } from "@/lib/cms/shared";
import { setCustomPagePaths } from "@/lib/cms/page-paths";
import { EditorFlows } from "./panels/EditorFlows";
import { useEditorStore, type LeftTab } from "@/stores/editorStore";
import { Canvas, type SessionState } from "./Canvas";
import { Inspector } from "./Inspector";
import { ImageDialogHost } from "./ImageDialogs";
import { LeftPanelBody, LeftRail } from "./LeftPanel";
import { TopBar } from "./TopBar";
import { LiveRegion } from "./LiveRegion";
import { ConflictDialog, RestoreDraftPrompt, SessionExpiredDialog } from "./EditorDialogs";
import { PublishFlowDialog, type PublishPhase } from "./PublishFlowDialog";
import { useAutosave } from "./useAutosave";
import { classifyPublishFailure, keepIdempotencyKey, publishVersions, type PreviewResponse, type PublishFailure } from "@/lib/editor/publish-flow";
import { ShortcutsDialog } from "./ShortcutsDialog";
import { ReportProblemDialog } from "./ReportProblemDialog";
import { CLASSIC_EDITOR_HREF } from "./HelpMenu";
import { OfflineChip, ReadOnlyBanner, ShellSkeleton, SmallScreenNotice } from "./EditorStates";
import { useIsMac } from "./useIsMac";

// Module 17.2 editor shell: full-screen frame (top bar, left rail + panel, canvas placeholder, inspector). Everything here is client-side chrome;
// the access guard ran on the server (app/(editor)/dashboard/editor/layout.tsx) before this ever rendered.
const SESSION_URL = "/api/dashboard/editor/session";
const PUBLISH_URL = "/api/dashboard/settings/content/publish-page";
const PREVIEW_URL = "/api/dashboard/settings/content/preview-publish-page";
const PANEL_KEY = "agrosphere-editor-panels";

function useMedia(query: string, serverValue: boolean): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(query);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(query).matches,
    () => serverValue
  );
}

export interface EditorShellProps {
  boot: EditorBootData;
  userId: string;
  readOnly: boolean;
  canPublishGlobal: boolean;
  buildId: string;
  initialDevice: EditorDevice;
  initialSection: string | null;
}

export function EditorShell({ boot, userId, readOnly, canPublishGlobal, buildId, initialDevice, initialSection }: EditorShellProps) {
  const router = useRouter();
  const isMac = useIsMac();
  const wide = useMedia("(min-width: 1024px)", true);
  const full = useMedia("(min-width: 1280px)", true);
  const [pubOpen, setPubOpen] = useState(false);
  const [pubPhase, setPubPhase] = useState<PublishPhase>("saving");
  const [pubPreview, setPubPreview] = useState<PreviewResponse | null>(null);
  const [pubFailure, setPubFailure] = useState<PublishFailure | null>(null);
  const [pubUnsaved, setPubUnsaved] = useState(false);
  const [pubGlobal, setPubGlobal] = useState(true); // 17.10 10.4: "Also publish my header and footer changes" (default on)
  const liveHashRef = useRef(boot.publishContext.liveLayoutHash);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [session, setSession] = useState<SessionState>(readOnly ? "ok" : "pending");
  const idemRef = useRef<string | null>(null);
  const backHref = useRef(CLASSIC_EDITOR_HREF);

  const device = useEditorStore((s) => s.device);
  const selection = useEditorStore((s) => s.selection);
  const leftOpen = useEditorStore((s) => s.leftOpen);
  const rightOpen = useEditorStore((s) => s.rightOpen);
  const offline = useEditorStore((s) => s.offline);
  const sessionEnded = useEditorStore((s) => s.sessionEnded);
  const storeReadOnly = useEditorStore((s) => s.readOnly);
  const storePage = useEditorStore((s) => s.pageKey);

  // ---- boot: seed the store once (the page remounts this component when ?page= changes) ----
  // The store is a module singleton, so it is seeded on the CLIENT only (never during server render, where requests could interleave);
  // until then the loading skeleton is what the server sends.
  const [bootKey] = useState(() => Math.random().toString(36).slice(2)); // unique per mount (a remount must never see the previous page's document)
  const ready = useEditorStore((s) => s.bootKey === bootKey);
  useEffect(() => {
    useEditorStore.getState().init({ bootKey, pageKey: boot.pageKey, device: initialDevice, selection: initialSection && boot.doc.order.includes(initialSection) ? initialSection : null, doc: boot.doc, readOnly, offline: !navigator.onLine, plan: boot.plan });
    setCustomPagePaths(boot.pages.filter((p) => p.custom).map((p) => ({ key: p.key, path: p.path, label: p.label })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- autosave (17.9): debounced PUT page-save, status text, 409 conflict dialog ----
  const autosave = useAutosave({ boot, userId, readOnly, ready });

  // ---- panel state: per user in localStorage (try/catch), default open; below 1280 px the left panel starts collapsed ----
  useEffect(() => {
    let saved: { left?: boolean; right?: boolean } = {};
    try {
      saved = JSON.parse(localStorage.getItem(`${PANEL_KEY}:${userId}`) ?? "{}") as typeof saved;
    } catch {
      /* storage unavailable: defaults */
    }
    const compact = window.matchMedia("(max-width: 1279px)").matches;
    useEditorStore.getState().setPanels({ leftOpen: compact ? false : saved.left ?? true, rightOpen: saved.right ?? true });
    try {
      const ref = document.referrer ? new URL(document.referrer) : null;
      if (ref && ref.origin === location.origin && ref.pathname.startsWith("/dashboard") && !ref.pathname.startsWith("/dashboard/editor")) backHref.current = ref.pathname + ref.search;
    } catch {
      /* keep the default */
    }
  }, [userId]);
  useEffect(() => {
    try {
      localStorage.setItem(`${PANEL_KEY}:${userId}`, JSON.stringify({ left: leftOpen, right: rightOpen }));
    } catch {
      /* ignore */
    }
  }, [leftOpen, rightOpen, userId]);

  // ---- URL state: ?device= and ?section= (and ?page= via the router) stay in sync; Back/Forward restore them ----
  useEffect(() => {
    if (!ready) return;
    const url = new URL(window.location.href);
    const want = { device: device === "desktop" ? null : device, section: selection };
    let changed = false;
    for (const [k, v] of Object.entries(want)) {
      if ((url.searchParams.get(k) ?? null) !== v) {
        if (v) url.searchParams.set(k, v);
        else url.searchParams.delete(k);
        changed = true;
      }
    }
    if (changed) window.history.pushState(null, "", url);
  }, [ready, device, selection]);
  useEffect(() => {
    const onPop = () => {
      const p = new URL(window.location.href).searchParams;
      const d = p.get("device");
      const st = useEditorStore.getState();
      st.setDevice(isEditorDevice(d) ? d : "desktop");
      const sec = p.get("section");
      st.select(sec && st.doc.order.includes(sec) ? sec : null);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // ---- editor token: issued on open, renewed when the tab becomes visible, cleared on pagehide / close. A 401/403 freezes writes. ----
  // The canvas frame is only loaded after the FIRST token was issued (17.3 step 5), so the storefront sees the cookie on its very first request.
  const issueToken = useCallback(async (initial = false) => {
    if (readOnly) return;
    try {
      const res = await fetch(SESSION_URL, { method: "POST", credentials: "same-origin" });
      if (res.ok) {
        if (initial) setSession("ok");
        return;
      }
      if (res.status === 401 || res.status === 403) {
        const body = (await res.json().catch(() => null)) as { error?: string | { code?: string } } | null;
        const code = typeof body?.error === "string" ? body.error : body?.error?.code;
        if (code === "editor_disabled") setSession("disabled");
        else {
          useEditorStore.getState().setSessionEnded(true);
          if (initial) setSession("failed");
        }
        return;
      }
      if (initial) setSession("failed");
    } catch {
      /* offline: the offline state handles it */
      if (initial) setSession("failed");
    }
  }, [readOnly]);
  const retrySession = useCallback(() => {
    if (readOnly) return;
    setSession("pending");
    void issueToken(true);
  }, [readOnly, issueToken]);
  const clearToken = useCallback(() => {
    if (readOnly) return;
    try {
      void fetch(SESSION_URL, { method: "DELETE", keepalive: true, credentials: "same-origin" });
    } catch {
      /* best effort */
    }
  }, [readOnly]);
  useEffect(() => {
    const first = setTimeout(() => void issueToken(true), 0); // not synchronously in the effect body (it ends in setSession)
    const onVis = () => {
      if (document.visibilityState === "visible") void issueToken(false);
    };
    const onHide = () => clearToken();
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", onHide);
    return () => {
      clearTimeout(first);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pagehide", onHide);
    };
  }, [issueToken, clearToken]);

  // ---- offline ----
  useEffect(() => {
    const on = () => useEditorStore.getState().setOffline(false);
    const off = () => useEditorStore.getState().setOffline(true);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  // ---- publish (17.9): flush the autosave queue, preview the change list + warnings, then POST publish-page ----
  const kindCBlocked = publishNeedsOwnerOrAdmin(boot.pageKey, false) && !canPublishGlobal;
  const publishDisabled = readOnly || offline || sessionEnded || kindCBlocked;
  const failFrom = useCallback((status: number, code?: string) => {
    if (status === 401 || status === 403) useEditorStore.getState().setSessionEnded(true);
    return classifyPublishFailure(status, code);
  }, []);
  const loadPreview = useCallback(async (): Promise<PreviewResponse | null> => {
    try {
      const res = await fetch(PREVIEW_URL, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ pageKey: boot.pageKey }) });
      if (!res.ok) {
        failFrom(res.status);
        return null;
      }
      return (await res.json()) as PreviewResponse;
    } catch {
      return null;
    }
  }, [boot.pageKey, failFrom]);
  const openPublish = useCallback(async () => {
    setPubOpen(true);
    setPubFailure(null);
    setPubUnsaved(false);
    setPubPreview(null);
    setPubPhase("saving");
    const saved = await autosave.flush();
    if (!saved) {
      setPubUnsaved(true);
      setPubPhase("preview-failed");
      return;
    }
    setPubPhase("loading");
    const p = await loadPreview();
    if (!p) {
      setPubPhase("preview-failed");
      return;
    }
    setPubPreview(p);
    setPubGlobal(true);
    setPubPhase("ready");
  }, [autosave, loadPreview]);
  const doPublish = useCallback(async () => {
    const base = autosave.baseline();
    if (!base) return;
    const withGlobal = pubGlobal && canPublishGlobal && (boot.pageKey as string) !== "global" && (pubPreview?.globalChanges?.length ?? 0) > 0;
    setPubPhase("publishing");
    setPubFailure(null);
    idemRef.current ??= crypto.randomUUID();
    try {
      const res = await fetch(PUBLISH_URL, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", "idempotency-key": idemRef.current },
        body: JSON.stringify({ pageKey: boot.pageKey, expectedVersions: publishVersions(base.versions, pubPreview, withGlobal), draftLayoutVersion: base.layout.version, liveLayoutHash: liveHashRef.current, includeGlobal: withGlobal }),
      });
      if (res.ok) {
        idemRef.current = null;
        const fresh = await loadPreview(); // the drafts are consumed: new tokens and the new live layout hash
        if (fresh) {
          autosave.afterPublish(fresh);
          liveHashRef.current = fresh.liveLayoutHash;
        }
        setPubOpen(false);
        setPubPhase("ready");
        const path = boot.pages.find((p) => p.key === boot.pageKey)?.path ?? "/";
        toast.success(t("publish.success"), { action: { label: t("publish.viewLive"), onClick: () => window.open(path, "_blank", "noopener") } });
        useEditorStore.getState().announce(t("shell.publishedAnnounce"));
        router.refresh();
        useEditorStore.getState().requestCanvasRefresh();
        requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-testid="editor-publish"]')?.focus());
        return;
      }
      const body = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
      // A retry with the SAME key is only safe for transient failures; a 4xx means the payload changes next time.
      if (!keepIdempotencyKey(res.status)) idemRef.current = null;
      setPubFailure(failFrom(res.status, body?.error?.code));
    } catch {
      setPubFailure("failed");
    }
    setPubPhase("ready");
  }, [autosave, boot, router, loadPreview, failFrom, pubGlobal, pubPreview, canPublishGlobal]);
  const showMe = useCallback((key: string) => {
    if (key) useEditorStore.getState().select(key);
  }, []);

  // ---- navigation ----
  const goPage = useCallback(
    (key: string) => {
      if (key === boot.pageKey) return;
      router.push(`/dashboard/editor?page=${encodeURIComponent(key)}`);
    },
    [boot.pageKey, router]
  );
  const openGlobal = useCallback(
    (section: string) => {
      router.push(`/dashboard/editor?page=global&section=${encodeURIComponent(section)}`);
    },
    [router]
  );
  const goBack = useCallback(() => {
    clearToken();
    router.push(backHref.current);
  }, [clearToken, router]);

  // ---- keyboard: one handler, one table (lib/editor/shortcuts.ts) ----
  useEffect(() => {
    const run = (action: ShortcutAction): boolean => {
      const st = useEditorStore.getState();
      switch (action) {
        case "undo": return st.undo() || true;
        case "redo": return st.redo() || true;
        case "save": void autosave.flush(); return true;
        case "publish": if (!publishDisabled) void openPublish(); return true;
        case "preview": window.open(boot.pages.find((p) => p.key === boot.pageKey)?.path ?? "/", "_blank", "noopener"); return true;
        case "desktop": st.setDevice("desktop"); return true;
        case "tablet": st.setDevice("tablet"); return true;
        case "phone": st.setDevice("mobile"); return true;
        case "fit": st.setPanels({ zoom: "fit" }); return true;
        case "zoom100": st.setPanels({ zoom: "100" }); return true;
        case "leftPanel": st.setPanels({ leftOpen: !st.leftOpen }); return true;
        case "rightPanel": st.setPanels({ rightOpen: !st.rightOpen }); return true;
        case "help": setShortcutsOpen(true); return true;
        case "add": st.setPanels({ leftOpen: true, leftTab: "add" }); return true;
        case "parent": // one level up: field > section > page (17.16 section 3)
          if (st.field) { st.select(st.selection); return true; }
          if (st.selection || st.lockedSel) { st.select(null); return true; }
          return false;
        case "moveUp":
        case "moveDown": {
          if (!st.selection) return false;
          const i = st.doc.order.indexOf(st.selection);
          st.dispatch({ type: "move-section", key: st.selection, toIndex: i + (action === "moveUp" ? -1 : 1) });
          return true;
        }
        default: return false; // copy / paste / duplicate / delete / find / child: arrive with 17.6, so the browser keeps its own behaviour for now
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      const modalOpen = document.querySelector('[data-slot="dialog-content"],[data-slot="alert-dialog-content"]');
      const combo = comboFromEvent(e, isMac);
      const hit = matchShortcut(combo, ["global"], isMac);
      if (!hit) return;
      if (modalOpen) return;
      if (isTypingTarget(e.target) && !hit.textSafe) return;
      if (!mayIntercept(hit.action, e.target)) return; // browser-overlap combos only inside the shell, never in a text field
      if (e.target instanceof HTMLElement && e.target.closest('[role="tree"]') && (hit.action === "moveUp" || hit.action === "moveDown")) return; // the Outline row handles Alt+Arrows itself
      if (run(hit.action)) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [boot, isMac, publishDisabled, autosave, openPublish]);

  const pickTab = useCallback((tab: LeftTab) => {
    const st = useEditorStore.getState();
    if (st.leftOpen && st.leftTab === tab) st.setPanels({ leftOpen: false });
    else st.setPanels({ leftOpen: true, leftTab: tab });
  }, []);

  const previewHref = boot.pages.find((p) => p.key === boot.pageKey)?.path ?? "/";

  if (!ready) return <ShellSkeleton className="hidden lg:flex" />;

  return (
    <TooltipProvider delay={500}>
      <SmallScreenNotice />
      {wide ? (
        <div className="ed-root ed-shell relative hidden flex-col bg-background lg:flex" data-testid="editor-shell" data-compact={full ? undefined : "true"} data-page={storePage} data-device={device} data-frame-width={DEVICE_WIDTH[device]}>
          <a href="#editor-inspector" className="sr-only z-50 rounded-md bg-card px-3 py-2 text-sm focus:not-sr-only focus:absolute focus:left-2 focus:top-2">{t("shell.skipInspector")}</a>
          <a href="#editor-left-panel" onClick={() => useEditorStore.getState().setPanels({ leftOpen: true, leftTab: "outline" })} className="sr-only z-50 rounded-md bg-card px-3 py-2 text-sm focus:not-sr-only focus:absolute focus:left-40 focus:top-2">{t("shell.skipOutline")}</a>
          <TopBar
            pages={boot.pages}
            pageKey={boot.pageKey}
            onPage={goPage}
            onBack={goBack}
            previewHref={previewHref}
            onPublish={() => void openPublish()}
            publishDisabled={publishDisabled}
            publishBusy={pubPhase === "publishing"}
            onShortcuts={() => setShortcutsOpen(true)}
            onReport={() => setReportOpen(true)}
          />
          {storeReadOnly ? <ReadOnlyBanner /> : null}
          {offline ? <div className="border-b bg-warning/10 px-4 py-1.5" role="status"><OfflineChip detail /></div> : null}
          <div className="relative flex min-h-0 flex-1">
            <LeftRail onPick={pickTab} />
            {leftOpen && full ? (
              <aside key="left-docked" className="ed-panel-left w-[248px] shrink-0 border-r bg-card" style={{ zIndex: "var(--ed-z-panel)" }}>
                <LeftPanelBody pages={boot.pages} currentPage={boot.pageKey} onPage={goPage} readOnly={readOnly} userId={userId} canNotices={canPublishGlobal} />
              </aside>
            ) : null}
            <Canvas buildId={buildId} session={session} onRetrySession={retrySession} onOpenGlobal={openGlobal} />
            <ImageDialogHost />
            {rightOpen ? (
              <aside key="right" className="ed-panel-right w-[320px] shrink-0 border-l bg-card" style={{ zIndex: "var(--ed-z-panel)" }}>
                <Inspector />
              </aside>
            ) : null}
            {leftOpen && !full ? (
              <aside key="left-overlay" data-testid="left-overlay" className="ed-panel-left absolute inset-y-0 left-14 w-[280px] border-r bg-card shadow-md" style={{ zIndex: "var(--ed-z-panel)" }} onKeyDown={(e) => { if (e.key === "Escape") useEditorStore.getState().setPanels({ leftOpen: false }); }}>
                <LeftPanelBody pages={boot.pages} currentPage={boot.pageKey} onPage={goPage} readOnly={readOnly} userId={userId} canNotices={canPublishGlobal} />
              </aside>
            ) : null}
          </div>
          <EditorFlows userId={userId} pageKey={boot.pageKey} readOnly={readOnly} onFlush={autosave.flush} />
          {autosave.restoreOffer ? <RestoreDraftPrompt time={new Date(autosave.restoreOffer.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} onRestore={autosave.restoreDraft} onDiscard={autosave.discardDraft} /> : null}
          <LiveRegion />
          <PublishFlowDialog open={pubOpen} onOpenChange={setPubOpen} pageKey={boot.pageKey} canPublishGlobal={canPublishGlobal} includeGlobal={pubGlobal} onIncludeGlobal={setPubGlobal} phase={pubPhase} preview={pubPreview} failure={pubFailure} unsaved={pubUnsaved} onConfirm={() => void doPublish()} onRetry={() => void openPublish()} onReload={() => window.location.reload()} onShowMe={showMe} />
          <ConflictDialog open={autosave.conflict !== null} onOpenChange={() => {}} name={t("conflict.someone")} time={autosave.conflict?.time ?? ""} onKeepMine={() => void autosave.keepMine()} onUseTheirs={autosave.takeTheirs} onCompare={autosave.compare} />
          <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
          <ReportProblemDialog open={reportOpen} onOpenChange={setReportOpen} buildId={buildId} pageKey={boot.pageKey} device={device} />
          <SessionExpiredDialog open={sessionEnded} onSignIn={() => window.open(`/dashboard/login?returnTo=${encodeURIComponent("/dashboard/editor")}`, "_blank", "noopener")} />
        </div>
      ) : null}
    </TooltipProvider>
  );
}

