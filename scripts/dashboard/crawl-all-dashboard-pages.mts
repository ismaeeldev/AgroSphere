import nextEnv from "@next/env";
const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

import { chromium } from "playwright";
import * as H from "../../tests/helpers/audit-a.mts";
import { createTenantSession } from "../../lib/auth/tenant-credentials";
import { withTenantContext } from "../../lib/auth-db";

const ALL_ROUTES = [
  "/dashboard",
  "/dashboard/products",
  "/dashboard/products/new",
  "/dashboard/products/import",
  "/dashboard/categories",
  "/dashboard/orders",
  "/dashboard/orders/new",
  "/dashboard/orders/returns",
  "/dashboard/orders/export",
  "/dashboard/customers",
  "/dashboard/customers/export",
  "/dashboard/discounts",
  "/dashboard/bundles",
  "/dashboard/bundles/new",
  "/dashboard/finance",
  "/dashboard/invoices",
  "/dashboard/billing",
  "/dashboard/ai/diagnosis",
  "/dashboard/ai/diagnosis-log",
  "/dashboard/ai/diagnosis-rules",
  "/dashboard/ai/documents",
  "/dashboard/ai/chat-logs",
  "/dashboard/ai/settings",
  "/dashboard/dosage-calculator",
  "/dashboard/dosage-calculator/crops",
  "/dashboard/dosage-calculator/products",
  "/dashboard/dosage-calculator/severity",
  "/dashboard/settings",
  "/dashboard/settings/appearance",
  "/dashboard/settings/branding",
  "/dashboard/settings/content",
  "/dashboard/settings/pages",
  "/dashboard/settings/seo",
  "/dashboard/settings/support",
  "/dashboard/staff",
  "/dashboard/staff/invite",
  "/dashboard/account",
  "/dashboard/audit",
  "/dashboard/support",
  "/dashboard/support-inbox",
  "/dashboard/setup",
];

async function main() {
  console.log("== Initiating Complete Dashboard Route Audit ==");
  const A = await H.seedTenant("business", [15, 29.99, 4], [20, 80, 50]);
  console.log("Seeded Tenant:", A.sub, A.T);

  const ver = async (id: string) =>
    (await withTenantContext(A.T, (tx) =>
      tx.user.findUniqueOrThrow({ where: { id }, select: { sessionVersion: true } })
    )).sessionVersion;

  const sOwner = await createTenantSession(A.owner, await ver(A.owner), ["tenant_owner"]);
  const cookieVal = sOwner.sessionToken;
  const host = `${A.sub}.localhost:3000`;

  const browser = await chromium.launch({ headless: true });
  const viewports = [
    { name: "desktop", width: 1440, height: 900 },
    { name: "mobile", width: 390, height: 844 }
  ];

  const report: any[] = [];

  for (const vp of viewports) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
    });

    await context.addCookies([
      { name: "agrosphere.tenant-session-token", value: cookieVal, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" },
      { name: "agrosphere.tenant-session-token", value: cookieVal, domain: `.${A.sub}.localhost`, path: "/", httpOnly: true, sameSite: "Lax" },
      { name: "dash-theme", value: "dark", domain: "localhost", path: "/" },
      { name: "dash-theme", value: "dark", domain: `.${A.sub}.localhost`, path: "/" }
    ]);

    const page = await context.newPage();

    for (const r of ALL_ROUTES) {
      const url = `http://${host}${r}`;
      try {
        const resp = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20000 });
        await page.waitForTimeout(400);

        const metrics = await page.evaluate(() => {
          const doc = document.documentElement;
          const body = document.body;
          const docHScroll = doc.scrollWidth > window.innerWidth;
          const bodyHScroll = body.scrollWidth > window.innerWidth;

          const overflows: string[] = [];
          document.querySelectorAll("*").forEach((el) => {
            if (el === doc || el === body || el.tagName === "SCRIPT" || el.tagName === "STYLE") return;
            const b = el.getBoundingClientRect();
            if (b.right > window.innerWidth + 2 && b.width > 0 && b.height > 0) {
              const tag = el.tagName.toLowerCase();
              const cls = typeof el.className === "string" ? el.className.split(" ")[0] : "";
              overflows.push(`${tag}.${cls} (R:${Math.round(b.right)} > W:${window.innerWidth})`);
            }
          });

          return {
            status: document.title,
            docHScroll,
            bodyHScroll,
            overflowCount: overflows.length,
            sampleOverflows: overflows.slice(0, 3)
          };
        });

        report.push({
          route: r,
          viewport: vp.name,
          httpStatus: resp?.status(),
          metrics
        });
        console.log(`[PASS] ${vp.name} ${r} - HTTP ${resp?.status()} - Overflows: ${metrics.overflowCount}`);
      } catch (err: any) {
        console.log(`[ERR] ${vp.name} ${r} - ${err.message}`);
        report.push({
          route: r,
          viewport: vp.name,
          error: err.message
        });
      }
    }

    await context.close();
  }

  await browser.close();
  console.log("== AUDIT FINISHED ==");
  const failing = report.filter(x => x.error || x.metrics?.docHScroll || x.metrics?.overflowCount > 0);
  console.log(`Total Routes Checked: ${report.length}. Issues detected: ${failing.length}`);
  if (failing.length > 0) {
    console.log("ISSUES:", JSON.stringify(failing, null, 2));
  }
}

main().catch(console.error);
