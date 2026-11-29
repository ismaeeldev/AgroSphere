// Pure helpers for the chat client (unit-testable without React or a browser).

export type ClientChatEvent =
  | { t: "delta"; v: string }
  | { t: "sources"; v: Array<{ documentId: string; name: string }> }
  | { t: "products"; v: Array<{ productId: string; name: string }> }
  | { t: "done"; messageId?: string; demoUsed?: number; demoLimit?: number }
  | { t: "error"; code: string; message: string };

/** Splits a streamed NDJSON text buffer into complete events and the unfinished remainder. */
export function parseNdjson(buffer: string): { events: ClientChatEvent[]; rest: string } {
  const lines = buffer.split("\n");
  const rest = lines.pop() ?? "";
  const events: ClientChatEvent[] = [];
  for (const line of lines) {
    const ev = parseLine(line);
    if (ev) events.push(ev);
  }
  return { events, rest };
}

/** Parses the final unterminated line left in the buffer when the stream closes (defensive). */
export function flushNdjson(rest: string): ClientChatEvent[] {
  const ev = parseLine(rest);
  return ev ? [ev] : [];
}

function parseLine(line: string): ClientChatEvent | null {
  if (!line.trim()) return null;
  try {
    const ev = JSON.parse(line) as Record<string, unknown> | null;
    if (!ev || typeof ev !== "object" || typeof ev.t !== "string") return null;
    if (ev.t === "delta") return typeof ev.v === "string" && ev.v.length > 0 ? { t: "delta", v: ev.v } : null;
    if (ev.t === "sources") {
      if (!Array.isArray(ev.v)) return null;
      const v = (ev.v as unknown[]).filter(
        (s): s is { documentId: string; name: string } =>
          !!s &&
          typeof (s as { documentId?: unknown }).documentId === "string" &&
          typeof (s as { name?: unknown }).name === "string",
      );
      return { t: "sources", v };
    }
    if (ev.t === "products") {
      if (!Array.isArray(ev.v)) return null;
      const v = (ev.v as unknown[]).filter(
        (s): s is { productId: string; name: string } =>
          !!s && typeof (s as { productId?: unknown }).productId === "string" && typeof (s as { name?: unknown }).name === "string",
      );
      return { t: "products", v };
    }
    if (ev.t === "done") {
      const done: Extract<ClientChatEvent, { t: "done" }> = { t: "done" };
      if (typeof ev.messageId === "string" && /^[A-Za-z0-9_-]{8,40}$/.test(ev.messageId)) done.messageId = ev.messageId;
      // Demo store only: credits used after this turn and the cap.
      if (typeof ev.demoUsed === "number" && Number.isFinite(ev.demoUsed) && typeof ev.demoLimit === "number" && Number.isFinite(ev.demoLimit)) {
        done.demoUsed = ev.demoUsed;
        done.demoLimit = ev.demoLimit;
      }
      return done;
    }
    if (ev.t === "error") return { t: "error", code: String(ev.code ?? "llm_error"), message: String(ev.message ?? "") };
    return null;
  } catch {
    return null; // a malformed line is skipped, never fatal
  }
}

export type FailureKind = "throttled" | "daily_cap" | "monthly_cap" | "disclaimer" | "llm_error";

/** Maps a non-2xx chat response to exactly one UI state - the two rate limits are never conflated. */
export function classifyFailure(status: number, body: { error?: string } | null): FailureKind {
  if (body?.error === "session_throttled") return "throttled";
  if (body?.error === "daily_cap") return "daily_cap";
  // Audit C-008 / V-001: the plan's monthly allowance is used up (429 monthly_cap). Not a transient failure: no Retry button.
  if (body?.error === "monthly_cap") return "monthly_cap";
  if (body?.error === "disclaimer_required" || status === 409) return "disclaimer";
  return "llm_error";
}

/** Local calendar day key used to keep the input disabled for the rest of the day after a daily-cap response. */
export function localDayKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** F-2717: how long the browser remembers a "daily limit reached" answer. Short on purpose; the server is the authority. */
export const CAP_BLOCK_MS = 10 * 60 * 1000;
export function isCapBlockFresh(stored: string | null, now = Date.now()): boolean {
  const t = Number(stored);
  return stored !== null && Number.isFinite(t) && t > 0 && now - t >= 0 && now - t < CAP_BLOCK_MS;
}

/** UTC calendar day key: the tenant daily AI cap resets at UTC midnight, so the client-side lock must too. */
export function utcDayKey(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

/**
 * Drives a response-body reader to completion, decoding UTF-8 across chunk boundaries and invoking onEvent for
 * every well-formed event in order. Resolves { completed } = a `done` event was seen; { errored } = an `error`
 * event was seen. A stream that closes with neither is a truncated answer (caller treats it as a failure).
 */
export async function readChatStream(
  reader: { read(): Promise<{ done: boolean; value?: Uint8Array }> },
  onEvent: (ev: ClientChatEvent) => void,
): Promise<{ completed: boolean; errored: boolean }> {
  const decoder = new TextDecoder();
  let buf = "";
  let completed = false;
  let errored = false;
  const handle = (events: ClientChatEvent[]) => {
    for (const ev of events) {
      if (ev.t === "done") completed = true;
      else if (ev.t === "error") errored = true;
      onEvent(ev);
    }
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    if (!value) continue;
    buf += decoder.decode(value, { stream: true });
    const parsed = parseNdjson(buf);
    buf = parsed.rest;
    handle(parsed.events);
  }
  buf += decoder.decode();
  handle(flushNdjson(buf));
  return { completed, errored };
}
