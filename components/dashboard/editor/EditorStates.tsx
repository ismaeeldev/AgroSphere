"use client";

import Link from "next/link";
import { AlertTriangle, CloudOff, Eye, Power, RefreshCw, History, ImageOff, Lock, Search, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { t } from "@/lib/editor/strings";
import { cn } from "@/lib/utils";
import { EmptyState, LockedChip, StatusChip } from "./ui";
import { CLASSIC_EDITOR_HREF } from "./HelpMenu";

// Module 17.2: the first-run / loading / failure / empty / locked / small-screen states of 17.16 section 6, as presentational pieces.
// The shell uses the live ones; the dev-only state gallery renders all of them so screenshots are deterministic.

export function StartHereCard() {
  return (
    <div data-state-id="start-here" className="flex flex-col gap-2 rounded-lg border bg-primary/10 p-4">
      <p className="flex items-center gap-2 text-sm font-semibold text-primary-ink">
        <Sparkles className="size-4" aria-hidden="true" />
        {t("shell.inspector.startHere")}
      </p>
      <p className="text-sm text-muted-foreground">{t("shell.inspector.startBody")}</p>
    </div>
  );
}

/** Loading (item 2): same-size boxes so nothing shifts when the real shell arrives. */
export function ShellSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn("flex h-dvh min-h-svh flex-col bg-muted/30", className)} data-state-id="loading">
      <p role="status" className="sr-only">{t("shell.loading")}</p>
      <div aria-hidden="true" className="flex h-[52px] items-center gap-3 border-b bg-card px-4">
        <Skeleton className="h-8 w-28" />
        <Skeleton className="h-8 w-32" />
        <Skeleton className="h-8 w-24" />
        <div className="flex-1" />
        <Skeleton className="h-8 w-20" />
        <Skeleton className="h-8 w-24" />
      </div>
      <div aria-hidden="true" className="flex min-h-0 flex-1">
        <div className="hidden w-14 shrink-0 flex-col items-center gap-3 border-r bg-[var(--ed-surface-raised)] py-3 lg:flex">{[0, 1, 2, 3, 4, 5].map((n) => <Skeleton key={n} className="h-10 w-10 rounded-lg" />)}</div>
        <div className="hidden w-[248px] shrink-0 border-r bg-card p-4 lg:block"><div className="mb-4 flex items-center gap-2 border-b pb-3"><Skeleton className="size-7 rounded-lg" /><Skeleton className="h-5 w-20" /></div>{[0, 1, 2, 3, 4].map((n) => <div key={n} className="mb-2 flex items-center gap-2"><Skeleton className="size-6 rounded-md" /><Skeleton className="h-9 flex-1 rounded-lg" /></div>)}</div>
        <div className="ed-stage flex min-w-0 flex-1 justify-center p-6"><Skeleton className="h-[640px] w-full max-w-5xl rounded-xl" /></div>
        <div className="hidden w-[320px] shrink-0 border-l bg-card lg:block"><div className="flex items-center gap-2.5 border-b px-4 py-3"><Skeleton className="size-8 rounded-lg" /><Skeleton className="h-5 w-24" /></div><div className="flex flex-col gap-3 p-4"><Skeleton className="h-9 w-full rounded-lg" /><Skeleton className="h-24 w-full rounded-xl" /><Skeleton className="h-9 w-full rounded-lg" /></div></div>
      </div>
    </div>
  );
}

/** Canvas load failure (item 3). */
export function CanvasFailure({ onRetry }: { onRetry?: () => void }) {
  return (
    <div role="alert" data-state-id="canvas-failure" className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-lg border bg-card p-8 text-center">
      <AlertTriangle className="size-6 text-warning-ink" aria-hidden="true" />
      <h2 className="font-heading text-base">{t("shell.canvasFailTitle")}</h2>
      <p className="text-sm text-muted-foreground">{t("shell.canvasFailBody")}</p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button onClick={onRetry}>{t("shell.canvasRetry")}</Button>
        <Button variant="outline" nativeButton={false} render={<Link href={CLASSIC_EDITOR_HREF} />}>{t("small.classic")}</Button>
      </div>
    </div>
  );
}

