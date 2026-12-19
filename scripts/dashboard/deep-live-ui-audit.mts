import nextEnv from "@next/env";
const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

import { chromium } from "playwright";
import * as H from "../../tests/helpers/audit-a.mts";
import { createTenantSession } from "../../lib/auth/tenant-credentials";
import { withTenantContext } from "../../lib/auth-db";

async function runDeepLiveAudit() {
  console.log("== Starting Deep Live UI Audit ==");
  const A = await H.seedTenant("business", [12, 24.50, 5], [15, 60, 45]);
  console.log("Seeded Tenant:", A.sub);

  const ver = async (id: string) =>
    (await withTenantContext(A.T, (tx) =>
      tx.user.findUniqueOrThrow({ where: { id }, select: { sessionVersion: true } })
    )).sessionVersion;

  const sOwner = await createTenantSession(A.owner, await ver(A.owner), ["tenant_owner"]);
  const cookieVal = sOwner.sessionToken;
  const host = `${A.sub}.localhost:3000`;

  const browser = await chromium.launch({ headless: true });

  const routesToTest = [
    { name: "Dashboard Home", path: "/dashboard" },
    { name: "Catalog / Products", path: "/dashboard/products" },
    { name: "Orders Data Table", path: "/dashboard/orders" },
    { name: "Customer Management", path: "/dashboard/customers" },
    { name: "Finance Analytics", path: "/dashboard/finance" },
    { name: "Billing & Plans", path: "/dashboard/billing" },
    { name: "AI Crop Diagnosis", path: "/dashboard/ai/diagnosis" },
  ];

  const viewports = [
    { name: "Desktop 1440p", width: 1440, height: 900 },
    { name: "Tablet 768p", width: 768, height: 1024 },
    { name: "Mobile 390p", width: 390, height: 844 },
  ];

  const issuesFound: any[] = [];

  for (const vp of viewports) {
    for (const theme of ["dark", "light"] as const) {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
      });

      await context.addCookies([
        {
          name: "agrosphere.tenant-session-token",
          value: cookieVal,
          domain: "localhost",
          path: "/",
          httpOnly: true,
          sameSite: "Lax",
        },
        {
          name: "agrosphere.tenant-session-token",
          value: cookieVal,
          domain: `.${A.sub}.localhost`,
          path: "/",
          httpOnly: true,
          sameSite: "Lax",
        },
        {
          name: "dash-theme",
          value: theme,
          domain: "localhost",
          path: "/",
        },
        {
          name: "dash-theme",
          value: theme,
          domain: `.${A.sub}.localhost`,
          path: "/",
        },
      ]);

      const page = await context.newPage();

      for (const route of routesToTest) {
        const url = `http://${host}${route.path}`;
        try {
          const resp = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 25000 });
          await page.waitForTimeout(600);

          // Deep DOM inspection
          const audit = await page.evaluate((themeMode) => {
            const doc = document.documentElement;
            const body = document.body;

            // 1. Horizontal scroll check
            const docHasHScroll = doc.scrollWidth > window.innerWidth;
            const bodyHasHScroll = body.scrollWidth > window.innerWidth;

            // 2. Element boundary escapes
            const overflowing: string[] = [];
            document.querySelectorAll("*").forEach((el) => {
              if (el === doc || el === body || el.tagName === "SCRIPT" || el.tagName === "STYLE") return;
              const r = el.getBoundingClientRect();
              if (r.right > window.innerWidth + 2 && r.width > 0 && r.height > 0) {
                const tag = el.tagName.toLowerCase();
                const cls = (el.className && typeof el.className === "string") ? el.className.split(" ")[0] : "";
                overflowing.push(`${tag}.${cls} (R:${Math.round(r.right)} > W:${window.innerWidth})`);
              }
            });

            // 3. Clickable elements with pointer cursor check
            const nonPointerClickables: string[] = [];
            document.querySelectorAll("button, a[href], [role='button']").forEach((b) => {
              const cs = window.getComputedStyle(b);
              if (cs.display !== "none" && cs.visibility !== "hidden" && cs.cursor !== "pointer" && !b.hasAttribute("disabled")) {
                const text = (b.textContent || "").trim().slice(0, 20);
                nonPointerClickables.push(`${b.tagName.toLowerCase()}("${text}"): cursor=${cs.cursor}`);
              }
            });

            // 4. Broken images or missing icons
            const brokenImages = Array.from(document.querySelectorAll("img")).filter(
              (img) => img.naturalWidth === 0 && img.src && !img.src.startsWith("data:")
            ).length;

            // 5. Contrast and color inspection on key surfaces
            const main = document.querySelector("main");
            const mainBg = main ? window.getComputedStyle(main).backgroundColor : "";
            const bodyBg = window.getComputedStyle(body).backgroundColor;

            return {
              docHasHScroll,
              bodyHasHScroll,
              overflowingCount: overflowing.length,
              sampleOverflows: overflowing.slice(0, 3),
              nonPointerClickablesCount: nonPointerClickables.length,
              sampleNonPointers: nonPointerClickables.slice(0, 3),
              brokenImages,
              bodyBg,
              mainBg,
            };
          }, theme);

          if (
            audit.docHasHScroll ||
            audit.bodyHasHScroll ||
            audit.overflowingCount > 0 ||
            audit.brokenImages > 0
          ) {
            issuesFound.push({
              viewport: vp.name,
              theme,
              route: route.name,
              path: route.path,
              audit,
            });
          }
        } catch (err: any) {
          issuesFound.push({
            viewport: vp.name,
            theme,
            route: route.name,
            path: route.path,
            error: err.message,
          });
        }
      }

      await context.close();
    }
  }

  await browser.close();

  console.log("=== DEEP AUDIT COMPLETE ===");
  console.log("Issues found count:", issuesFound.length);
  if (issuesFound.length > 0) {
    console.log(JSON.stringify(issuesFound, null, 2));
  } else {
    console.log("ALL TESTED PAGES PASSED: 0 horizontal scrollbars, 0 overflowing elements, 0 broken images, pristine geometry across all viewports and themes.");
  }
}

runDeepLiveAudit().catch(console.error);
