// Module 17.8 phone parity (BASE_URL-gated, run by a verification agent, never by `npm test`):
//   BASE_URL=http://localhost:3021 npx tsx --env-file=.env.local scripts/module17/phone-parity.mts [/route]
// Screenshots the same storefront route (1) inside the editor canvas in Phone mode at 100% zoom (390 px frame) and (2) as the plain storefront at a 390 px viewport,
// then compares them with a pixel diff (pngjs, already in node_modules; pixelmatch is not installed). Fails when more than 0.5 % of the compared pixels differ.
import { PNG } from "pngjs";
import { chromium } from "playwright";
import { DEMO_PASSWORD } from "../../lib/demo/constants.ts";

export const PHONE_PARITY_THRESHOLD = 0.005;
export const PHONE_WIDTH = 390;

/** Share of differing pixels over the common top region of two PNG buffers (a pixel differs when any channel differs by more than `tolerance`). Pure. */
export function diffRatio(a: Buffer, b: Buffer, tolerance = 16): { ratio: number; compared: number; width: number; height: number } {
  const A = PNG.sync.read(a), B = PNG.sync.read(b);
  const width = Math.min(A.width, B.width), height = Math.min(A.height, B.height);
  let diff = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * A.width + x) * 4, j = (y * B.width + x) * 4;
      if (Math.abs(A.data[i] - B.data[j]) > tolerance || Math.abs(A.data[i + 1] - B.data[j + 1]) > tolerance || Math.abs(A.data[i + 2] - B.data[j + 2]) > tolerance) diff++;
    }
  }
  const compared = width * height;
  return { ratio: compared ? diff / compared : 1, compared, width, height };
}

export async function runPhoneParity(baseUrl: string, route = "/", subdomain = "m17base") {
  const u = new URL(baseUrl);
  const origin = `http://${subdomain}.${u.hostname}:${u.port}`;
  const browser = await chromium.launch();
  try {
    // 1. the plain storefront at 390 px
    const plainCtx = await browser.newContext({ viewport: { width: PHONE_WIDTH, height: 1400 }, serviceWorkers: "block", reducedMotion: "reduce" });
    const plain = await plainCtx.newPage();
    await plain.goto(`${origin}${route}`, { timeout: 120000, waitUntil: "load" });
    await plain.waitForTimeout(1500);
    const plainPng = await plain.screenshot({ clip: { x: 0, y: 0, width: PHONE_WIDTH, height: 1400 } });

    // 2. the editor canvas, Phone mode, 100 % (scale 1) so the frame is not CSS-scaled
    const edCtx = await browser.newContext({ viewport: { width: 1600, height: 1500 }, serviceWorkers: "block", reducedMotion: "reduce" });
    const ed = await edCtx.newPage();
    await ed.goto(`${origin}/dashboard/login`, { timeout: 120000 });
    await ed.fill("#email", "demo@agrosphere.com");
    await ed.fill("#password", DEMO_PASSWORD);
    await ed.keyboard.press("Enter");
    await ed.waitForURL((x) => !x.pathname.includes("/login"), { timeout: 120000 });
    await ed.goto(`${origin}/dashboard/editor`, { timeout: 120000 });
    await ed.waitForFunction(() => document.querySelector('[data-testid="editor-canvas"]')?.getAttribute("data-phase") === "ready", undefined, { timeout: 60000 });
    await ed.locator('button[data-device="mobile"]').click();
    await ed.waitForFunction((w) => document.querySelector<HTMLElement>('[data-testid="canvas-frame"]')!.offsetWidth === w, PHONE_WIDTH);
    await ed.keyboard.press("Control+1");
    await ed.waitForTimeout(1500);
    const framePng = await ed.locator('[data-testid="canvas-frame"]').screenshot();
    await plainCtx.close(); await edCtx.close();
    return { route, ...diffRatio(framePng, plainPng), threshold: PHONE_PARITY_THRESHOLD };
  } finally {
    await browser.close();
  }
}

if (process.argv[1]?.split("\\").join("/").endsWith("scripts/module17/phone-parity.mts")) {
  const base = process.env.BASE_URL;
  if (!base) { console.log("BASE_URL not set; skipping."); process.exit(0); }
  const r = await runPhoneParity(base, process.argv[2] ?? "/");
  console.log(JSON.stringify(r));
  process.exit(r.ratio <= r.threshold ? 0 : 1);
}