/** Canvas protocol or build mismatch (17.3 version skew): writes stay blocked until the shell reloads. */
export function CanvasUpdateRequired({ onReload }: { onReload?: () => void }) {
  return (
    <div role="alert" data-state-id="canvas-update" className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-lg border bg-card p-8 text-center">
      <RefreshCw className="size-6 text-warning-ink" aria-hidden="true" />
      <h2 className="font-heading text-base">{t("shell.canvasUpdateTitle")}</h2>
      <p className="text-sm text-muted-foreground">{t("shell.canvasUpdateBody")}</p>
      <Button onClick={onReload}>{t("shell.canvasReload")}</Button>
    </div>
  );
}

/** The preview cannot load while offline; it retries by itself when the connection returns. */
export function CanvasOffline({ onRetry }: { onRetry?: () => void }) {
  return (
    <div role="status" data-state-id="canvas-offline" className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-lg border bg-card p-8 text-center">
      <CloudOff className="size-6 text-warning-ink" aria-hidden="true" />
      <h2 className="font-heading text-base">{t("shell.canvasOfflineTitle")}</h2>
      <p className="text-sm text-muted-foreground">{t("shell.canvasOfflineBody")}</p>
      <Button variant="outline" onClick={onRetry}>{t("shell.canvasRetry")}</Button>
    </div>
  );
}

/** Kill switch (LIVE_EDITOR_DISABLED, Tenant.liveEditorDisabled): the canvas never loads; the classic editor stays available. */
export function CanvasDisabled() {
  return (
    <div role="alert" data-state-id="canvas-disabled" className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-lg border bg-card p-8 text-center">
      <Power className="size-6 text-muted-foreground" aria-hidden="true" />
      <h2 className="font-heading text-base">{t("shell.canvasDisabledTitle")}</h2>
      <p className="text-sm text-muted-foreground">{t("shell.canvasDisabledBody")}</p>
      <Button nativeButton={false} render={<Link href={CLASSIC_EDITOR_HREF} />}>{t("small.classic")}</Button>
    </div>
  );
}

/** Offline (item 4): top-bar chip. */
export function OfflineChip({ detail = false }: { detail?: boolean }) {
  return (
    <div data-state-id="offline" className="flex flex-col gap-1">
      <StatusChip tone="warning" icon={<CloudOff className="size-3.5" aria-hidden="true" />}>{t("offline.chip")}</StatusChip>
      {detail ? <p className="text-xs text-muted-foreground">{t("offline.detail")}</p> : null}
    </div>
  );
}

/** Save error banner (copy #8). */
export function SaveErrorNotice() {
  return (
    <p role="alert" data-state-id="save-error" className="flex items-start gap-2 rounded-md bg-warning/10 p-3 text-sm text-warning-ink">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      {t("save.error")}
    </p>
  );
}

/** Read-only (item 10). */
export function ReadOnlyBadge() {
  return (
    <StatusChip tone="info" icon={<Eye className="size-3.5" aria-hidden="true" />}>{t("shell.readOnly")}</StatusChip>
  );
}

export function ReadOnlyBanner() {
  return (
    <p data-state-id="read-only" className="flex items-center gap-2 border-b bg-primary/10 px-4 py-2 text-sm text-primary-ink">
      <Eye className="size-4 shrink-0" aria-hidden="true" />
      {t("shell.readOnlyBanner")}
    </p>
  );
}

/** Locked region (item 7): hatch + lock chip + tooltip, and the inspector card "Why can't I edit this?". */
export function LockedRegion() {
  return (
    <div data-state-id="locked-region" className="ed-locked relative flex min-h-24 items-center justify-center rounded-md border p-4">
      <Tooltip>
        <TooltipTrigger render={<button type="button" className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={t("locked.title")} />}>
          <LockedChip label={t("locked.title")} />
        </TooltipTrigger>
        <TooltipContent className="max-w-64">{t("locked.tooltip")}</TooltipContent>
      </Tooltip>
    </div>
  );
}

