"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Trash2, UploadCloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { FOCUS_RING } from "@/components/dashboard/settings/cms-client";
import type { ImageCrop } from "@/lib/editor/commands";
import { ALT_MAX, ASPECT_PRESETS, DEFAULT_FOCAL, altFieldOf, altRemaining, aspectRatioOf, decorativeFieldOf, focalFromPointer, focalPercent, stepFocal, type AspectPreset } from "@/lib/editor/image-tools";
import { deleteMedia, fetchMedia, formatBytes, usedPlaces, type MediaItemView, type MediaPageView } from "@/lib/editor/media-client";
import { t, type StringId } from "@/lib/editor/strings";
import { UploadQueue, type QueueItem, type Transport, type UploadFailure } from "@/lib/editor/upload-queue";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { useEditorStore } from "@/stores/editorStore";
import { ConfirmDialog, showUndoToast } from "./ui";

// Module 17.5: the image dialogs (Replace with Upload + Library tabs, Crop and focus, Alt text) and the remove-with-undo action. One host component reads
// `imageDialog` from the editor store; every command is dispatched to the key + field that OPENED the dialog (two-phase upload: URL first, then the command).
// Focus returns to whatever opened the dialog (the toolbar button) when it closes.

/** XHR transport so the upload shows real progress (fetch cannot report upload progress). */
const xhrTransport: Transport = (file, onProgress) =>
  new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/dashboard/settings/upload-image");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onerror = () => reject(new Error("network"));
    xhr.onload = () => {
      let body: unknown = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        body = null;
      }
      resolve({ status: xhr.status, retryAfter: xhr.getResponseHeader("Retry-After"), body });
    };
    const form = new FormData();
    form.append("file", file);
    xhr.send(form);
  });

const ASPECT_LABEL: Record<AspectPreset, StringId> = { auto: "img.crop.aspect.auto", "16:9": "img.crop.aspect.16:9", "4:3": "img.crop.aspect.4:3", "1:1": "img.crop.aspect.1:1", "3:4": "img.crop.aspect.3:4" };

const failureText = (f: UploadFailure): string =>
  f.kind === "rate_limited" ? t("img.up.rateLimited", { n: f.retryAfter }) : f.kind === "quota" ? t("img.up.failed.quota") : f.kind === "network" ? t("img.up.failed.network") : f.message === "type" || f.message === "size" ? t("img.up.failed.type") : t("img.up.failed.other");

export function ImageDialogHost() {
  const dlg = useEditorStore((s) => s.imageDialog);
  const close = useEditorStore((s) => s.closeImageDialog);
  const opener = useRef<HTMLElement | null>(null);
  const prev = useRef<typeof dlg>(null);

  // focus return: remember the opener when a dialog opens, restore it (or the canvas) when it closes
  useEffect(() => {
    if (dlg && !prev.current) opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dlg && prev.current) {
      const el = opener.current && opener.current.isConnected ? opener.current : document.querySelector<HTMLElement>('[data-testid="canvas-box"]');
      requestAnimationFrame(() => el?.focus({ preventScroll: true }));
    }
    prev.current = dlg;
  }, [dlg]);

  // remove has no dialog: it applies at once and offers Undo (17.16 section 5)
  useEffect(() => {
    if (!dlg || dlg.kind !== "remove") return;
    const st = useEditorStore.getState();
    if (st.dispatch({ type: "remove-image", key: dlg.key, field: dlg.field })) showUndoToast(t("img.removed"), () => useEditorStore.getState().undo());
    close();
  }, [dlg, close]);

  if (!dlg) return null;
  if (dlg.kind === "replace") return <ReplaceDialog target={{ key: dlg.key, field: dlg.field }} onClose={close} />;
  if (dlg.kind === "crop") return <CropDialog target={{ key: dlg.key, field: dlg.field }} onClose={close} />;
  if (dlg.kind === "alt") return <AltDialog target={{ key: dlg.key, field: dlg.field }} onClose={close} />;
  return null;
}

type Target = { key: string; field: string };

