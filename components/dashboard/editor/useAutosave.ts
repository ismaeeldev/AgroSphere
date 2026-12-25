"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { SECTION_INVENTORY, type PageKey } from "@/lib/cms/shared";
import type { EditorBootData } from "@/lib/editor/load-editor-page";
import { applyPublished, applySaveOk, buildPageSave, makeBaseline, snapshotsOf, type SaveBaseline } from "@/lib/editor/page-save";
import { baselineForRestore, parseMirror, serializeMirror, shouldOfferRestore, type MirrorData } from "@/lib/editor/mirror";
import { SaveQueue, type SendResult } from "@/lib/editor/save-queue";
import type { PreviewResponse } from "@/lib/editor/publish-flow";
import { useEditorStore } from "@/stores/editorStore";

// Module 17.9: wires the pure SaveQueue + page-save builder to the store and to PUT /api/dashboard/settings/content/page-save.
// The document is mirrored to localStorage (try/catch; tenant/user + page scoped) after every change and cleared once the server holds it.
export const PAGE_SAVE_URL = "/api/dashboard/settings/content/page-save";
const PREVIEW_URL = "/api/dashboard/settings/content/preview-publish-page";
export const mirrorKey = (userId: string, pageKey: string) => `agrosphere-editor-mirror:${userId}:${pageKey}`;

export function parseRetryAfterMs(h: string | null, body: unknown): number {
  const fromHeader = h ? Number(h) : NaN;
  if (Number.isFinite(fromHeader) && fromHeader > 0) return Math.min(120, fromHeader) * 1000;
  const b = (body as { error?: { retryAfterSeconds?: number } } | null)?.error?.retryAfterSeconds;
  return typeof b === "number" && b > 0 ? Math.min(120, b) * 1000 : 5000;
}

function readMirror(userId: string, pageKey: string): MirrorData | null {
  try {
    return parseMirror(localStorage.getItem(mirrorKey(userId, pageKey)));
  } catch {
    return null;
  }
}