export function LockedCard() {
  return (
    <div data-state-id="locked-card" className="flex flex-col gap-2 rounded-lg border bg-card p-4">
      <p className="flex items-center gap-2 text-sm font-semibold"><Lock className="size-4" aria-hidden="true" />{t("locked.title")}</p>
      <p className="text-sm text-muted-foreground">{t("locked.body")}</p>
      <Button variant="outline" size="sm" className="self-start" nativeButton={false} render={<Link href="/dashboard/products" />}>{t("locked.action")}</Button>
    </div>
  );
}

/** Small screen (item 8, copy #18). `shown` forces it visible for the gallery; the shell uses the lg:hidden form. */
export function SmallScreenNotice({ forceVisible = false }: { forceVisible?: boolean }) {
  return (
    <main data-state-id="small-screen" className={cn("min-h-dvh flex-col items-center justify-center gap-4 bg-background p-6 text-center", forceVisible ? "flex" : "flex lg:hidden")}>
      <h1 className="font-heading text-xl">{t("small.title")}</h1>
      <p className="max-w-sm text-sm text-muted-foreground">{t("small.body")}</p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button nativeButton={false} render={<Link href="/dashboard" />}>{t("small.back")}</Button>
        <Button variant="outline" nativeButton={false} render={<Link href={CLASSIC_EDITOR_HREF} />}>{t("small.classic")}</Button>
      </div>
    </main>
  );
}

/** Empty library / no media / no versions / no search results (item 6): one sentence and one action each. */
export function EmptyStatesList() {
  return (
    <div data-state-id="empty-states" className="grid gap-4 sm:grid-cols-2">
      <EmptyState icon={<ImageOff className="size-5" />} text={t("library.empty")} action={<Button size="sm">{t("library.upload")}</Button>} />
      <EmptyState icon={<History className="size-5" />} text={t("empty.versions")} action={<Button size="sm" variant="outline">{t("publish.cancel")}</Button>} />
      <EmptyState icon={<Search className="size-5" />} text={t("empty.search")} action={<Button size="sm" variant="outline">{t("empty.clear")}</Button>} />
      <EmptyState icon={<Sparkles className="size-5" />} text={t("empty.checks")} />
    </div>
  );
}

/** Field hints: character limit (#19), missing alt (#20), link error, WhatsApp hint. */
export function FieldHints() {
  return (
    <ul data-state-id="field-hints" className="flex flex-col gap-2 text-sm">
      <li className="text-muted-foreground tabular-nums">{t("limit.near", { n: 12 })}</li>
      <li className="text-warning-ink">{t("limit.reached")}</li>
      <li className="flex flex-wrap items-center gap-2 rounded-md bg-warning/10 p-3 text-warning-ink"><AlertTriangle className="size-4 shrink-0" aria-hidden="true" />{t("alt.missing")} <Button size="xs" variant="outline">{t("alt.action")}</Button></li>
      <li role="alert" className="text-destructive">{t("link.invalid")}</li>
      <li className="text-muted-foreground">{t("whatsapp.hint")}</li>
    </ul>
  );
}

export function CoreDeleteRefused() {
  return (
    <p data-state-id="core-delete" className="flex flex-wrap items-center gap-3 rounded-md border bg-card p-3 text-sm">
      {t("delete.coreRefused")}
      <Button size="sm" variant="outline">{t("delete.hide")}</Button>
    </p>
  );
}

export function PublishResults() {
  return (
    <div data-state-id="publish-results" className="flex flex-col gap-3 text-sm">
      <p className="flex flex-wrap items-center gap-3 text-success-ink">{t("publish.success")} <Button size="sm" variant="outline">{t("publish.viewLive")}</Button></p>
      <p role="alert" className="flex flex-wrap items-center gap-3 text-destructive">{t("publish.failed")} <Button size="sm" variant="outline">{t("publish.tryAgain")}</Button></p>
    </div>
  );
}

export function ToastCopies() {
  return (
    <ul data-state-id="toast-copies" className="flex flex-col gap-1 text-sm text-muted-foreground">
      <li>{t("discard.toast")} <span className="font-medium text-foreground">{t("undo.action")}</span></li>
      <li>{t("delete.toast")} <span className="font-medium text-foreground">{t("undo.action")}</span></li>
    </ul>
  );
}
