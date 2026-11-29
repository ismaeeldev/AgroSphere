import type { ReactNode } from "react";

// The app's own toast system (no library). `toast.success / error / info / warning / loading / message / promise / dismiss` keep the shape every
// module already uses ({ id, duration, icon, description, action }). A toast keeps its id, so toast.loading(...) followed by toast.success(..., { id })
// turns THAT toast into the result in place. The visual component is components/ui/AppToaster.tsx.

export type ToastKind = "success" | "error" | "warning" | "info" | "loading";
type Id = string | number;
type Message = ReactNode;

export interface ToastOptions {
  id?: Id;
  duration?: number | null;
  icon?: ReactNode;
  description?: ReactNode;
  action?: { label: string; onClick: () => void };
  [key: string]: unknown;
}

export interface ToastItem {
  id: string;
  kind: ToastKind;
  title: string;
  description?: ReactNode;
  icon?: ReactNode;
  action?: { label: string; onClick: () => void };
  duration: number | null;
  closing: boolean;
  /** Bumped on every update of the same toast, so the view can replay the icon/progress animation. */
  rev: number;
}

const DEFAULT_MS: Record<ToastKind, number | null> = { success: 4000, info: 4500, warning: 5500, error: 6500, loading: null };
const EXIT_MS = 260;
const MAX_VISIBLE = 4;

let items: ToastItem[] = [];
const listeners = new Set<() => void>();
const timers = new Map<string, { handle: ReturnType<typeof setTimeout> | undefined; remaining: number; startedAt: number }>();
let counter = 0;
const nextId = () => `toast-${Date.now().toString(36)}-${(counter++).toString(36)}`;

const emit = () => {
  for (const l of listeners) l();
};
export const subscribeToasts = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const getToasts = () => items;
const EMPTY: ToastItem[] = [];
export const getServerToasts = () => EMPTY;

function clearTimer(id: string) {
  const t = timers.get(id);
  if (t?.handle) clearTimeout(t.handle);
  timers.delete(id);
}
function startTimer(id: string, ms: number) {
  clearTimer(id);
  timers.set(id, { handle: setTimeout(() => dismiss(id), ms), remaining: ms, startedAt: Date.now() });
}
/** Hover / focus pauses the countdown (the progress line pauses with it in CSS); leaving resumes with the time that was left. */
export function pauseToast(id: string) {
  const t = timers.get(id);
  if (!t?.handle) return;
  clearTimeout(t.handle);
  timers.set(id, { handle: undefined, remaining: Math.max(400, t.remaining - (Date.now() - t.startedAt)), startedAt: 0 });
}
export function resumeToast(id: string) {
  const t = timers.get(id);
  if (!t || t.handle) return;
  startTimer(id, t.remaining);
}

function upsert(kind: ToastKind, message: Message, o: ToastOptions = {}): string {
  const id = o.id !== undefined ? String(o.id) : nextId();
  const title = typeof message === "string" || typeof message === "number" ? String(message) : "Notification";
  const description = o.description ?? (typeof message === "string" || typeof message === "number" ? undefined : message);
  const duration = o.duration === undefined ? DEFAULT_MS[kind] : o.duration;
  const existing = items.find((i) => i.id === id && !i.closing);
  const next: ToastItem = {
    id,
    kind,
    title,
    description: description as ReactNode,
    icon: o.icon as ReactNode,
    action: o.action,
    duration,
    closing: false,
    rev: (existing?.rev ?? 0) + 1,
  };
  if (existing) items = items.map((i) => (i.id === id ? next : i));
  else {
    items = [...items.filter((i) => i.id !== id), next];
    const open = items.filter((i) => !i.closing);
    if (open.length > MAX_VISIBLE) dismiss(open[0].id);
  }
  if (duration === null) clearTimer(id);
  else startTimer(id, duration);
  emit();
  return id;
}

export function dismiss(id?: Id): void {
  if (id === undefined) {
    for (const i of items) if (!i.closing) dismiss(i.id);
    return;
  }
  const key = String(id);
  const it = items.find((i) => i.id === key);
  if (!it || it.closing) return;
  clearTimer(key);
  items = items.map((i) => (i.id === key ? { ...i, closing: true } : i));
  emit();
  setTimeout(() => {
    items = items.filter((i) => i.id !== key);
    emit();
  }, EXIT_MS);
}

function resolveText<T>(v: Message | ((x: T) => Message), x: T): string {
  const r = typeof v === "function" ? (v as (x: T) => Message)(x) : v;
  return typeof r === "string" || typeof r === "number" ? String(r) : "Done";
}

function promise<T>(p: Promise<T> | (() => Promise<T>), m: { loading: Message; success: Message | ((d: T) => Message); error: Message | ((e: unknown) => Message) }): Promise<T> {
  const id = upsert("loading", m.loading);
  const run = typeof p === "function" ? p() : p;
  run.then(
    (d) => void upsert("success", resolveText(m.success, d), { id }),
    (e) => void upsert("error", resolveText(m.error, e), { id })
  );
  return run;
}

export const toast = Object.assign((message: Message, o?: ToastOptions) => upsert("info", message, o), {
  success: (m: Message, o?: ToastOptions) => upsert("success", m, o),
  error: (m: Message, o?: ToastOptions) => upsert("error", m, o),
  info: (m: Message, o?: ToastOptions) => upsert("info", m, o),
  warning: (m: Message, o?: ToastOptions) => upsert("warning", m, o),
  message: (m: Message, o?: ToastOptions) => upsert("info", m, o),
  loading: (m: Message, o?: ToastOptions) => upsert("loading", m, o),
  promise,
  dismiss,
});