export function useAutosave({ boot, userId, readOnly, ready }: { boot: EditorBootData; userId: string; readOnly: boolean; ready: boolean }) {
  const baseRef = useRef<SaveBaseline | null>(null);
  const queueRef = useRef<SaveQueue | null>(null);
  const [conflict, setConflict] = useState<{ time: string } | null>(null);
  // 17.9: unsaved work found on this device that is newer than the server copy. Read once, on the client (the shell renders a skeleton until the store is seeded).
  const [offer, setOffer] = useState<MirrorData | null>(() => {
    if (typeof window === "undefined" || readOnly) return null;
    const m = readMirror(userId, boot.pageKey);
    return shouldOfferRestore(m, boot) ? m : null;
  });
  const offerRef = useRef<MirrorData | null>(offer);

  useEffect(() => {
    if (!ready || readOnly) return;
    const pageKey = boot.pageKey as PageKey;
    baseRef.current = makeBaseline(pageKey, useEditorStore.getState().doc, boot.publishContext.expectedVersions, boot.layoutBase);
    const mirror = (clear: boolean) => {
      try {
        const k = mirrorKey(userId, pageKey);
        if (clear) {
          if (!offerRef.current) localStorage.removeItem(k); // an unanswered restore offer is not thrown away by an unrelated save
        } else if (!offerRef.current) {
          const text = serializeMirror(useEditorStore.getState().doc, baseRef.current, Date.now());
          if (text) localStorage.setItem(k, text);
        }
      } catch {
        /* storage unavailable: the server copy is what counts */
      }
    };
    const send = async (): Promise<SendResult> => {
      const st = useEditorStore.getState();
      const base = baseRef.current;
      if (!base) return { kind: "nothing" };
      const sentDoc = st.doc;
      const built = buildPageSave(pageKey, sentDoc, base);
      if (!built) {
        useEditorStore.getState().markSaved(sentDoc); // nothing differs from the server (e.g. undo back to the saved state): clean
        return { kind: "nothing" };
      }
      let res: Response;
      try {
        res = await fetch(PAGE_SAVE_URL, { method: "PUT", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(built.body) });
      } catch {
        return { kind: "retry" };
      }
      const body = (await res.json().catch(() => null)) as { versions?: Record<string, string>; draftLayoutVersion?: string; error?: { code?: string; fields?: Record<string, string> } } | null;
      if (res.ok) {
        baseRef.current = applySaveOk(base, built, body ?? {});
        useEditorStore.getState().markSaved(sentDoc); // edits made while the request was in flight keep `dirty` true
        if (Object.keys(useEditorStore.getState().saveErrors).length) useEditorStore.getState().setSaveErrors({});
        return { kind: "ok" };
      }
      if (res.status === 401 || res.status === 403) {
        useEditorStore.getState().setSessionEnded(true);
        return { kind: "auth" };
      }
      if (res.status === 409 && body?.error?.code === "stale_edit") {
        setConflict({ time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) });
        return { kind: "stale" };
      }
      if (res.status === 429) return { kind: "rate", retryAfterMs: parseRetryAfterMs(res.headers.get("Retry-After"), body) };
      if (res.status >= 500 || res.status === 408) return { kind: "retry" };
      if (body?.error?.fields) useEditorStore.getState().setSaveErrors(body.error.fields);
      return { kind: "invalid" };
    };
    const q = new SaveQueue({
      send,
      onStatus: (s) => {
        useEditorStore.getState().setSaveStatus(s);
        if (s === "saved") mirror(true);
      },
    });
    queueRef.current = q;
    q.setOnline(!useEditorStore.getState().offline);
    const unsub = useEditorStore.subscribe((s, prev) => {
      if (s.doc !== prev.doc && s.bootKey === prev.bootKey) {
        mirror(false);
        q.touch();
      }
      if (s.offline !== prev.offline) q.setOnline(!s.offline);
    });
    const onUnload = (e: BeforeUnloadEvent) => {
      if (q.pending || useEditorStore.getState().saveStatus !== "saved") e.preventDefault();
    };
    window.addEventListener("beforeunload", onUnload);
    return () => {
      unsub();
      window.removeEventListener("beforeunload", onUnload);
      q.dispose();
      queueRef.current = null;
    };
  }, [ready, readOnly, boot, userId]);

  /** Wait for the server to hold every edit (Publish needs this). */
  const flush = useCallback(async (): Promise<boolean> => (queueRef.current ? queueRef.current.flushSoon() : true), []);
  const baseline = useCallback(() => baseRef.current, []);
  const afterPublish = useCallback((fresh: PreviewResponse) => {
    if (baseRef.current) baseRef.current = applyPublished({ ...baseRef.current, snapshots: snapshotsOf(boot.pageKey as PageKey, useEditorStore.getState().doc) }, fresh);
  }, [boot.pageKey]);

  /** 409: "Keep my changes" adopts the server's current tokens (the user's version then wins on the next save). */
  const keepMine = useCallback(async () => {
    const base = baseRef.current;
    if (!base) return;
    try {
      const res = await fetch(PREVIEW_URL, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ pageKey: boot.pageKey }) });
      if (!res.ok) return;
      const p = (await res.json()) as PreviewResponse;
      const versions: Record<string, string | number> = {};
      for (const s of SECTION_INVENTORY[boot.pageKey as PageKey]) versions[s.key] = p.expectedVersions?.[s.key] ?? "none";
      for (const [k, v] of Object.entries(p.expectedVersions ?? {})) if (!(k in versions)) versions[k] = v; // stored registry blocks
      baseRef.current = { ...base, versions, layout: { ...base.layout, version: p.draftLayoutVersion } };
      setConflict(null);
      useEditorStore.getState().setSaveStatus("saving");
      queueRef.current?.resume();
      queueRef.current?.touch();
    } catch {
      /* the dialog stays open; the owner can try again */
    }
  }, [boot.pageKey]);
  /** Restore: put the mirrored document in, keep the server's saved snapshots but the ORIGINAL version tokens, and save (a newer publish elsewhere -> 409 conflict flow). */
  const restoreDraft = useCallback(() => {
    const m = offerRef.current;
    const base = baseRef.current;
    if (!m || !base) return;
    offerRef.current = null;
    setOffer(null);
    baseRef.current = baselineForRestore(base, m);
    useEditorStore.getState().replaceDoc(m.doc); // the store subscription mirrors it and touches the queue
  }, []);
  const discardDraft = useCallback(() => {
    offerRef.current = null;
    setOffer(null);
    try {
      localStorage.removeItem(mirrorKey(userId, boot.pageKey));
    } catch {
      /* ignore */
    }
  }, [userId, boot.pageKey]);
  const takeTheirs = useCallback(() => {
    try {
      localStorage.removeItem(mirrorKey(userId, boot.pageKey));
    } catch {
      /* ignore */
    }
    window.location.reload();
  }, [userId, boot.pageKey]);
  const compare = useCallback(() => {
    window.open(window.location.href, "_blank", "noopener");
  }, []);

  return { flush, baseline, afterPublish, conflict, keepMine, takeTheirs, compare, restoreOffer: offer ? { at: offer.at } : null, restoreDraft, discardDraft };
}
