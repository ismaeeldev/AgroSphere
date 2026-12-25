import assert from "node:assert/strict";
import { capUndeclaredJsonBody } from "../../lib/body-limit";

// D-002: chunked (no Content-Length) JSON bodies must obey the 1 MB cap.
function chunked(size: number, url = "http://x/api/contact") {
  const chunk = new TextEncoder().encode("a".repeat(65536));
  let sent = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(c) {
      if (sent >= size) return c.close();
      c.enqueue(chunk);
      sent += chunk.length;
    },
  });
  return new Request(url, { method: "POST", headers: { "content-type": "application/json" }, body, duplex: "half" } as RequestInit);
}
await assert.rejects(() => capUndeclaredJsonBody(chunked(2_000_000)), (e: { status?: number }) => e.status === 413);
await assert.rejects(() => capUndeclaredJsonBody(chunked(100_000, "http://x/api/customer/login")), (e: { status?: number }) => e.status === 413);
const ok = new Request("http://x/api/contact", { method: "POST", headers: { "content-type": "application/json" }, body: new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"a":1}')); c.close(); } }), duplex: "half" } as RequestInit);
await capUndeclaredJsonBody(ok);
assert.deepEqual(await ok.json(), { a: 1 });
console.log("audit-d-body-cap OK");
