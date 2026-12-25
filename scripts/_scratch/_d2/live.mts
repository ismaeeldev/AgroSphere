/* eslint-disable @typescript-eslint/no-explicit-any -- dev QA script */
// D2 live round on a throwaway demo-clone tenant (d2x). Usage: npx tsx --env-file=.env.local scripts/_scratch/_d2/live.mts create|run|purge
const { prisma } = await import("../../../lib/prisma");
const { withTenantContext } = await import("../../../lib/auth-db");
const { provisionDemoTenant, deleteThrowawayDemoTenant } = await import("../../../lib/demo/provision");
const SUB = "d2x";
const BASE = `http://${SUB}.localhost:3300`;
const mode = process.argv[2];
const res: string[] = [];
const rec = (ok: boolean, name: string, ev = "") => { res.push(`${ok ? "PASS" : "FAIL"} ${name} | ${ev}`); console.log(res[res.length - 1]); };
try {
  if (mode === "create") {
    const { tenantId } = await provisionDemoTenant({ subdomain: SUB, trigger: "test" });
    console.log("created", tenantId);
  } else if (mode === "purge") {
    await deleteThrowawayDemoTenant(SUB).catch((e: any) => console.error("cleanup failed", String(e).slice(0, 200)));
    console.log("leftover d2x tenants:", await prisma.tenant.count({ where: { subdomain: SUB } }));
  } else if (mode === "run") {
    const t = await prisma.tenant.findUniqueOrThrow({ where: { subdomain: SUB }, select: { id: true } });
    const tenantId = t.id;
    let n = 40;
    const call = async (path: string, o: { method?: string; body?: unknown; cookie?: string } = {}) => {
      n++;
      const r = await fetch(BASE + path, { method: o.method ?? "GET", redirect: "manual", headers: { "content-type": "application/json", origin: BASE, "x-forwarded-for": `10.8.${n}.${n}`, ...(o.cookie ? { cookie: o.cookie } : {}) }, body: o.body === undefined ? undefined : JSON.stringify(o.body) });
      const text = await r.text();
      const sc = r.headers.getSetCookie?.() ?? [];
      return { status: r.status, text, sc, loc: r.headers.get("location") };
    };
    // the running build predates the D-007 schema fix: give the throwaway tenant's products tenant-owned (https) image URLs so PATCH validates
    const imgUrl = `https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME}/image/upload/v1/agrosphere/${tenantId}/products/x.png`;
    await withTenantContext(tenantId, (tx) => tx.product.updateMany({ where: { tenantId }, data: { images: [imgUrl] } }));
    const login = await call("/api/auth/credentials-login", { method: "POST", body: { email: "demo@agrosphere.com", password: "AgroDemo2026!" } });
    const cookie = login.sc.map((c) => c.split(";")[0]).join("; ");
    rec(login.status === 200 && !!cookie, "owner login", `${login.status} ${login.text.slice(0, 120)} cookies=${login.sc.length}`);
    const product = await withTenantContext(tenantId, (tx) => tx.product.findFirst({ where: { tenantId, isActive: true, archivedAt: null }, orderBy: { id: "asc" } }));
    if (!product) throw new Error("no product");
    const pid = product.id;
    const patch = (over: Record<string, unknown>) => call(`/api/dashboard/products/${pid}`, { method: "PATCH", cookie, body: { name: product.name, description: product.description.split(/s+/).length >= 20 ? product.description : product.description + " " + "extra words to make the description long enough for validation to pass cleanly now ok yes".repeat(1), categoryId: product.categoryId, price: Number(product.price), currency: product.currency, images: product.images, stock: product.stock, lowStockThreshold: product.lowStockThreshold, sku: product.sku, roleTag: product.roleTag, regulatoryClass: product.regulatoryClass, approvedLabelUrl: product.approvedLabelUrl, requiresApplicatorCredential: product.requiresApplicatorCredential, isActive: product.isActive, ...over } });
    const page = () => call(`/products/${pid}`);
    const list = () => call(`/products?q=${encodeURIComponent(product.name.split(" ")[0])}`);
    const home = () => call("/");
    const sitemap = () => call("/sitemap.xml");
    // price change
    const newPrice = 777.77;
    const p1 = await patch({ price: newPrice });
    rec(p1.status === 200, "PATCH price", `${p1.status} ${p1.text.slice(0, 100)}`);
    const pg = await page();
    rec(/777[.,]77/.test(pg.text.replace(/<!-- -->/g, "")), "product page shows new price immediately", `status=${pg.status}`);
    const ls = await list();
    rec(/777[.,]77/.test(ls.text.replace(/<!-- -->/g, "")), "catalog search shows new price", `status=${ls.status}`);
    // rename with unicode/emoji/RTL/markup
    const weird = "نظام \u{1F33E} <b>Zed</b> & \"q\" </script>";
    const p2 = await patch({ name: weird, price: Number(product.price) });
    rec(p2.status === 200, "PATCH weird name", `${p2.status} ${p2.text.slice(0, 100)}`);
    const pg2 = await page();
    const html2 = pg2.text;
    rec(html2.includes("نظام") && html2.includes("\u{1F33E}"), "unicode/emoji/RTL name rendered", "");
    rec(!html2.includes("<b>Zed</b>"), "markup in name escaped (no raw <b>)", "");
    rec((html2.match(/<\/script>/g) ?? []).length === (pg.text.match(/<\/script>/g) ?? []).length, "name </script> does not add script terminators", `${(html2.match(/<\/script>/g) ?? []).length} vs ${(pg.text.match(/<\/script>/g) ?? []).length}`);
    rec(/<title>[^<]*<\/title>/.test(html2) && !/<title>[^<]*<b>/.test(html2), "title escaped", "");
    // unpublish
    const p3 = await patch({ name: product.name, isActive: false });
    rec(p3.status === 200, "PATCH unpublish", `${p3.status} ${p3.text.slice(0, 100)}`);
    const pg3 = await page();
    rec(pg3.status === 404, "unpublished product page 404", `status=${pg3.status}`);
    const sm = await sitemap();
    rec(!sm.text.includes(pid), "unpublished product absent from sitemap", "");
    const hm = await home();
    rec(!hm.text.includes(`/products/${pid}`), "unpublished product absent from home", "");
    const ls3 = await list();
    rec(!ls3.text.includes(`/products/${pid}`), "unpublished product absent from catalog search", "");
    const bundles = await call("/bundles");
    rec(!bundles.text.includes(`/products/${pid}`), "unpublished product absent from bundles page", `status=${bundles.status}`);
    // stock restock reflection
    const p4 = await patch({ isActive: true });
    rec(p4.status === 200, "PATCH republish", `${p4.status}`);
    const pg4 = await page();
    rec(pg4.status === 200, "republished page back", `status=${pg4.status}`);
    // owner-session crawl of dashboard (GET only)
    const seen = new Set<string>();
    const bad: string[] = [];
    const queue = ["/dashboard"];
    while (queue.length && seen.size < 60) {
      const p = queue.shift()!;
      if (seen.has(p)) continue;
      seen.add(p);
      const r = await call(p, { cookie });
      if (r.status >= 400) bad.push(`${r.status} ${p}`);
      if (r.status >= 300 && r.status < 400) continue;
      for (const m of r.text.matchAll(/href="(\/dashboard[^"#]*)"/g)) {
        const h = m[1].replace(/&amp;/g, "&");
        if (/logout|signout|export|download/i.test(h)) continue;
        if (!seen.has(h)) queue.push(h);
      }
    }
    rec(bad.length === 0, `owner dashboard crawl (${seen.size} pages)`, bad.join(" ; "));
  } else console.log("usage: create|run|purge");
} finally {
  await prisma.$disconnect();
}
