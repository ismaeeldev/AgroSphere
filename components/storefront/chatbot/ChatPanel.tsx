"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowDown, ArrowLeft, ArrowUpRight, ChevronDown, Eraser, LogIn, RotateCcw, Send, ShieldCheck, Sparkles, Square, X } from "lucide-react";
import { AgroSphereIcon } from "@/components/brand/AgroSphereLogo";
import { ESCALATION_RE, stripCitationMarkers } from "@/lib/ai/chat/display-text";
import {
  chatDisclaimerText,
  CHAT_MONTHLY_CAP_MESSAGE,
  DAILY_CAP_MESSAGE,
  LLM_ERROR_MESSAGE,
  MESSAGE_MAX_CHARS,
  SESSION_COOLDOWN_SECONDS,
  THROTTLE_MESSAGE,
} from "@/lib/ai/chat/constants";
import { classifyFailure, readChatStream, isCapBlockFresh } from "./stream-client";
import { FeedbackControls } from "./FeedbackControls";
import type { FeedbackRating } from "@/lib/ai/chat/feedback-shared";
import { cn } from "@/lib/utils";

// Module 11.2 - THE chat panel. One component serves the floating widget (fixed panel) and /chatbot
// (`fullPage`): the prop switches ONLY the container styling. Re-wired from a mocked local state to the real
// streaming RAG endpoint, with tokens only (no raw palette classes).
//
// Steadiness (the panel must never feel stuck or jumpy):
//  - streamed text is flushed at most once per animation frame (no re-render per token);
//  - auto-follow only while the reader is at the bottom, with a "Latest" pill when they have scrolled up;
//  - the composer grows with the text (up to 5 lines) and the log keeps its bottom anchor while it does;
//  - a Stop button ends a reply the reader no longer wants; a reply that never starts times out into the normal Retry state.

interface Source {
  documentId: string;
  name: string;
}
interface Msg {
  id: string;
  role: "user" | "assistant";
  text: string;
  /** "notice" = rate-limit bubble, "error" = vendor failure (with Retry). */
  kind?: "notice" | "error";
  sources?: Source[];
  products?: Array<{ productId: string; name: string }>;
  retryText?: string;
  /** RAG-2: the saved assistant ChatMessage id (feedback target) and the visitor's existing vote. */
  messageId?: string;
  rating?: FeedbackRating | null;
}
type Phase = "loading" | "disclaimer" | "ready" | "signin";
type Status = "idle" | "typing" | "streaming";
/** Demo store only: the assistant needs a signed-in customer and gives each account a small number of free messages. */
interface DemoState {
  signedIn: boolean;
  used: number | null;
  limit: number;
}
const DEMO_DEFAULT_LIMIT = 10;

/** Sign-in / sign-up address that brings the visitor straight back to this page, with the chat open if it was the popup. */
function authHref(base: "/login" | "/signup"): string {
  if (typeof window === "undefined") return base;
  const u = new URL(window.location.href);
  if (u.pathname !== "/chatbot") u.searchParams.set("openChat", "true");
  return `${base}?returnTo=${encodeURIComponent(u.pathname + u.search)}`;
}

const CAP_STORAGE_KEY = "agrosphere.chat.daily-cap-day";
/** A reply that has not produced a single event after this long is treated as failed (shows Retry) instead of spinning forever. */
const FIRST_RESPONSE_TIMEOUT_MS = 60_000;
/** Starter questions for an empty conversation. Plain questions a farmer might ask; tapping one sends it like a typed message. */
const STARTERS = ["Which product suits my crop?", "How do I work out the dose?", "Can I mix two products?"] as const;
/** Session calls (load, acknowledge, clear) give up after this long, so the panel can never sit on a skeleton or a spinner forever. */
const SESSION_TIMEOUT_MS = 15_000;
let msgCounter = 0;
const nextId = () => `m${Date.now().toString(36)}${(msgCounter++).toString(36)}`;

/** fetch that aborts after `ms` (rejects like any network failure, which every caller already handles). */
async function fetchWithTimeout(input: string, init: RequestInit = {}, ms = SESSION_TIMEOUT_MS): Promise<Response> {
  const c = new AbortController();
  const t = window.setTimeout(() => c.abort(), ms);
  try {
    return await fetch(input, { ...init, signal: c.signal });
  } finally {
    window.clearTimeout(t);
  }
}

