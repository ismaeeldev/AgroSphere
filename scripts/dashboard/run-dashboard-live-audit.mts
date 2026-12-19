import { chromium } from "playwright";

const H = await import("../../tests/helpers/audit-a.mts");
const { createTenantSession } = await import("../../lib/auth/tenant-credentials");
const { withTenantContext } = await import("../../lib/auth-db");

const routes = [
  "/dashboard",
  "/dashboard/products",
  "/dashboard/orders",
  "/dashboard/customers",
  "/dashboard/finance",
  "/dashboard/billing",
  "/dashboard/ai/diagnosis",
  "/dashboard/ai/documents",
  "/dashboard/ai/chat-logs",
  "/dashboard/dosage-calculator",
  "/dashboard/categories",
  "/dashboard/discounts",
  "/dashboard/staff",
  "/dashboard/settings",
  "/dashboard/settings/appearance",
  "/dashboard/settings/branding",
];

async function runLiveDashboardAudit() {
  console.log("Seeding test tenant...");
  const A = await H.seedTenant("business", [10, 19.99, 4], [10, 50, 50]);
  const host = `${A.sub}.localhost:3000`;
  const ver = async (id: string) => (await withTenantContext(A.T, (tx) => tx.user.findUniqueOrThrow({ where: { id }, select: { sessionVersion: true } }))).sessionVersion;
  const sOwner = await createTenantSession(A.owner, await ver(A.owner), ["tenant_owner"]);
  const sessionToken = sOwner.sessionToken;
  console.log("Tenant seeded:", host, "session token generated.");

  const browser = await chromium.launch({ headless: true });
  const results = [];

  for (const theme of ["dark", "light"]) {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      extraHTTPHeaders: {
        Host: host,
      },
    });

    await page.context().addCookies([
      { name: "agrosphere.tenant-session-token", value: sessionToken, url: `http://${host}` },
      { name: "dash-theme", value: theme, url: `http://${host}` },
    ]);

    for (const r of routes) {
      await page.goto(`http://localhost:3000${r}`, { waitUntil: "domcontentloaded" }).catch(() => {});
      await page.waitForTimeout(300);

      const metrics = await page.evaluate((currTheme) => {
        const bodyW = document.body.scrollWidth;
        const docW = document.documentElement.clientWidth;
        const main = document.querySelector("#main-content");
        const mainHOverflow = main ? main.scrollWidth > main.clientWidth + 1 : false;

        // Check sidebar nav items
        const sidebar = document.querySelector(".sh.sh-t");
        const sidebarW = sidebar ? sidebar.getBoundingClientRect().width : 0;

        // Check tables for overflow or misalignment
        const tables = Array.from(document.querySelectorAll("[data-slot='table-container'], table"));
        const tableHScrolls = tables.map((t, idx) => ({
          idx,
          scrollW: t.scrollWidth,
          clientW: t.clientWidth,
          hasHScroll: t.scrollWidth > t.clientWidth + 1,
        }));

        // Check for double vertical scrollbars
        const bodyOverflowY = window.getComputedStyle(document.body).overflowY;
        const htmlOverflowY = window.getComputedStyle(document.documentElement).overflowY;

        return {
          currTheme,
          hasDocHScroll: bodyW > docW + 1,
          mainHOverflow,
          sidebarW,
          tableHScrolls,
          bodyOverflowY,
          htmlOverflowY,
          path: window.location.pathname,
          title: document.title,
        };
      }, theme);

      console.log(`[${theme}] ${r} -> ${metrics.path} (docHScroll: ${metrics.hasDocHScroll}, mainHOverflow: ${metrics.mainHOverflow})`);
      results.push({ theme, route: r, ...metrics });
    }
    await page.close();
  }

  await browser.close();
  console.log("DASHBOARD_LIVE_AUDIT_COMPLETE");
  console.log(JSON.stringify(results, null, 2));
}

runLiveDashboardAudit().catch(console.error);
