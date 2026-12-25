import nextEnv from "@next/env";
const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

import { chromium } from "playwright";
import * as H from "../../tests/helpers/audit-a.mts";
import { createTenantSession } from "../../lib/auth/tenant-credentials";
import { withTenantContext } from "../../lib/auth-db";

async function main() {
  console.log("Seeding test tenant...");
  const A = await H.seedTenant("business", [10, 19.99, 4], [10, 50, 50]);
  console.log("TENANT_CREATED:", A.sub, A.T);

  const ver = async (id: string) =>
    (await withTenantContext(A.T, (tx) =>
      tx.user.findUniqueOrThrow({ where: { id }, select: { sessionVersion: true } })
    )).sessionVersion;

  const sOwner = await createTenantSession(A.owner, await ver(A.owner), ["tenant_owner"]);
  const cookieVal = sOwner.sessionToken;
  const host = `${A.sub}.localhost:3000`;
  const origin = `http://${host}`;

  console.log("Session cookie ready:", cookieVal.slice(0, 10) + "...");
  console.log("Origin:", origin);

  const browser = await chromium.launch({ headless: true });
  
  const routes = [
    "/dashboard",
    "/dashboard/products",
    "/dashboard/products/new",
    "/dashboard/orders",
    "/dashboard/customers",
    "/dashboard/finance",
    "/dashboard/billing",
    "/dashboard/ai/diagnosis",
    "/dashboard/ai/documents",
    "/dashboard/settings/appearance",
  ];

  const viewports = [
    { name: "desktop", width: 1440, height: 900 },
    { name: "mobile", width: 390, height: 844 }
  ];

  const results: any[] = [];

  for (const vp of viewports) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
    });

    await context.addCookies([
      {
        name: "agrosphere.tenant-session-token",
        value: cookieVal,
        domain: `.${A.sub}.localhost`,
        path: "/",
        httpOnly: true,
        sameSite: "Lax",
      },
      {
        name: "agrosphere.tenant-session-token",
        value: cookieVal,
        domain: "localhost",
        path: "/",
        httpOnly: true,
        sameSite: "Lax",
      },
      {
        name: "dash-theme",
        value: "dark",
        domain: "localhost",
        path: "/",
      }
    ]);

    const page = await context.newPage();

    for (const r of routes) {
      const url = `http://${host}${r}`;
      console.log(`Auditing [${vp.name}][dark] ${r}...`);
      try {
        const resp = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 25000 });
        await page.waitForTimeout(1000); // wait for skeleton/hydration

        const metrics = await page.evaluate(() => {
          const body = document.body;
          const docEl = document.documentElement;
          const main = document.querySelector("main") || document.querySelector("#main-content");
          const sidebar = document.querySelector("aside") || document.querySelector(".sh-s");
          
          const hasDocHorizontalScroll = docEl.scrollWidth > window.innerWidth;
          const hasBodyHorizontalScroll = body.scrollWidth > window.innerWidth;
          const mainScrollWidth = main ? main.scrollWidth : 0;
          const mainClientWidth = main ? main.clientWidth : 0;

          // Check all elements for overflowing viewport
          const overflowingElements: string[] = [];
          document.querySelectorAll("*").forEach((el) => {
            const rect = el.getBoundingClientRect();
            if (rect.right > window.innerWidth + 2 && el !== docEl && el !== body) {
              const tag = el.tagName.toLowerCase();
              const cls = typeof el.className === "string" ? el.className.slice(0, 50) : "";
              const id = el.id ? `#${el.id}` : "";
              overflowingElements.push(`${tag}${id}.${cls} (right: ${Math.round(rect.right)} vs ${window.innerWidth})`);
            }
          });

          // Check buttons/links for visual sanity
          const buttons = Array.from(document.querySelectorAll("button, a")).map(b => {
            const style = window.getComputedStyle(b);
            return {
              text: (b.textContent || "").trim().slice(0, 20),
              cursor: style.cursor,
              display: style.display,
            };
          });

          return {
            status: document.title,
            hasDocHorizontalScroll,
            hasBodyHorizontalScroll,
            mainScrollWidth,
            mainClientWidth,
            overflowCount: overflowingElements.length,
            sampleOverflows: overflowingElements.slice(0, 5),
            sidebarExists: Boolean(sidebar),
            sidebarWidth: sidebar ? sidebar.getBoundingClientRect().width : null,
          };
        });

        results.push({
          route: r,
          viewport: vp.name,
          theme: "dark",
          httpStatus: resp?.status(),
          metrics,
        });
      } catch (err: any) {
        results.push({
          route: r,
          viewport: vp.name,
          theme: "dark",
          error: err.message,
        });
      }
    }

    // Now test light theme on key pages
    await context.addCookies([
      {
        name: "dash-theme",
        value: "light",
        domain: "localhost",
        path: "/",
      }
    ]);

    for (const r of ["/dashboard", "/dashboard/products", "/dashboard/orders"]) {
      const url = `http://${host}${r}`;
      console.log(`Auditing [${vp.name}][light] ${r}...`);
      try {
        const resp = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 25000 });
        await page.waitForTimeout(800);
        const bg = await page.evaluate(() => {
          const bodyBg = window.getComputedStyle(document.body).backgroundColor;
          const card = document.querySelector(".bg-card, [class*='card'], .rounded-lg, .rounded-xl");
          const cardBg = card ? window.getComputedStyle(card).backgroundColor : null;
          return { bodyBg, cardBg };
        });
        results.push({
          route: r,
          viewport: vp.name,
          theme: "light",
          httpStatus: resp?.status(),
          metrics: bg,
        });
      } catch (e: any) {
        results.push({ route: r, viewport: vp.name, theme: "light", error: e.message });
      }
    }

    await context.close();
  }

  await browser.close();
  console.log("=== AUDIT RESULTS SUMMARY ===");
  console.log(JSON.stringify(results, null, 2));
}

main().catch(console.error);
