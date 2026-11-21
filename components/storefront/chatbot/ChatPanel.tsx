"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronDown, Leaf, RotateCcw, Send, ShieldCheck, Sparkles, User, X } from "lucide-react";
import {
  CHAT_DISCLAIMER_TEXT,
  CHAT_MONTHLY_CAP_MESSAGE,
  DAILY_CAP_MESSAGE,
  LLM_ERROR_MESSAGE,
  MESSAGE_MAX_CHARS,
  SESSION_COOLDOWN_SECONDS,
  THROTTLE_MESSAGE,
} from "@/lib/ai/chat/constants";
import { classifyFailure, readChatStream, utcDayKey } from "./stream-client";
import { FeedbackControls } from "./FeedbackControls";
import type { FeedbackRating } from "@/lib/ai/chat/feedback-shared";
import { cn } from "@/lib/utils";

// Module 11.2 - THE chat panel. One component serves the floating widget (fixed panel) and /chatbot
// (`fullPage`): the prop switches ONLY the container styling. Relocated/adapted from the original
// components/storefront/chatbot/ChatInterface.tsx (same header + avatar + bubble structure), re-wired from a
// mocked local state to the real streaming RAG endpoint, with tokens only (no raw palette classes).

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
type Phase = "loading" | "disclaimer" | "ready";
type Status = "idle" | "typing" | "streaming";

const CAP_STORAGE_KEY = "agrosphere.chat.daily-cap-day";
let msgCounter = 0;
const nextId = () => `m${Date.now().toString(36)}${(msgCounter++).toString(36)}`;

export interface ChatPanelProps {
  fullPage?: boolean;
  assistantName?: string | null;
  /** Widget only: closes the panel. */
  onClose?: () => void;
}

