// DEV-ONLY audit helper (Audit B): HTTP client against the prod build on :3300 with tenant host + customer session cookie.
import { randomUUID } from "node:crypto";
export const PORT = 3300;
export const hostOf = (sub: string) => `${sub}.localhost:${PORT}`;
export class Client {
  cookies = new Map<string, string>();
  xff = `10.${Math.floor(Math.random()*250)}.${Math.floor(Math.random()*250)}.${Math.floor(Math.random()*250)}`;
  constructor(public sub: string) {}
  async req(method: string, path: string, body?: unknown, headers: Record<string, string> = {}, opts: { origin?: boolean; raw?: string } = {}) {
    const h: Record<string, string> = { "x-forwarded-for": this.xff, ...headers };
    if (opts.origin !== false) h.origin = `http://${hostOf(this.sub)}`;
    if (body !== undefined) h["content-type"] = "application/json";
    if (this.cookies.size) h.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await fetch(`http://${hostOf(this.sub)}${path}`, { method, headers: h, body: opts.raw ?? (body !== undefined ? JSON.stringify(body) : undefined), redirect: "manual" });
    for (const sc of res.headers.getSetCookie?.() ?? []) { const [kv] = sc.split(";"); const i = kv.indexOf("="); this.cookies.set(kv.slice(0, i), kv.slice(i + 1)); }
    const text = await res.text();
    let json: any = null; try { json = JSON.parse(text); } catch {}
    return { status: res.status, json, text, headers: res.headers };
  }
  login = async (email: string, password: string) => (await this.req("POST", "/api/customer/login", { email, password })).status;
}
export const ADDR = { fullName: "Test Farmer", phone: "+254 700 000 000", line1: "1 Farm Rd", city: "Nairobi", country: "Kenya" };
export const idem = () => randomUUID();
export const results: { id: string; ok: boolean; note: string }[] = [];
export function check(id: string, ok: boolean, note = "") { results.push({ id, ok, note }); console.log(ok ? "PASS" : "FAIL", id, note); }
