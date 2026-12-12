// D3 authenticated link crawl (GET only). Usage: node crawl2.mjs <origin> <role> <startPath,...> [maxPages]   env D3_COOKIE="a=b; c=d"
// Flags: status>=400, redirect to a login page when signed in (role mismatch / expired), links that do not match the role,
// javascript:/href="#", logout-like links are never followed (they would kill the session).
const [origin, role, starts = "/", max = "250"] = process.argv.slice(2);
const cookie = process.env.D3_COOKIE ?? "";
const FORBID = { customer: /^\/(dashboard|super-admin)(\/|$)/, owner: /^\/super-admin(\/|$)/, superadmin: /^\/dashboard(\/|$)/ }[role] ?? /^$/;
const SKIP = /logout|signout|sign-out|delete-account|\/api\//i;
const seen = new Map(), queue = [], bad = [], cross = [], from = new Map(), notes = [];
for (const s of starts.split(",")) queue.push(s);
let lastReq = 0;
while (queue.length && seen.size < Number(max)) {
  const p = queue.shift();
  if (seen.has(p)) continue;
  let res;
  const wait = 150 - (Date.now() - lastReq); if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastReq = Date.now();
  try { res = await fetch(origin + p, { redirect: "manual", headers: { accept: "text/html", cookie, "x-forwarded-for": "10.61." + (Math.floor(Math.random() * 250)) + ".1" } }); }
  catch (e) { bad.push([p, "ERR " + e.message, from.get(p)]); seen.set(p, 0); continue; }
  seen.set(p, res.status);
  if (res.status >= 400) { bad.push([p, res.status, from.get(p)]); continue; }
  if (res.status >= 300) {
    const loc = res.headers.get("location") ?? "";
    let l = loc.startsWith(origin) ? loc.slice(origin.length) || "/" : loc;
    if (/\/(login|signup)(\?|$)/.test(l) && !/login|signup/.test(p)) notes.push(`${p} -> ${l} (redirect to login while signed in)`);
    if (l.startsWith("/") && !seen.has(l.split("#")[0])) { from.set(l.split("#")[0], p); queue.push(l.split("#")[0]); }
    continue;
  }
  if (!(res.headers.get("content-type") ?? "").includes("html")) continue;
  const html = await res.text();
  if (/<title>[^<]*(404|not found)[^<]*<\/title>/i.test(html) && res.status === 200) notes.push(`${p} 200 but renders a not-found title (streamed 404)`);
  for (const m of html.matchAll(/<a\b[^>]*?\shref="([^"]*)"/g)) {
    let h = m[1].replace(/&amp;/g, "&");
    if (h === "#") { bad.push([p, 'href="#"']); continue; }
    if (h.startsWith("javascript:")) { bad.push([p, "javascript: href"]); continue; }
    if (/^(mailto:|tel:|#|data:)/.test(h)) continue;
    if (h.startsWith(origin)) h = h.slice(origin.length) || "/";
    if (!h.startsWith("/") || h.startsWith("//")) continue;
    h = h.split("#")[0]; if (!h) continue;
    if (SKIP.test(h)) continue;
    if (FORBID.test(h)) cross.push([p, h]);
    if (!seen.has(h) && !from.has(h)) { from.set(h, p); queue.push(h); }
  }
}
console.log(`== ${role} ${origin}: crawled ${seen.size} pages, bad ${bad.length}, role-mismatch links ${cross.length}, notes ${notes.length}`);
for (const b of bad) console.log("  BAD", b.join("  "));
for (const c of cross.slice(0, 20)) console.log("  ROLE-MISMATCH link", c.join(" -> "));
for (const n of notes.slice(0, 30)) console.log("  NOTE", n);
const dist = {}; for (const s of seen.values()) dist[s] = (dist[s] ?? 0) + 1; console.log("  status dist", JSON.stringify(dist));
