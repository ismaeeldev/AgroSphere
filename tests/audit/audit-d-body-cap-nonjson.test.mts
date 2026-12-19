// D-010: chunked / declared non-JSON bodies (text/plain, urlencoded, no content-type) are capped too; multipart + csp-report keep their own caps.
import assert from "node:assert/strict";
import { assertBodyWithinCap, capUndeclaredJsonBody } from "../../lib/body-limit";

function chunked(size: number, type: string | null, url = "http://x/api/contact") {
  const chunk = new TextEncoder().encode("a".repeat(65536));
  let sent = 0;
  const body = new ReadableStream<Uint8Array>({ pull(c) { if (sent >= size) return c.close(); c.enqueue(chunk); sent += chunk.length; } });
  return new Request(url, { method: "POST", headers: type ? { "content-type": type } : {}, body, duplex: "half" } as RequestInit);
}
for (const t of ["text/plain", "application/x-www-form-urlencoded", null]) {
  await assert.rejects(() => capUndeclaredJsonBody(chunked(2_000_000, t)), (e: { status?: number }) => e.status === 413, `chunked ${t}`);
}
await assert.rejects(() => capUndeclaredJsonBody(chunked(100_000, "text/plain", "http://x/api/customer/login")), (e: { status?: number }) => e.status === 413);
// untouched: multipart (own streaming cap) and csp-report (own 8 KB cap) keep a readable stream
const mp = chunked(100_000, "multipart/form-data; boundary=x");
await capUndeclaredJsonBody(mp);
assert.equal(mp.bodyUsed, false);
const csp = chunked(100_000, "application/csp-report", "http://x/api/csp-report");
await capUndeclaredJsonBody(csp);
assert.equal(csp.bodyUsed, false);
// declared
const decl = (type: string, len: string) => ({ method: "POST", url: "http://x/api/contact", headers: new Headers({ "content-type": type, "content-length": len }) });
assert.throws(() => assertBodyWithinCap(decl("text/plain", "5000000")), (e: { status?: number }) => e.status === 413);
assert.doesNotThrow(() => assertBodyWithinCap(decl("multipart/form-data; boundary=x", "5000000")));
assert.doesNotThrow(() => assertBodyWithinCap(decl("text/plain", "500")));
// small chunked non-JSON body still readable
const small = new Request("http://x/api/contact", { method: "POST", headers: { "content-type": "text/plain" }, body: new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode("hi")); c.close(); } }), duplex: "half" } as RequestInit);
await capUndeclaredJsonBody(small);
assert.equal(await small.text(), "hi");
console.log("audit-d-body-cap-nonjson OK");