export function ChatPanel({ fullPage = false, assistantName, onClose }: ChatPanelProps) {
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
  const scrollRef = useRef<HTMLDivElement>(null);
  const ackRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const busy = status !== "idle";
  const sendingRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const cooldownEndRef = useRef(0);
  const stickRef = useRef(true);

  // Unmount: cancel any in-flight request/stream reader so no state is set on a dead component.
  useEffect(() => () => abortRef.current?.abort(), []);

  // Daily cap survives reloads for the rest of the local calendar day.
  useEffect(() => {
    try {
      if (localStorage.getItem(CAP_STORAGE_KEY) === utcDayKey()) {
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
      const res = await fetch("/api/chat/session", { cache: "no-store" });
      if (!res.ok) throw new Error("session");
      const data = (await res.json()) as {
        sessionId: string | null;
        acknowledged: boolean;
        messages?: Array<{ id?: string; role: "user" | "assistant"; content: string }>;
        feedback?: Record<string, FeedbackRating>;
      };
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

  async function acknowledge() {
    setAckBusy(true);
    try {
      const res = await fetch("/api/chat/session", { method: "POST" });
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
      const controller = new AbortController();
      abortRef.current = controller;
      setMessages((prev) => {
        const base = isRetry ? prev.filter((m) => m.kind !== "error") : prev;
        return isRetry ? base : [...base, { id: nextId(), role: "user", text }];
      });
      setStatus("typing");
      const assistantId = nextId();
      let started = false;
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
          const body = (await res.json().catch(() => null)) as { error?: string; demo?: boolean; message?: string } | null;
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
              localStorage.setItem(CAP_STORAGE_KEY, utcDayKey());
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
          if (ev.t === "delta") {
            if (!started) {
              started = true;
              setStatus("streaming");
              setMessages((prev) => [...prev, { id: assistantId, role: "assistant", text: ev.v }]);
            } else {
              setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, text: m.text + ev.v } : m)));
            }
          } else if (ev.t === "products") {
            setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, products: ev.v } : m)));
          } else if (ev.t === "sources") {
            setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, sources: ev.v } : m)));
          } else if (ev.t === "done" && ev.messageId) {
            setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, messageId: ev.messageId, rating: null } : m)));
          }
        });
        if (errored || !started || !completed) {
          fail(text);
        } else {
          setStatus("idle");
        }
      } catch {
        if (controller.signal.aborted) return; // unmounted: nothing to update
        fail(text);
      } finally {
        sendingRef.current = false;
        if (abortRef.current === controller) abortRef.current = null;
      }
    },
    [sessionId],
  );

  const inputDisabled = phase !== "ready" || busy || cooldown > 0 || capped;
  const canSend = !inputDisabled && input.trim().length > 0;

  function submit() {
    if (!canSend) return;
    const text = input.trim();
    setInput("");
    void send(text);
  }

  const placeholder = capped ? "Chat is unavailable until tomorrow" : cooldown > 0 ? `Wait ${cooldown}s...` : "Ask a question...";

  return (
    <div
      className={cn(
        "relative flex flex-col overflow-hidden bg-card text-card-foreground",
        fullPage ? "h-dvh w-full" : "h-full w-full",
      )}
    >
      {/* Header */}
      <header className="relative z-20 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-4 md:px-6">
        <div className="flex min-w-0 items-center gap-3">
          {fullPage && (
            <Link
              href="/"
              aria-label="Back to the store"
              className="-ml-2 flex size-11 shrink-0 items-center justify-center rounded-xl text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ArrowLeft className="size-5" aria-hidden="true" />
            </Link>
          )}
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary shadow-sm">
            <Sparkles className="size-5 text-primary-foreground" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            {fullPage ? (
              <h1 className="truncate text-sm font-bold leading-none text-foreground md:text-base">{title}</h1>
            ) : (
              <h2 className="truncate text-sm font-bold leading-none text-foreground md:text-base">{title}</h2>
            )}
            <p className="mt-1 text-xs font-medium text-muted-foreground">Answers from this store&apos;s documents</p>
          </div>
        </div>
        {onClose && !fullPage && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close chat"
            className="-mr-2 flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        )}
      </header>

      {/* Messages */}
      <div
        ref={scrollRef}
        role="log"
        aria-live="polite"
        aria-relevant="additions text"
        aria-busy={busy}
        aria-label="Conversation"
        onScroll={(e) => {
          const el = e.currentTarget;
          stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        className="relative z-10 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-5 md:px-6"
      >
        {phase === "loading" && <PanelSkeleton />}
        {phase === "ready" && messages.length === 0 && !busy && (
          <p className="mx-auto max-w-xs pt-6 text-center text-sm text-muted-foreground">
            Ask about products, crops or how to use them. I only answer from this store&apos;s documents.
          </p>
        )}
        {messages.map((m, i) => (
          <Bubble
            key={m.id}
            msg={m}
            streaming={status === "streaming" && i === messages.length - 1 && m.role === "assistant" && !m.kind}
            onRetry={m.retryText ? () => void send(m.retryText!, true) : undefined}
            retryDisabled={busy}
          />
        ))}
        {status === "typing" && (
          <div className="flex justify-start">
            <div className="flex gap-2.5">
              <Avatar />
              <div className="rounded-2xl rounded-tl-none border border-border bg-muted">
                <div className="flex gap-1 p-3">
                  <span className="h-2 w-2 rounded-full bg-muted-foreground animate-pulse motion-reduce:animate-none [animation-delay:0ms]" />
                  <span className="h-2 w-2 rounded-full bg-muted-foreground animate-pulse motion-reduce:animate-none [animation-delay:150ms]" />
                  <span className="h-2 w-2 rounded-full bg-muted-foreground animate-pulse motion-reduce:animate-none [animation-delay:300ms]" />
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Daily cap banner (tenant-wide, harder stop) */}
      {capped && (
        <div role="alert" className="relative z-20 mx-4 mb-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-foreground md:mx-6">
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
      <div className="relative z-20 shrink-0 border-t border-border bg-card px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 md:px-5">
        <div className="relative">
          <textarea
            ref={inputRef}
            rows={1}
            value={input}
            maxLength={MESSAGE_MAX_CHARS}
            disabled={inputDisabled}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            placeholder={placeholder}
            aria-label="Your message"
            className="block h-12 max-h-12 min-h-12 w-full resize-none rounded-full border border-input bg-background py-3 pl-4 pr-14 text-base text-foreground outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-60 md:text-sm"
          />
          <button
            type="button"
            onClick={submit}
            disabled={!canSend}
            aria-label="Send message"
            className="absolute right-1 top-1 flex size-11 items-center justify-center rounded-full bg-primary text-primary-foreground outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50"
          >
            <Send className="size-4" aria-hidden="true" />
          </button>
        </div>
        <p className="mt-2 text-center text-xs leading-tight text-muted-foreground">AI can make mistakes. Verify important info.</p>
      </div>

      {/* Disclaimer overlay: full-panel, first open of a new session; input stays disabled until acknowledged. */}
      {phase === "disclaimer" && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="chat-disclaimer-title"
          aria-describedby="chat-disclaimer-body"
          className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 bg-card px-6 text-center"
        >
          <div className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary-ink">
            <ShieldCheck className="size-6" aria-hidden="true" />
          </div>
          <h3 id="chat-disclaimer-title" className="text-lg font-semibold text-foreground">
            Before you start
          </h3>
          <p id="chat-disclaimer-body" className="max-w-sm text-sm leading-relaxed text-muted-foreground">
            {CHAT_DISCLAIMER_TEXT}.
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
            className="min-h-11 rounded-full bg-primary px-8 text-sm font-semibold text-primary-foreground outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-60"
          >
            {loadFailed ? "Try again" : "I Understand"}
          </button>
        </div>
      )}
    </div>
  );
}

function Avatar() {
  return (
    <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-card shadow-sm">
      <Leaf className="size-4 text-secondary" aria-hidden="true" />
    </div>
  );
}

function PanelSkeleton() {
  return (
    <div className="space-y-4" aria-hidden="true">
      <div className="flex gap-2.5">
        <div className="size-8 shrink-0 rounded-lg bg-muted motion-safe:animate-pulse" />
        <div className="h-16 w-4/5 rounded-2xl rounded-tl-none bg-muted motion-safe:animate-pulse" />
      </div>
      <div className="flex justify-end">
        <div className="h-10 w-1/2 rounded-2xl rounded-tr-none bg-muted motion-safe:animate-pulse" />
      </div>
      <div className="flex gap-2.5">
        <div className="size-8 shrink-0 rounded-lg bg-muted motion-safe:animate-pulse" />
        <div className="h-20 w-3/4 rounded-2xl rounded-tl-none bg-muted motion-safe:animate-pulse" />
      </div>
    </div>
  );
}

function Bubble({
  msg,
  streaming,
  onRetry,
  retryDisabled,
}: {
  msg: Msg;
  streaming: boolean;
  onRetry?: () => void;
  retryDisabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const isUser = msg.role === "user";
  return (
    <div className={cn("flex", isUser ? "justify-end" : "justify-start")}>
      <div className={cn("flex max-w-[88%] gap-2.5", isUser ? "flex-row-reverse" : "flex-row")}>
        {isUser ? (
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary shadow-sm">
            <User className="size-4 text-primary-foreground" aria-hidden="true" />
          </div>
        ) : (
          <Avatar />
        )}
        <div className="min-w-0 space-y-1">
          <div
            className={cn(
              "whitespace-pre-wrap break-words rounded-2xl p-3.5 text-sm leading-relaxed shadow-sm",
              isUser && "rounded-tr-none bg-primary text-primary-foreground",
              !isUser && !msg.kind && "rounded-tl-none border border-border bg-card text-foreground",
              msg.kind === "notice" && "rounded-tl-none border border-warning/40 bg-warning/10 text-foreground",
              msg.kind === "error" && "rounded-tl-none border border-destructive/30 bg-destructive/10 text-foreground",
            )}
          >
            {msg.text}
            {streaming && <span className="ml-0.5 inline-block h-4 w-[2px] animate-pulse bg-foreground align-middle motion-reduce:animate-none" />}
          </div>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              disabled={retryDisabled}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              <RotateCcw className="size-4" aria-hidden="true" />
              Retry
            </button>
          )}
          {!isUser && msg.products && msg.products.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-muted-foreground">Products mentioned:</span>
              {msg.products.map((p) => (
                <Link key={p.productId} href={`/products/${p.productId}`} className="inline-flex min-h-11 items-center rounded-full border px-3 font-medium text-primary-ink outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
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
