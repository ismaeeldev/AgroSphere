// DEV-ONLY (audit C): tiny HTTP client against the running production build (tenant host via Host header).
import http from "node:http";
export const PORT = 3300;
export const PW = "AgroDemo2026!";
export type R = { status: number; headers: http.IncomingHttpHeaders; text: string; json: any };
export function req(sub: string, method: string, path: string, opts: { cookie?: string; body?: unknown; raw?: string; ctype?: string } = {}): Promise<R> {
  return new Promise((res, rej) => {
    const host = `${sub}.localhost:${PORT}`;
    const data = opts.raw ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined);
    const h: Record<string, string> = { host, origin: `http://${host}` };
    if (opts.cookie) h.cookie = opts.cookie;
    if (data !== undefined) { h["content-type"] = opts.ctype ?? "application/json"; h["content-length"] = String(Buffer.byteLength(data)); }
    const r = http.request({ host: "127.0.0.1", port: PORT, method, path, headers: h, timeout: 240000 }, (rs) => {
      const ch: Buffer[] = []; rs.on("data", (c) => ch.push(c));
      rs.on("end", () => { const text = Buffer.concat(ch).toString("utf8"); let json: any = null; try { json = JSON.parse(text); } catch {} res({ status: rs.statusCode ?? 0, headers: rs.headers, text, json }); });
    });
    r.on("error", rej); r.on("timeout", () => r.destroy(new Error("timeout")));
    if (data !== undefined) r.write(data); r.end();
  });
}
export async function login(sub: string, email: string, password = PW): Promise<string | null> {
  const r = await req(sub, "POST", "/api/auth/credentials-login", { body: { email, password } });
  const sc = ([] as string[]).concat(r.headers["set-cookie"] ?? []);
  if (r.status !== 200) { console.log("login fail", sub, email, r.status, r.text.slice(0, 120)); return null; }
  return sc.map((c) => c.split(";")[0]).join("; ");
}