// Browser connectivity, so the panel can say "offline" instead of silently failing, and recover by itself when the connection returns.
function subscribeOnline(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

export interface ChatPanelProps {
  fullPage?: boolean;
  assistantName?: string | null;
  /** F-2704: the store's name, so the disclaimer names the store. */
  storeName?: string | null;
  /** Widget only: closes the panel. */
  onClose?: () => void;
}

export function ChatPanel({ fullPage = false, assistantName, storeName, onClose }: ChatPanelProps) {
  const title = assistantName?.trim() || "AI crop assistant";
  const [phase, setPhase] = useState<Phase>("loading");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [status, setStatus] = useState<Status>("idle");
  const [input, setInput] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [capped, setCapped] = useState(false);
  // Module 15.4: demo-tenant cap copy (distinct from the upgrade-framed real-tenant one).
  const [capDemo, setCapDemo] = useState(false);
  const [ackBusy, setAckBusy] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [showLatest, setShowLatest] = useState(false);
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
  // A slow first reply must never look frozen: after a few seconds say what is happening, and after a while say it is slower than usual.
  const [waitNote, setWaitNote] = useState<string | null>(null);
  const [demo, setDemo] = useState<DemoState | null>(null);
  const demoLimit = demo?.limit ?? DEMO_DEFAULT_LIMIT;
  const demoLeft = demo?.signedIn && demo.used !== null ? Math.max(0, demoLimit - demo.used) : null;
  const demoExhausted = demoLeft === 0;
  const scrollRef = useRef<HTMLDivElement>(null);
  const ackRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const busy = status !== "idle";
  const sendingRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const stopRef = useRef(false);
  const timedOutRef = useRef(false);
  const cooldownEndRef = useRef(0);
  const stickRef = useRef(true);

  // Unmount: cancel any in-flight request/stream reader so no state is set on a dead component.
  useEffect(() => () => abortRef.current?.abort(), []);

  // Daily cap survives reloads for the rest of the local calendar day.
  useEffect(() => {
    try {
      // F-2717: remembered for minutes only, never the whole day: the owner may raise the limit or switch keys, and the server decides on the next send.
      if (isCapBlockFresh(localStorage.getItem(CAP_STORAGE_KEY))) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- reads external browser storage after mount (SSR-safe)
        setCapped(true);
        setCapDemo(localStorage.getItem(CAP_STORAGE_KEY + ".demo") === "1");
      }
    } catch {
      /* storage unavailable */
    }
  }, []);

  const loadSession = useCallback(async () => {
    setLoadFailed(false);
    setPhase("loading");
    try {
      const res = await fetchWithTimeout("/api/chat/session", { cache: "no-store" });
      if (!res.ok) throw new Error("session");
      const data = (await res.json()) as {
        sessionId: string | null;
        acknowledged: boolean;
        messages?: Array<{ id?: string; role: "user" | "assistant"; content: string }>;
        feedback?: Record<string, FeedbackRating>;
        demo?: DemoState;
      };
      setDemo(data.demo ?? null);
      if (data.demo && !data.demo.signedIn) {
        // Demo store, not signed in: nothing is created for an anonymous visitor; show the sign-in card instead of the disclaimer.
        setPhase("signin");
        return;
      }
      if (data.acknowledged && data.sessionId) {
        setSessionId(data.sessionId);
        setMessages(
          (data.messages ?? []).map((m) => ({
            id: nextId(),
            role: m.role,
            text: m.content,
            ...(m.role === "assistant" && m.id ? { messageId: m.id, rating: data.feedback?.[m.id] ?? null } : {}),
          })),
        );
        setPhase("ready");
      } else {
        setPhase("disclaimer");
      }
    } catch {
      setLoadFailed(true);
      setPhase("disclaimer");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch of the visitor's session state
    void loadSession();
  }, [loadSession]);

  useEffect(() => {
    if (phase === "disclaimer" && !loadFailed) ackRef.current?.focus();
  }, [phase, loadFailed]);

  // The connection came back while the first load had failed: try again by itself instead of waiting for a tap.
  // Only on the offline -> online TRANSITION (never merely because a load failed while online, which would retry in a tight loop on a server that keeps failing).
  const wasOnline = useRef(online);
  useEffect(() => {
    const cameBack = online && !wasOnline.current;
    wasOnline.current = online;
    if (cameBack && loadFailed && phase === "disclaimer" && !ackBusy) void loadSession();
  }, [online, loadFailed, phase, ackBusy, loadSession]);

  useEffect(() => {
    if (status !== "typing") return;
    const t1 = window.setTimeout(() => setWaitNote("Searching this store's documents..."), 6000);
    const t2 = window.setTimeout(() => setWaitNote("Taking longer than usual. You can keep waiting, or press Stop."), 20000);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      setWaitNote(null);
    };
  }, [status]);

  // Cooldown countdown (per-session throttle): fixed 30 s, re-enables itself at zero.
  // Deadline-based so a throttled background tab (timers clamp to >= 1 s) cannot stretch the cooldown.
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => {
      setCooldown(Math.max(0, Math.ceil((cooldownEndRef.current - Date.now()) / 1000)));
    }, 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  useEffect(() => {
    if (cooldown === 0 && status === "idle" && phase === "ready" && !capped) inputRef.current?.focus({ preventScroll: true });
  }, [cooldown, status, phase, capped]);

  // Stick to the bottom only while the reader is already near it; scrolling up to re-read pauses auto-follow.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [messages, status, phase]);

  // Keep the bottom anchor when the log's own height changes (the composer grows, the panel resizes, the on-screen keyboard opens).
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (stickRef.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The composer grows with the text (up to ~5 lines), then scrolls inside itself.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [input]);

  async function acknowledge() {
    setAckBusy(true);
    try {
      const res = await fetchWithTimeout("/api/chat/session", { method: "POST" });
      if (res.status === 401) {
        // The demo sign-in lapsed between loading the panel and tapping "I Understand".
        setDemo((d) => ({ signedIn: false, used: null, limit: d?.limit ?? DEMO_DEFAULT_LIMIT }));
        setPhase("signin");
        return;
      }
      if (!res.ok) throw new Error("ack");
      const data = (await res.json()) as { sessionId: string };
      setSessionId(data.sessionId);
      setPhase("ready");
    } catch {
      setLoadFailed(true);
    } finally {
      setAckBusy(false);
    }
  }

  const send = useCallback(
    async (text: string, isRetry = false) => {
      if (!sessionId || sendingRef.current) return;
      sendingRef.current = true;
      stickRef.current = true;
      stopRef.current = false;
      timedOutRef.current = false;
      const controller = new AbortController();
      abortRef.current = controller;
      setMessages((prev) => {
        const base = isRetry ? prev.filter((m) => m.kind !== "error") : prev;
        return isRetry ? base : [...base, { id: nextId(), role: "user", text }];
      });
      setStatus("typing");
      const assistantId = nextId();
      let started = false;
      // Streamed text is buffered and flushed at most once per animation frame, so a fast stream never re-renders the whole log per token.
      let pending = "";
      let raf = 0;
      const flush = () => {
        raf = 0;
        if (!pending) return;
        const chunk = pending;
        pending = "";
        setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, text: m.text + chunk } : m)));
      };
      const flushNow = () => {
        if (raf) cancelAnimationFrame(raf);
        flush();
      };
      // A reply that never starts must not leave the panel spinning forever.
      let watchdog = window.setTimeout(() => {
        timedOutRef.current = true;
        controller.abort();
      }, FIRST_RESPONSE_TIMEOUT_MS);
      const stopWatchdog = () => {
        if (watchdog) window.clearTimeout(watchdog);
        watchdog = 0;
      };
      const fail = (retryText: string) => {
        setMessages((prev) => [
          ...prev.filter((m) => m.id !== assistantId),
          { id: nextId(), role: "assistant", kind: "error", text: LLM_ERROR_MESSAGE, retryText },
        ]);
        setStatus("idle");
      };
      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId, message: text }),
          signal: controller.signal,
        });
        if (!res.ok || !res.body) {
          stopWatchdog();
          const body = (await res.json().catch(() => null)) as { error?: string; demo?: boolean; message?: string; used?: number; limit?: number } | null;
          if (body?.error === "sign_in_required" || body?.error === "demo_credit_exhausted") {
            // Demo store rules (nothing was processed): take our optimistic bubble back out.
            setMessages((prev) => prev.filter((m, i) => !(i === prev.length - 1 && m.role === "user" && m.text === text)));
            if (body.error === "sign_in_required") {
              setInput(text);
              setDemo((d) => ({ signedIn: false, used: null, limit: d?.limit ?? DEMO_DEFAULT_LIMIT }));
              setPhase("signin");
            } else {
              const limit = typeof body.limit === "number" ? body.limit : DEMO_DEFAULT_LIMIT;
              setDemo({ signedIn: true, used: typeof body.used === "number" ? body.used : limit, limit });
            }
            setStatus("idle");
            return;
          }
          const kind = classifyFailure(res.status, body);
          if (kind === "throttled") {
            // Not processed: drop our optimistic bubble, hand the text back, show the inline notice + cooldown.
            setMessages((prev) => [
              ...prev.filter((m, i) => !(i === prev.length - 1 && m.role === "user" && m.text === text)),
              { id: nextId(), role: "assistant", kind: "notice", text: THROTTLE_MESSAGE },
            ]);
            setInput(text);
            cooldownEndRef.current = Date.now() + SESSION_COOLDOWN_SECONDS * 1000;
            setCooldown(SESSION_COOLDOWN_SECONDS);
            setStatus("idle");
          } else if (kind === "daily_cap") {
            setMessages((prev) => prev.filter((m, i) => !(i === prev.length - 1 && m.role === "user" && m.text === text)));
            try {
              localStorage.setItem(CAP_STORAGE_KEY, String(Date.now()));
            } catch {
              /* ignore */
            }
            setCapDemo(body?.demo === true);
            try {
              if (body?.demo === true) localStorage.setItem(CAP_STORAGE_KEY + ".demo", "1");
            } catch {
              /* ignore */
            }
            setCapped(true);
            setStatus("idle");
          } else if (kind === "monthly_cap") {
            // V-001: show the server's plain explanation as an inline notice (never the generic "something went wrong" + Retry).
            setMessages((prev) => [
              ...prev.filter((m, i) => !(i === prev.length - 1 && m.role === "user" && m.text === text)),
              { id: nextId(), role: "assistant", kind: "notice", text: body?.message || CHAT_MONTHLY_CAP_MESSAGE },
            ]);
            setInput(text);
            setStatus("idle");
          } else if (kind === "disclaimer") {
            setMessages((prev) => prev.filter((m, i) => !(i === prev.length - 1 && m.role === "user" && m.text === text)));
            setInput(text);
            setStatus("idle");
            setPhase("disclaimer");
          } else {
            fail(text);
          }
          return;
        }

        const { completed, errored } = await readChatStream(res.body.getReader(), (ev) => {
          stopWatchdog();
          if (ev.t === "done") {
            // Demo store: the final event carries how many of the free messages this account has used (only after an answer was delivered).
            const d = ev as unknown as { demoUsed?: unknown; demoLimit?: unknown };
            if (typeof d.demoUsed === "number" && Number.isFinite(d.demoUsed)) {
              const used = d.demoUsed;
              const limit = typeof d.demoLimit === "number" && Number.isFinite(d.demoLimit) ? d.demoLimit : DEMO_DEFAULT_LIMIT;
              setDemo({ signedIn: true, used, limit });
            }
          }
          if (ev.t === "delta") {
            if (!started) {
              started = true;
              setStatus("streaming");
              setMessages((prev) => [...prev, { id: assistantId, role: "assistant", text: ev.v }]);
            } else {
              pending += ev.v;
              if (!raf) raf = requestAnimationFrame(flush);
            }
          } else if (ev.t === "products") {
            flushNow();
            setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, products: ev.v } : m)));
          } else if (ev.t === "sources") {
            flushNow();
            setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, sources: ev.v } : m)));
          } else if (ev.t === "done" && ev.messageId) {
            flushNow();
            setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, messageId: ev.messageId, rating: null } : m)));
          }
        });
        flushNow();
        if (errored || !started || !completed) {
          fail(text);
        } else {
          setStatus("idle");
        }
      } catch {
        flushNow();
        if (controller.signal.aborted) {
          if (stopRef.current) {
            // The reader pressed Stop: keep whatever arrived and hand the composer back.
            setStatus("idle");
            return;
          }
          if (timedOutRef.current) {
            fail(text);
            return;
          }
          return; // unmounted: nothing to update
        }
        fail(text);
      } finally {
        stopWatchdog();
        sendingRef.current = false;
        if (abortRef.current === controller) abortRef.current = null;
      }
    },
    [sessionId],
  );

  function stop() {
    if (!abortRef.current) return;
    stopRef.current = true;
    abortRef.current.abort();
  }

  const inputDisabled = phase !== "ready" || busy || cooldown > 0 || capped || !online || demoExhausted;
  const canSend = !inputDisabled && input.trim().length > 0;

  function submit() {
    if (!canSend) return;
    const text = input.trim();
    setInput("");
    void send(text);
  }

  function sendStarter(text: string) {
    if (inputDisabled) return;
    setInput("");
    void send(text);
  }

  function jumpToLatest() {
    const el = scrollRef.current;
    if (!el) return;
    stickRef.current = true;
    setShowLatest(false);
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }

  const placeholder = capped ? "Chat is unavailable right now" : demoExhausted ? "Demo messages used" : !online ? "You're offline" : cooldown > 0 ? `Wait ${cooldown}s...` : "Ask a question...";
  const marketingHref = process.env.NEXT_PUBLIC_MARKETING_URL ? `${process.env.NEXT_PUBLIC_MARKETING_URL}/get-started` : "/get-started";
  const nearLimit = input.length >= MESSAGE_MAX_CHARS * 0.8;
  const column = fullPage ? "mx-auto w-full max-w-3xl" : "";

  return (
    <div className={cn("relative flex flex-col overflow-hidden bg-card text-card-foreground", fullPage ? "h-dvh w-full" : "h-full w-full")}>
      {/* Header */}
      <header className="relative z-20 shrink-0 border-b border-border/70 bg-card">
        <div className={cn("flex h-16 items-center justify-between gap-3 px-4 md:px-5", column)}>
          <div className="flex min-w-0 items-center gap-3">
            {fullPage && (
              <Link
                href="/"
                aria-label="Back to the store"
                className="-ml-2 flex size-11 shrink-0 items-center justify-center rounded-xl text-muted-foreground outline-none transition-colors duration-150 hover:bg-muted/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
              >
                <ArrowLeft className="size-5" aria-hidden="true" />
              </Link>
            )}
            <AgroSphereIcon size={36} className="rounded-full" />
            <div className="min-w-0">
              {fullPage ? (
                <h1 className="truncate text-[15px] font-semibold leading-tight tracking-tight text-foreground">{title}</h1>
              ) : (
                <h2 className="truncate text-[15px] font-semibold leading-tight tracking-tight text-foreground">{title}</h2>
              )}
              <p className="mt-0.5 truncate text-xs text-muted-foreground">Answers from this store&apos;s documents</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {/* F-2775: clear this visitor's conversation (shared devices). */}
            {messages.length > 0 && !busy && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    const res = await fetchWithTimeout("/api/chat/session", { method: "DELETE" });
                    if (res.ok) setMessages([]);
                  } catch {
                    /* keep the transcript on a network failure */
                  }
                }}
                aria-label="Clear conversation"
                title="Clear conversation"
                className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full px-3 text-xs font-medium text-muted-foreground outline-none transition-colors duration-150 hover:bg-muted/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
              >
                <Eraser className="size-4" aria-hidden="true" />
                {fullPage && <span className="ml-1.5">Clear conversation</span>}
              </button>
            )}
            {onClose && !fullPage && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close chat"
                className="-mr-2 flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors duration-150 hover:bg-muted/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring active:scale-95 motion-reduce:transition-none"
              >
                <X className="size-5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* F-2722: the streaming log stays silent; the finished reply is announced once by the status line below. */}
      <p role="status" aria-live="polite" className="sr-only">
        {busy ? "" : ([...messages].reverse().find((m) => m.role === "assistant")?.text ?? "")}
      </p>

      {/* Messages */}
      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollRef}
          role="log"
          aria-live="off"
          aria-relevant="additions text"
          aria-busy={busy}
          aria-label="Conversation"
          onScroll={(e) => {
            const el = e.currentTarget;
            const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
            stickRef.current = atBottom;
            setShowLatest(!atBottom);
          }}
          className="relative z-10 h-full overflow-y-auto overscroll-contain px-4 py-5 [scrollbar-gutter:stable] md:px-5"
        >
          <div className={column}>
            {phase === "loading" && <PanelSkeleton />}
            {phase === "ready" && messages.length === 0 && !busy && (
              <div className={cn("pt-4 animate-in fade-in-0 slide-in-from-bottom-3 duration-500 motion-reduce:animate-none", fullPage && "flex min-h-[55vh] flex-col justify-center pb-10 pt-0")}>
                <span aria-hidden="true" className="mb-4 flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary-ink ring-1 ring-primary/20 [&>svg]:size-6"><Sparkles /></span>
                <p className={cn("font-extrabold leading-snug tracking-tight text-foreground", fullPage ? "text-3xl md:text-4xl" : "text-xl")}>How can I help with your crops?</p>
                <p className={cn("mt-1.5 leading-relaxed text-muted-foreground", fullPage ? "max-w-xl text-base" : "text-sm")}>
                  Ask about products, crops or how to use them. I only answer from this store&apos;s documents.
                </p>
                <ul className={cn("mt-5 space-y-2", fullPage && "md:mt-7 md:grid md:grid-cols-3 md:gap-3 md:space-y-0")}>
                  {STARTERS.map((q, qi) => (
                    <li key={q} className="min-w-0 animate-in fade-in-0 slide-in-from-bottom-2 duration-500 [animation-fill-mode:backwards] motion-reduce:animate-none" style={{ animationDelay: `${120 + qi * 80}ms` }}>
                      <button
                        type="button"
                        onClick={() => sendStarter(q)}
                        disabled={inputDisabled}
                        className={cn(
                          "group flex min-h-11 w-full items-center justify-between gap-3 rounded-2xl border border-border/80 bg-background px-4 py-2.5 text-left text-sm font-medium text-foreground shadow-sm outline-none transition-[translate,box-shadow,border-color,background-color] duration-300 hover:-translate-y-0.5 hover:border-primary/40 hover:bg-primary/5 hover:shadow-md active:scale-[0.99] motion-reduce:hover:translate-y-0 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 motion-reduce:transition-none",
                          fullPage && "md:h-full md:min-h-20 md:items-start",
                        )}
                      >
                        <span>{q}</span>
                        <ArrowUpRight className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-primary-ink" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {messages.map((m, i) => {
              const prev = messages[i - 1];
              const sameSender = !!prev && prev.role === m.role && prev.kind === m.kind;
              return (
                <Bubble
                  key={m.id}
                  msg={m}
                  first={i === 0}
                  grouped={sameSender}
                  streaming={status === "streaming" && i === messages.length - 1 && m.role === "assistant" && !m.kind}
                  onRetry={m.retryText ? () => void send(m.retryText!, true) : undefined}
                  retryDisabled={busy}
                />
              );
            })}
            {status === "typing" && (
              <div className={cn("flex items-end gap-2", messages.length > 0 && "mt-4")}>
                <div className="w-7 shrink-0">
                  <Avatar />
                </div>
                <div className="flex items-center gap-2.5 rounded-2xl rounded-bl-md bg-muted/70 px-4 py-3.5">
                  <span className="flex gap-1.5" aria-hidden="true">
                    <span className="chat-dot size-1.5 rounded-full bg-muted-foreground" />
                    <span className="chat-dot size-1.5 rounded-full bg-muted-foreground" style={{ animationDelay: "160ms" }} />
                    <span className="chat-dot size-1.5 rounded-full bg-muted-foreground" style={{ animationDelay: "320ms" }} />
                  </span>
                  {waitNote && (
                    <span role="status" className="text-xs leading-snug text-muted-foreground">
                      {waitNote}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
        {showLatest && messages.length > 0 && (
          <button
            type="button"
            onClick={jumpToLatest}
            className="absolute bottom-3 left-1/2 z-20 inline-flex min-h-9 -translate-x-1/2 items-center gap-1.5 rounded-full border border-border/80 bg-card px-3.5 text-xs font-medium text-foreground shadow-md outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowDown className="size-3.5" aria-hidden="true" />
            Latest
          </button>
        )}
      </div>

      {/* Offline: said plainly, sending is paused, and it clears itself when the connection returns. */}
      {!online && (
        <div role="status" className={cn("relative z-20 mx-4 mb-2 rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-2.5 text-sm text-foreground md:mx-5", fullPage && "mx-auto w-[calc(100%-2rem)] max-w-3xl")}>
          You&apos;re offline. You can keep reading; sending works again as soon as you&apos;re back online.
        </div>
      )}

      {/* Demo store: the account's free messages are used up. Calm and plain; the conversation stays readable. */}
      {demoExhausted && (
        <div role="status" className={cn("relative z-20 mx-4 mb-2 rounded-2xl border border-border/80 bg-muted/50 p-4 md:mx-5", fullPage && "mx-auto w-[calc(100%-2rem)] max-w-3xl")}>
          <p className="text-sm font-semibold text-foreground">Demo messages used</p>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            You have used all {demoLimit} free demo messages for this account. Demo accounts reset daily, so you can try again after the next reset.
          </p>
          <a
            href={marketingHref}
            className="mt-3 inline-flex min-h-11 items-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground outline-none transition-[background-color,transform] duration-150 hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:scale-[0.98] motion-reduce:transition-none"
          >
            Get your own store
          </a>
        </div>
      )}

      {/* Daily cap banner (tenant-wide, harder stop) */}
      {capped && (
        <div role="alert" className={cn("relative z-20 mx-4 mb-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-foreground md:mx-5", fullPage && "mx-auto w-[calc(100%-2rem)] max-w-3xl")}>
          {capDemo ? (
            <>
              This demo has reached today&apos;s AI usage limit - check back tomorrow, or{" "}
              <a className="underline underline-offset-4" href={process.env.NEXT_PUBLIC_MARKETING_URL ? `${process.env.NEXT_PUBLIC_MARKETING_URL}/get-started` : "/get-started"}>sign up</a>{" "}
              to get your own unlimited exploration.
            </>
          ) : (
            DAILY_CAP_MESSAGE
          )}
        </div>
      )}

      {/* Input */}
      <div className="relative z-20 shrink-0 bg-card px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 md:px-4">
        <div className={column}>
          <div className="flex items-end gap-2 rounded-3xl border border-input/80 bg-background py-1.5 pl-4 pr-1.5 transition-colors duration-150 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30 motion-reduce:transition-none">
            <textarea
              ref={inputRef}
              rows={1}
              value={input}
              maxLength={MESSAGE_MAX_CHARS}
              disabled={inputDisabled}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  submit();
                }
              }}
              placeholder={placeholder}
              aria-label="Your message"
              className="block max-h-[8.25rem] min-h-11 w-full min-w-0 flex-1 resize-none bg-transparent py-[0.7rem] text-base leading-[1.35rem] text-foreground outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-60 md:text-sm md:leading-[1.35rem]"
            />
            {busy ? (
              <button
                type="button"
                onClick={stop}
                aria-label="Stop response"
                className="flex size-11 shrink-0 items-center justify-center rounded-full border border-border/80 bg-card text-foreground outline-none transition-colors duration-150 hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring active:scale-95 motion-reduce:transition-none"
              >
                <Square className="size-3.5 fill-current" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={submit}
                disabled={!canSend}
                aria-label="Send message"
                className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground outline-none transition-[background-color,opacity,transform] duration-150 hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:scale-95 disabled:opacity-40 motion-reduce:transition-none"
              >
                <Send className="size-[1.05rem]" aria-hidden="true" />
              </button>
            )}
          </div>
          <div className="mt-1.5 flex min-h-4 items-center justify-between gap-3 px-2 text-[11px] leading-none text-muted-foreground">
            <span>AI can make mistakes. Verify important info.</span>
            <span className="flex items-center gap-3">
              {demoLeft !== null && !demoExhausted && (
                <span className={cn("tabular-nums", demoLeft <= 3 && "font-semibold text-foreground")} role="status">
                  {demoLeft} of {demoLimit} demo messages left
                </span>
              )}
              {nearLimit && (
                <span className="tabular-nums" aria-live="polite">
                  {input.length}/{MESSAGE_MAX_CHARS}
                </span>
              )}
            </span>
          </div>
        </div>
      </div>

      {/* Demo store, visitor not signed in: the assistant is for signed-in customers. Sits below the header so Close / Back still work. */}
      {phase === "signin" && (
        <div role="region" aria-labelledby="chat-signin-title" className="absolute inset-x-0 bottom-0 top-16 z-30 flex flex-col items-center justify-center gap-4 bg-card px-6 text-center">
          <div className="flex size-14 items-center justify-center rounded-full bg-primary/10 text-primary-ink">
            <LogIn className="size-6" aria-hidden="true" />
          </div>
          <h3 id="chat-signin-title" className="text-lg font-semibold tracking-tight text-foreground">
            Sign in to try the assistant
          </h3>
          <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">
            On this demo store the assistant is for signed-in customers. Each account gets {demoLimit} free demo messages.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <a
              href={authHref("/login")}
              onClick={(e) => {
                e.preventDefault();
                window.location.assign(authHref("/login"));
              }}
              className="inline-flex min-h-11 items-center rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground outline-none transition-[background-color,transform] duration-150 hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:scale-[0.98] motion-reduce:transition-none"
            >
              Sign in
            </a>
            <a
              href={authHref("/signup")}
              onClick={(e) => {
                e.preventDefault();
                window.location.assign(authHref("/signup"));
              }}
              className="inline-flex min-h-11 items-center rounded-full border border-border/80 bg-background px-6 text-sm font-semibold text-foreground outline-none transition-colors duration-150 hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
            >
              Create an account
            </a>
          </div>
        </div>
      )}

      {/* Disclaimer overlay: full-panel, first open of a new session; input stays disabled until acknowledged. */}
      {phase === "disclaimer" && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="chat-disclaimer-title"
          aria-describedby="chat-disclaimer-body"
          className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 bg-card px-6 text-center"
        >
          <div className="flex size-14 items-center justify-center rounded-full bg-primary/10 text-primary-ink">
            <ShieldCheck className="size-7" aria-hidden="true" />
          </div>
          <h3 id="chat-disclaimer-title" className="text-lg font-semibold tracking-tight text-foreground">
            {loadFailed ? "Can't connect right now" : "Before you start"}
          </h3>
          <p id="chat-disclaimer-body" className="max-w-sm text-sm leading-relaxed text-muted-foreground">
            {loadFailed ? (online ? "The assistant didn't answer in time." : "You're offline. It will reconnect when you're back online.") : `${chatDisclaimerText(storeName, assistantName)}.`}
          </p>
          {loadFailed && (
            <p role="alert" className="text-sm text-destructive">
              Could not reach the assistant. Please try again.
            </p>
          )}
          <button
            ref={ackRef}
            type="button"
            onClick={loadFailed ? () => void loadSession() : () => void acknowledge()}
            disabled={ackBusy}
            className="min-h-11 rounded-full bg-primary px-8 text-sm font-semibold text-primary-foreground outline-none transition-[background-color,transform] duration-150 hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:scale-[0.98] disabled:opacity-60 motion-reduce:transition-none"
          >
            {loadFailed ? "Try again" : "I Understand"}
          </button>
        </div>
      )}
    </div>
  );
}

