// Module 17.5: the upload queue. Files upload ONE AT A TIME (17.5 audit: sequential, so the 30 uploads / 10 min route limit and the quota are never raced).
// A transport is injected (fetch in tests, XHR with progress in the browser). A 429 stops the queue and reports `retryAfter` seconds, so the UI can say
// "try again in N seconds" instead of only toasting. Each result is tagged with the block key + field that STARTED the upload (two-phase commit:
// upload resolves to a URL first, only then the replace command is dispatched, to that key, not to the current selection).
export interface UploadTarget { key: string; field: string }
export interface UploadedImage { url: string; width: number | null; height: number | null }
export type UploadFailure = { kind: "rate_limited"; retryAfter: number } | { kind: "quota" } | { kind: "invalid"; message: string } | { kind: "network" };
export type UploadResult = { ok: true; image: UploadedImage } | { ok: false; failure: UploadFailure };
export type Transport = (file: File, onProgress: (fraction: number) => void) => Promise<{ status: number; retryAfter: string | null; body: unknown }>;

export interface QueueItem { id: number; name: string; target: UploadTarget; status: "queued" | "uploading" | "done" | "failed"; progress: number; failure?: UploadFailure; image?: UploadedImage }

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const ACCEPTED_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

export function fetchTransport(fetchImpl: typeof fetch = fetch): Transport {
  return async (file, onProgress) => {
    const form = new FormData();
    form.append("file", file);
    onProgress(0.1);
    const res = await fetchImpl("/api/dashboard/settings/upload-image", { method: "POST", body: form });
    onProgress(1);
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    return { status: res.status, retryAfter: res.headers.get("Retry-After"), body };
  };
}

/** Parses Retry-After (seconds, as the 429 helper sends it). Falls back to the body's retryAfterSeconds, then 30. Always 1..3600. */
export function parseRetryAfter(header: string | null, body: unknown): number {
  const fromHeader = header ? Number.parseInt(header, 10) : NaN;
  const fromBody = typeof body === "object" && body !== null ? Number((body as { retryAfterSeconds?: unknown }).retryAfterSeconds) : NaN;
  const n = Number.isFinite(fromHeader) && fromHeader > 0 ? fromHeader : Number.isFinite(fromBody) && fromBody > 0 ? fromBody : 30;
  return Math.min(3600, Math.max(1, Math.ceil(n)));
}

/** Client-side pre-check (the server re-checks everything). Returns a failure or null. */
export function precheck(file: { type: string; size: number }): UploadFailure | null {
  if (!(ACCEPTED_TYPES as readonly string[]).includes(file.type)) return { kind: "invalid", message: "type" };
  if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) return { kind: "invalid", message: "size" };
  return null;
}

export function classify(r: { status: number; retryAfter: string | null; body: unknown }): UploadResult {
  if (r.status === 429) return { ok: false, failure: { kind: "rate_limited", retryAfter: parseRetryAfter(r.retryAfter, r.body) } };
  if (r.status === 402) return { ok: false, failure: { kind: "quota" } };
  const b = r.body as { url?: unknown; width?: unknown; height?: unknown; error?: { code?: unknown } | string } | null;
  if (r.status >= 200 && r.status < 300 && b && typeof b.url === "string") {
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
    return { ok: true, image: { url: b.url, width: num(b.width), height: num(b.height) } };
  }
  const code = typeof b?.error === "object" && b.error ? String((b.error as { code?: unknown }).code ?? "") : "";
  if (/quota/i.test(code) || /quota/i.test(typeof b?.error === "string" ? b.error : "")) return { ok: false, failure: { kind: "quota" } };
  return { ok: false, failure: { kind: "invalid", message: code || String(r.status) } };
}

export class UploadQueue {
  private items: QueueItem[] = [];
  private running = false;
  private seq = 0;
  private blockedUntil = 0;
  constructor(private transport: Transport, private onChange: (items: readonly QueueItem[]) => void = () => {}, private onResult: (item: QueueItem) => void = () => {}) {}

  snapshot(): readonly QueueItem[] {
    return this.items.map((i) => ({ ...i }));
  }
  /** Adds files for a target (the block that started them). Starts draining if idle. Resolves when the queue is empty. */
  add(files: readonly File[], target: UploadTarget): Promise<void> {
    for (const f of files) {
      const pre = precheck(f);
      const item: QueueItem = { id: ++this.seq, name: f.name, target, status: pre ? "failed" : "queued", progress: 0, failure: pre ?? undefined };
      this.items.push(item);
      if (!pre) this.files.set(item.id, f);
      else this.onResult({ ...item });
    }
    this.onChange(this.snapshot());
    return this.drain();
  }
  private files = new Map<number, File>();

  private async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      for (;;) {
        const next = this.items.find((i) => i.status === "queued");
        if (!next) break;
        next.status = "uploading";
        this.onChange(this.snapshot());
        let result: UploadResult;
        try {
          const r = await this.transport(this.files.get(next.id)!, (p) => {
            next.progress = Math.max(0, Math.min(1, p));
            this.onChange(this.snapshot());
          });
          result = classify(r);
        } catch {
          result = { ok: false, failure: { kind: "network" } };
        }
        this.files.delete(next.id);
        if (result.ok) {
          next.status = "done";
          next.progress = 1;
          next.image = result.image;
        } else {
          next.status = "failed";
          next.failure = result.failure;
          if (result.failure.kind === "rate_limited") {
            // a 429 stops the queue: the rest stay failed with the same wait, nothing is sent until the user retries
            this.blockedUntil = Date.now() + result.failure.retryAfter * 1000;
            for (const i of this.items) if (i.status === "queued") { i.status = "failed"; i.failure = result.failure; this.files.delete(i.id); this.onResult({ ...i }); }
          }
        }
        this.onChange(this.snapshot());
        this.onResult({ ...next });
      }
    } finally {
      this.running = false;
    }
  }
  /** Seconds left before a rate-limited queue may be used again (0 when free). */
  waitSeconds(now = Date.now()): number {
    return Math.max(0, Math.ceil((this.blockedUntil - now) / 1000));
  }
  clearFinished(): void {
    this.items = this.items.filter((i) => i.status === "queued" || i.status === "uploading");
    this.onChange(this.snapshot());
  }
}
