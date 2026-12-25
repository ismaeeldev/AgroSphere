// read-only HTTP link crawl (GET only), same-origin, depth-limited
const hosts = process.argv.slice(2);
for (const origin of hosts) {
  const seen = new Map();
  const queue = ["/"];
  const bad = [];
  const mailtoish = new Set();
  while (queue.length && seen.size < 150) {
    const p = queue.shift();
    if (seen.has(p)) continue;
    let res;
    try {
      res = await fetch(origin + p, { redirect: "manual", headers: { accept: "text/html" } });
    } catch (e) {
      bad.push([p, "ERR " + e.message]);
      seen.set(p, 0);
      continue;
    }
    seen.set(p, res.status);
    if (res.status >= 400) bad.push([p, res.status]);
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location") ?? "";
      if (loc.startsWith(origin)) queue.push(loc.slice(origin.length) || "/");
      else if (loc.startsWith("/")) queue.push(loc);
      continue;
    }
    if (!(res.headers.get("content-type") ?? "").includes("html")) continue;
    const html = await res.text();
    for (const m of html.matchAll(/<a\b[^>]*?\shref="([^"]*)"/g)) {
      let h = m[1].replace(/&amp;/g, "&");
      if (h.startsWith("mailto:") || h.startsWith("tel:") || h.startsWith("#") || h.startsWith("javascript:")) {
        if (h.startsWith("javascript:")) bad.push([p, "javascript: href " + h]);
        if (h === "#" ) bad.push([p, 'href="#"']);
        continue;
      }
      if (h.startsWith(origin)) h = h.slice(origin.length) || "/";
      if (!h.startsWith("/") || h.startsWith("//")) continue;
      h = h.split("#")[0];
      if (!h) continue;
      if (/^\/(api|_next|dashboard|super-admin)/.test(h) && !h.startsWith("/dashboard/login")) { if (!seen.has(h)) queue.push(h); continue; }
      queue.push(h);
    }
  }
  console.log(`== ${origin}: crawled ${seen.size}, bad ${bad.length}`);
  for (const b of bad) console.log("  ", b.join("  "));
  const non2 = [...seen].filter(([, s]) => s >= 300 && s < 400).map(([p, s]) => `${s} ${p}`);
  console.log("  redirects:", non2.slice(0, 15).join(" | "));
}