// ---------- Replace: Upload + Library ----------
function ReplaceDialog({ target, onClose }: { target: Target; onClose: () => void }) {
  const dispatch = useEditorStore((s) => s.dispatch);
  const announce = useEditorStore((s) => s.announce);
  const [tab, setTab] = useState<"upload" | "library">("upload");
  const apply = useCallback(
    (url: string, tgt: Target = target, assetId?: string) => {
      dispatch({ type: "replace-image", key: tgt.key, field: tgt.field, url, ...(assetId ? { assetId } : {}) });
    },
    [dispatch, target]
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-4xl sm:max-w-4xl" data-testid="replace-dialog">
        <DialogHeader>
          <DialogTitle>{t("img.replace.title")}</DialogTitle>
          <DialogDescription>{t("img.replace.desc")}</DialogDescription>
        </DialogHeader>
        <Tabs value={tab} onValueChange={(v) => setTab(v as "upload" | "library")}>
          <TabsList>
            <TabsTrigger value="upload">{t("img.tab.upload")}</TabsTrigger>
            <TabsTrigger value="library">{t("img.tab.library")}</TabsTrigger>
          </TabsList>
          <TabsContent value="upload" className="pt-4">
            <UploadPane target={target} onUse={(url, tgt) => { apply(url, tgt); announce(t("live.uploadDone")); }} onDone={onClose} />
          </TabsContent>
          <TabsContent value="library" className="pt-4">
            <LibraryPane onSelect={(item) => { apply(item.url, target, item.id); onClose(); }} />
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

function UploadPane({ target, onUse, onDone }: { target: Target; onUse: (url: string, t: Target) => void; onDone: () => void }) {
  const [items, setItems] = useState<readonly QueueItem[]>([]);
  const [over, setOver] = useState(false);
  const [wait, setWait] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const applied = useRef(false);
  const onUseRef = useRef(onUse);
  useEffect(() => {
    onUseRef.current = onUse;
  });
  const queueRef = useRef<UploadQueue | null>(null);
  useEffect(() => {
    queueRef.current =
      new UploadQueue(xhrTransport, setItems, (item) => {
        if (item.status === "failed") useEditorStore.getState().announce(item.failure?.kind === "rate_limited" ? t("img.up.rateLimited", { n: item.failure.retryAfter }) : t("live.uploadFailed"));
        if (item.status === "failed" && item.failure?.kind === "rate_limited") setWait(item.failure.retryAfter);
        // two-phase commit: the first finished upload replaces the image of the block that STARTED it
        if (item.status === "done" && item.image && !applied.current) {
          applied.current = true;
          onUseRef.current(item.image.url, item.target);
        }
      });
  }, []);
  useEffect(() => {
    if (wait <= 0) return;
    const id = setInterval(() => setWait((w) => Math.max(0, w - 1)), 1000);
    return () => clearInterval(id);
  }, [wait > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = (files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0 || wait > 0) return;
    const queue = queueRef.current;
    if (!queue) return;
    void queue.add(list, target).then(() => {
      const snap = queue.snapshot();
      if (snap.length > 0 && snap.every((i) => i.status === "done")) onDone();
    });
  };
  const busy = items.some((i) => i.status === "uploading" || i.status === "queued");
  return (
    <div
      className="flex flex-col gap-4"
      onPaste={(e) => {
        const files = Array.from(e.clipboardData?.files ?? []);
        if (files.length) {
          e.preventDefault();
          add(files);
        }
      }}
    >
      <div
        data-testid="upload-drop"
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }}
        className={cn("flex flex-col items-center gap-3 rounded-xl border-2 border-dashed p-8 text-center", over && "border-primary bg-primary/5")}
      >
        <UploadCloud className="size-8 text-muted-foreground" aria-hidden="true" />
        <p className="text-sm font-medium">{t("img.drop")}</p>
        <p className="text-xs text-muted-foreground">{t("img.drop.hint")}</p>
        <input ref={inputRef} type="file" multiple accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { if (e.target.files) add(e.target.files); e.target.value = ""; }} />
        <Button variant="outline" className={FOCUS_RING} disabled={wait > 0} onClick={() => inputRef.current?.click()}>{t("img.drop.choose")}</Button>
      </div>
      {wait > 0 ? <p role="alert" className="rounded-lg bg-muted p-3 text-sm" data-testid="upload-rate-limit">{t("img.up.rateLimited", { n: wait })}</p> : null}
      {items.length > 0 ? (
        <ul className="flex flex-col gap-2" aria-busy={busy || undefined} data-testid="upload-list">
          {items.map((i) => (
            <li key={i.id} className="flex flex-col gap-1 rounded-lg border p-2 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate">{i.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {i.status === "queued" ? t("img.up.queued") : i.status === "uploading" ? t("img.up.uploading", { pct: Math.round(i.progress * 100) }) : i.status === "done" ? t("img.up.done") : ""}
                </span>
              </div>
              {i.status === "uploading" || i.status === "queued" ? (
                <div role="progressbar" aria-label={i.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(i.progress * 100)} className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div className="h-full origin-left rounded-full bg-primary" style={{ transform: `scaleX(${i.progress})` }} />
                </div>
              ) : null}
              {i.status === "failed" && i.failure && i.failure.kind !== "rate_limited" ? <p role="alert" className="text-xs text-destructive">{failureText(i.failure)}</p> : null}
              {i.status === "done" && i.image ? <Button variant="outline" size="sm" className={cn(FOCUS_RING, "self-start")} onClick={() => { onUse(i.image!.url, i.target); onDone(); }}>{t("img.up.use")}</Button> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function LibraryPane({ onSelect }: { onSelect: (item: MediaItemView) => void }) {
  const [q, setQ] = useState("");
  const [page, setPage] = useState<MediaPageView | null>(null);
  const [items, setItems] = useState<MediaItemView[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [pendingDelete, setPendingDelete] = useState<MediaItemView | null>(null);
  const [inUse, setInUse] = useState<{ id: string; locations: { label?: string; kind: string; pageKey?: string }[]; historyOnly: boolean } | null>(null);
  const announce = useEditorStore((s) => s.announce);

  const load = useCallback(async (search: string, cursor: string | null) => {
    setState("loading");
    const res = await fetchMedia({ q: search, cursor });
    if (!res) return setState("error");
    setPage(res);
    setItems((cur) => (cursor ? [...cur, ...res.items] : res.items));
    setState("ready");
  }, []);
  useEffect(() => {
    const id = setTimeout(() => void load(q.trim(), null), q ? 250 : 0);
    return () => clearTimeout(id);
  }, [q, load]);

  const remove = async (item: MediaItemView, freeHistory = false) => {
    const r = await deleteMedia(item.id, freeHistory);
    if (r.kind === "deleted") {
      setItems((cur) => cur.filter((x) => x.id !== item.id));
      setInUse(null);
      toast.success(t("img.lib.deleted"));
      announce(t("img.lib.deleted"));
    } else if (r.kind === "in_use") setInUse({ id: item.id, locations: r.locations, historyOnly: r.historyOnly });
    else toast.error(t("img.lib.error"));
  };

  const quota = page?.quota;
  const pct = quota && quota.capBytes > 0 ? Math.min(1, quota.usedBytes / quota.capBytes) : 0;
  return (
    <div className="flex flex-col gap-4" data-testid="library-pane">
      <div className="flex flex-wrap items-center gap-3">
        <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("img.lib.search")} aria-label={t("img.lib.search")} className="max-w-xs" />
        {quota ? (
          <div className="flex min-w-48 flex-1 flex-col gap-1" data-testid="quota-bar">
            <div role="progressbar" aria-label={t("img.lib.quota", { used: formatBytes(quota.usedBytes), cap: formatBytes(quota.capBytes) })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct * 100)} className="h-2 w-full overflow-hidden rounded-full bg-muted">
              <div className={cn("h-full origin-left rounded-full", pct > 0.9 ? "bg-destructive" : "bg-primary")} style={{ transform: `scaleX(${pct})` }} />
            </div>
            <span className="text-xs text-muted-foreground tabular-nums">{t("img.lib.quota", { used: formatBytes(quota.usedBytes), cap: formatBytes(quota.capBytes) })}</span>
          </div>
        ) : null}
      </div>
      {state === "error" ? (
        <div role="alert" className="flex items-center gap-3 text-sm"><span>{t("img.lib.error")}</span><Button variant="outline" size="sm" onClick={() => void load(q.trim(), null)}>{t("img.lib.retry")}</Button></div>
      ) : state === "loading" && items.length === 0 ? (
        <p role="status" className="text-sm text-muted-foreground">{t("img.lib.loading")}</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("img.lib.empty")}</p>
      ) : (
        <ul aria-label={t("img.lib.grid")} data-testid="library-grid" className="grid max-h-[50dvh] grid-cols-2 gap-3 overflow-y-auto md:grid-cols-3 lg:grid-cols-4">
          {items.map((it) => {
            const places = usedPlaces(it.usage);
            const name = it.url.split("/").pop() ?? it.id;
            return (
              <li key={it.id} className="flex flex-col gap-1.5 rounded-lg border p-1.5">
                <button type="button" aria-label={t("img.lib.select", { name })} onClick={() => onSelect(it)} className={cn("overflow-hidden rounded-md", FOCUS_RING)}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={it.url.replace("/upload/", "/upload/c_fill,w_320,h_240,f_auto,q_auto/")} alt="" loading="lazy" className="aspect-4/3 w-full object-cover" />
                </button>
                <div className="flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
                  <span className="tabular-nums">{formatBytes(it.bytes)}</span>
                  {it.width && it.height ? <span className="tabular-nums">{t("img.lib.size", { w: it.width, h: it.height })}</span> : null}
                </div>
                <div className="flex items-center justify-between gap-1">
                  <span className="rounded-full bg-muted px-2 py-0.5 text-[11px]">{places > 0 ? t("img.lib.usedIn", { n: places }) : it.usage.historyOnly ? t("img.lib.historyOnly") : t("img.lib.unused")}</span>
                  <Button variant="ghost" size="icon-xs" aria-label={`${t("img.lib.delete")}: ${name}`} className={FOCUS_RING} onClick={() => (places === 0 && !it.usage.historyOnly ? setPendingDelete(it) : void remove(it))}><Trash2 aria-hidden="true" /></Button>
                </div>
                {inUse?.id === it.id ? (
                  <div role="alert" className="rounded-md bg-muted p-2 text-xs">
                    <p className="font-medium">{t("img.lib.deleteInUse")}</p>
                    <ul className="list-disc pl-4">{inUse.locations.slice(0, 6).map((l, i) => <li key={i}>{l.label ?? l.pageKey ?? l.kind}</li>)}</ul>
                    {inUse.historyOnly ? <Button variant="outline" size="xs" className={cn(FOCUS_RING, "mt-1")} onClick={() => void remove(it, true)}>{t("img.lib.freeHistory")}</Button> : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {page?.next && state === "ready" ? <Button variant="outline" className="self-center" onClick={() => void load(q.trim(), page.next)}>{t("img.lib.more")}</Button> : null}
      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(o) => !o && setPendingDelete(null)}
        title={t("img.lib.deleteTitle")}
        description={t("img.lib.deleteBody")}
        cancelLabel={t("img.lib.cancel")}
        confirmLabel={t("img.lib.delete")}
        destructive
        onConfirm={() => { const it = pendingDelete; setPendingDelete(null); if (it) void remove(it); }}
      />
    </div>
  );
}

// ---------- Crop and focus ----------
function CropDialog({ target, onClose }: { target: Target; onClose: () => void }) {
  const url = useEditorStore((s) => s.doc.fields[target.key]?.[target.field] ?? "");
  const saved: ImageCrop | undefined = useEditorStore((s) => s.doc.style?.[target.key]?.images?.[target.field]);
  const dispatch = useEditorStore((s) => s.dispatch);
  const [focal, setFocal] = useState<{ x: number; y: number }>({ x: saved?.focalX ?? DEFAULT_FOCAL.x, y: saved?.focalY ?? DEFAULT_FOCAL.y });
  const [aspect, setAspect] = useState<AspectPreset>((ASPECT_PRESETS as readonly string[]).includes(saved?.aspect ?? "auto") ? ((saved?.aspect ?? "auto") as AspectPreset) : "auto");
  const boxRef = useRef<HTMLDivElement>(null);
  const pct = focalPercent(focal);
  const moveFromPointer = (e: React.PointerEvent) => {
    const r = boxRef.current?.getBoundingClientRect();
    if (r) setFocal(focalFromPointer(e.clientX, e.clientY, r));
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl sm:max-w-2xl" data-testid="crop-dialog">
        <DialogHeader>
          <DialogTitle>{t("img.crop.title")}</DialogTitle>
          <DialogDescription>{t("img.crop.desc")}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div ref={boxRef} className="relative mx-auto w-full max-w-lg touch-none overflow-hidden rounded-lg bg-muted" onPointerDown={(e) => { (e.target as Element).setPointerCapture?.(e.pointerId); moveFromPointer(e); }} onPointerMove={(e) => { if (e.buttons === 1) moveFromPointer(e); }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt="" draggable={false} className="block w-full select-none" />
            <button
              type="button"
              role="slider"
              aria-label={t("img.crop.dot")}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct.x}
              aria-valuetext={t("img.crop.readout", { x: pct.x, y: pct.y })}
              data-testid="focal-dot"
              onKeyDown={(e) => {
                const n = stepFocal(focal, e.key, e.shiftKey);
                if (n) { e.preventDefault(); setFocal(n); }
              }}
              className={cn("absolute size-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-primary shadow-md", FOCUS_RING)}
              style={{ left: `${pct.x}%`, top: `${pct.y}%` }}
            />
          </div>
          <p className="text-sm tabular-nums" data-testid="focal-readout" aria-live="polite">{t("img.crop.readout", { x: pct.x, y: pct.y })}</p>
          <p className="text-xs text-muted-foreground">{t("img.crop.hint")}</p>
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-medium">{t("img.crop.shape")}</legend>
            <div className="flex flex-wrap gap-3">
              {ASPECT_PRESETS.map((a) => (
                <button key={a} type="button" aria-pressed={aspect === a} onClick={() => setAspect(a)} className={cn("flex w-24 flex-col items-center gap-1 rounded-lg border p-1.5 text-xs", aspect === a && "border-primary bg-primary/10", FOCUS_RING)}>
                  <span className="grid h-14 w-full place-items-center overflow-hidden rounded bg-muted">
                    {/* live preview of each preset with the same object-position the storefront uses */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={url} alt="" draggable={false} className="max-h-full max-w-full object-cover" style={{ aspectRatio: aspectRatioOf(a) ?? "auto", objectPosition: `${pct.x}% ${pct.y}%`, height: "100%", width: aspectRatioOf(a) ? undefined : "100%" }} />
                  </span>
                  {t(ASPECT_LABEL[a])}
                </button>
              ))}
            </div>
          </fieldset>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setFocal({ ...DEFAULT_FOCAL })}>{t("img.crop.reset")}</Button>
            <Button onClick={() => { dispatch({ type: "set-image-crop", key: target.key, field: target.field, focalX: focal.x, focalY: focal.y, aspect }); onClose(); }}>{t("img.crop.apply")}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ---------- Alt text ----------
export function AltFields({ target, idPrefix }: { target: Target; idPrefix: string }) {
  const alt = useEditorStore((s) => s.doc.fields[target.key]?.[altFieldOf(target.field)] ?? "");
  const deco = useEditorStore((s) => s.doc.fields[target.key]?.[decorativeFieldOf(target.field)] === "1");
  const dispatch = useEditorStore((s) => s.dispatch);
  const left = altRemaining(alt);
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={`${idPrefix}-alt`}>{t("img.alt.label")}</Label>
      <Textarea
        id={`${idPrefix}-alt`}
        value={deco ? "" : alt}
        disabled={deco}
        maxLength={ALT_MAX}
        rows={3}
        aria-describedby={`${idPrefix}-alt-help`}
        onChange={(e) => dispatch({ type: "set-alt", key: target.key, field: target.field, alt: e.target.value, decorative: false })}
      />
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span id={`${idPrefix}-alt-help`}>{t("img.alt.help")}</span>
        <span className="tabular-nums" aria-live="polite">{t("img.alt.counter", { n: Math.max(0, left) })}</span>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={deco} onCheckedChange={(c) => dispatch({ type: "set-alt", key: target.key, field: target.field, alt: "", decorative: c === true })} />
        {t("img.alt.decorative")}
      </label>
    </div>
  );
}

function AltDialog({ target, onClose }: { target: Target; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent data-testid="alt-dialog">
        <DialogHeader>
          <DialogTitle>{t("img.alt.title")}</DialogTitle>
          <DialogDescription>{t("alt.missing")}</DialogDescription>
        </DialogHeader>
        <AltFields target={target} idPrefix="dlg" />
        <div className="flex justify-end"><Button onClick={onClose}>{t("img.alt.save")}</Button></div>
      </DialogContent>
    </Dialog>
  );
}
