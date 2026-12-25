// Reads a request body into memory while enforcing a hard byte cap DURING streaming: Content-Length is
// checked first (cheap early reject), and the stream is cancelled the moment the running total crosses
// the cap, so at most cap + one chunk is ever buffered (never the whole of a huge body).
export class BodyTooLargeError extends Error {
  constructor(readonly limit: number) {
    super("Body too large");
  }
}

export async function readBodyCapped(
  req: { headers: Headers; body: ReadableStream<Uint8Array> | null; bodyUsed?: boolean; arrayBuffer?: () => Promise<ArrayBuffer> },
  maxBytes: number,
): Promise<{ bytes: Uint8Array; bytesRead: number }> {
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > maxBytes) throw new BodyTooLargeError(maxBytes);
  if (!req.body) return { bytes: new Uint8Array(0), bytesRead: 0 };
  // withErrorHandling (capUndeclaredJsonBody) already drained a chunked JSON body (no Content-Length) and replaced arrayBuffer() with the buffered copy: the stream is
  // locked/used, so read the copy (it was capped at the central 1 MB; this route's own, smaller cap is enforced below).
  if ((req.body.locked || req.bodyUsed) && typeof req.arrayBuffer === "function") {
    const buf = new Uint8Array(await req.arrayBuffer());
    if (buf.byteLength > maxBytes) throw new BodyTooLargeError(maxBytes);
    return { bytes: buf, bytesRead: buf.byteLength };
  }
  const reader = req.body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined); // stop the sender; nothing further is read
        throw new BodyTooLargeError(maxBytes);
      }
      parts.push(value);
    }
  } finally {
    reader.releaseLock?.();
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const part of parts) {
    out.set(part, off);
    off += part.byteLength;
  }
  return { bytes: out, bytesRead: total };
}