/** The assistant's small brand mark beside its replies. */
function Avatar() {
  return <AgroSphereIcon size={28} className="rounded-full" />;
}

function PanelSkeleton() {
  return (
    <div className="space-y-4" aria-hidden="true">
      <div className="flex items-end gap-2">
        <div className="size-7 shrink-0 rounded-full bg-muted motion-safe:animate-pulse" />
        <div className="h-16 w-4/5 rounded-2xl rounded-bl-md bg-muted motion-safe:animate-pulse" />
      </div>
      <div className="flex justify-end">
        <div className="h-10 w-1/2 rounded-2xl rounded-br-md bg-muted motion-safe:animate-pulse" />
      </div>
      <div className="flex items-end gap-2">
        <div className="size-7 shrink-0 rounded-full bg-muted motion-safe:animate-pulse" />
        <div className="h-20 w-3/4 rounded-2xl rounded-bl-md bg-muted motion-safe:animate-pulse" />
      </div>
    </div>
  );
}

function Bubble({
  msg,
  first,
  grouped,
  streaming,
  onRetry,
  retryDisabled,
}: {
  msg: Msg;
  first: boolean;
  /** Same sender as the message above: tighter spacing, and the assistant mark is not repeated. */
  grouped: boolean;
  streaming: boolean;
  onRetry?: () => void;
  retryDisabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const isUser = msg.role === "user";
  return (
    <div className={cn("chat-msg-in flex", isUser ? "justify-end" : "justify-start", !first && (grouped ? "mt-1.5" : "mt-4"))}>
      <div className={cn("flex min-w-0 gap-2", isUser ? "max-w-[85%] flex-row-reverse" : "max-w-[92%] flex-row")}>
        {!isUser && <div className="w-7 shrink-0 self-start pt-0.5">{!grouped && <Avatar />}</div>}
        <div className="min-w-0 space-y-1.5">
          <div
            className={cn(
              "whitespace-pre-wrap break-words rounded-2xl px-4 py-2.5 text-sm leading-relaxed",
              isUser && "rounded-br-md bg-primary text-primary-foreground shadow-sm shadow-primary/20",
              !isUser && !msg.kind && "rounded-bl-md border border-border/50 bg-muted/60 text-foreground",
              msg.kind === "notice" && "rounded-bl-md border border-warning/30 bg-warning/10 text-foreground",
              msg.kind === "error" && "rounded-bl-md border border-destructive/30 bg-destructive/10 text-foreground",
            )}
          >
            {isUser ? msg.text : stripCitationMarkers(msg.text)}
            {streaming && <span className="ml-0.5 inline-block h-4 w-[2px] animate-pulse bg-foreground align-middle motion-reduce:animate-none" />}
          </div>
          {/* F-2715: the answer tells the farmer to contact a field officer; give a route to one. */}
          {!isUser && !msg.kind && !streaming && ESCALATION_RE.test(msg.text) && (
            <Link
              href="/nearby-help"
              className="inline-flex min-h-11 items-center rounded-full border border-border/80 bg-background px-3.5 text-sm font-medium text-primary-ink outline-none transition-colors duration-150 hover:border-primary/50 hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
            >
              Find a field officer near you
            </Link>
          )}
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              disabled={retryDisabled}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border/70 bg-background px-3.5 text-xs font-semibold text-foreground outline-none transition-[background-color,border-color,transform] duration-150 hover:border-primary/40 hover:bg-muted/60 active:scale-95 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 motion-reduce:transition-none"
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              Retry
            </button>
          )}
          {!isUser && msg.products && msg.products.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-muted-foreground">Products mentioned:</span>
              {msg.products.map((p) => (
                <Link key={p.productId} href={`/products/${p.productId}`} className="inline-flex min-h-11 items-center rounded-full border border-border/80 bg-background px-3.5 font-medium text-primary-ink outline-none transition-colors duration-150 hover:border-primary/50 hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none">
                  {p.name}
                </Link>
              ))}
            </div>
          )}
          {!isUser && !msg.kind && msg.messageId && !streaming && <FeedbackControls messageId={msg.messageId} initial={msg.rating ?? null} />}
          {!isUser && msg.sources && msg.sources.length > 0 && (
            <div className="text-xs text-muted-foreground">
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen((o) => !o)}
                className="-ml-1 inline-flex min-h-11 items-center gap-1 rounded-md px-1 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                Sources ({msg.sources.length})
                <ChevronDown className={cn("size-3.5 transition-transform motion-reduce:transition-none", open && "rotate-180")} aria-hidden="true" />
              </button>
              {open && (
                <ul className="mb-2 list-disc space-y-0.5 pl-5">
                  {msg.sources.map((s) => (
                    <li key={s.documentId} className="break-words">
                      {s.name}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
