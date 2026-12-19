import nextEnv from "@next/env";
const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

import { chromium } from "playwright";
import * as H from "../../tests/helpers/audit-a.mts";
import { createTenantSession } from "../../lib/auth/tenant-credentials";
import { withTenantContext } from "../../lib/auth-db";

async function main() {
  const A = await H.seedTenant("business", [12, 19.99, 4], [10, 50, 40]);
  const ver = async (id: string) =>
    (await withTenantContext(A.T, (tx) =>
      tx.user.findUniqueOrThrow({ where: { id }, select: { sessionVersion: true } })
    )).sessionVersion;

  const sOwner = await createTenantSession(A.owner, await ver(A.owner), ["tenant_owner"]);
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

  await page.context().addCookies([
    { name: "agrosphere.tenant-session-token", value: sOwner.sessionToken, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" },
    { name: "agrosphere.tenant-session-token", value: sOwner.sessionToken, domain: `.${A.sub}.localhost`, path: "/", httpOnly: true, sameSite: "Lax" },
    { name: "dash-theme", value: "dark", domain: "localhost", path: "/" },
  ]);

  await page.goto(`http://${A.sub}.localhost:3000/dashboard`, { waitUntil: "domcontentloaded", timeout: 25000 });
  await page.waitForTimeout(1200);

  const cards = await page.evaluate(() => {
    return Array.from(document.querySelectorAll("[data-slot=card]")).map(c => {
      const r = c.getBoundingClientRect();
      const h2 = c.querySelector("h2, [class*=title], p");
      const styles = window.getComputedStyle(c);
      return {
        title: h2 ? h2.textContent?.trim().slice(0, 30) : "No title",
        width: Math.round(r.width),
        height: Math.round(r.height),
        borderRadius: styles.borderRadius,
        boxShadow: styles.boxShadow,
        backgroundColor: styles.backgroundColor,
        borderColor: styles.borderColor,
      };
    });
  });

  console.log("LIVE CARD METRICS:", JSON.stringify(cards, null, 2));
  await browser.close();
}

main().catch(console.error);
