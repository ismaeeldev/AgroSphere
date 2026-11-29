// Installs captured showcase screenshots into public/images/marketing (see README.md in this folder).
//   npx tsx scripts/marketing/install-previews.mts <shotsDir> [<shotsDir2> ...]
// Looks up each source PNG in the given dirs (first dir that has it wins), keeps the SAME filenames/aspect ratios the marketing
// components expect, and encodes webp at the highest quality (<= 85) that stays under the size budget (245 KB, 600 KB for the 2400px hero).
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const dirs = process.argv.slice(2);
if (dirs.length === 0) { console.error("usage: install-previews.mts <shotsDir> [...]"); process.exit(1); }
const find = (key: string) => dirs.map((d) => path.join(path.resolve(d), `${key}.png`)).find((f) => fs.existsSync(f));

const MK = path.resolve("public/images/marketing");
type Job = { src: string; out: string; w: number; h: number; pos: "top" | "left top" | "centre"; budget: number };
const jobs: Job[] = [
  ...["d_agents", "d_analytics", "d_chatlogs", "d_diaglog", "d_finance", "d_home", "d_orders", "d_products", "s_cases", "s_diagnose", "s_dose", "s_home", "s_nearby", "s_products"].map((k) => ({ src: k, out: `real/${k}.webp`, w: 1500, h: 938, pos: "top" as const, budget: 245 })),
  ...["m_home", "m_products"].map((k) => ({ src: k, out: `real/${k}.webp`, w: 600, h: 1298, pos: "top" as const, budget: 245 })),
  { src: "s_products", out: "hero-storefront.webp", w: 2400, h: 1600, pos: "top", budget: 600 },
  { src: "d_finance", out: "dashboard-glimpse.webp", w: 1200, h: 800, pos: "left top", budget: 245 },
  { src: "s_diagnose", out: "ai-diagnosis-glimpse.webp", w: 1200, h: 800, pos: "top", budget: 245 },
];

for (const j of jobs) {
  const src = find(j.src);
  if (!src) { console.warn("missing", j.src); continue; }
  const dest = path.join(MK, j.out);
  const before = fs.existsSync(dest) ? fs.statSync(dest).size : 0;
  let input: Buffer | string = src;
  if (j.src.startsWith("m_")) { const m = await sharp(src).metadata(); input = await sharp(src).extract({ left: 0, top: 0, width: Math.round((m.width ?? 768) * 0.975), height: m.height ?? 1662 }).toBuffer(); } // drop the dev-scrollbar gutter on the right
  const base = sharp(input).resize(j.w, j.h, { fit: "cover", position: j.pos === "left top" ? "left top" : j.pos === "top" ? "top" : "centre" });
  let buf: Buffer = Buffer.alloc(0);
  for (let q = 85; q >= 50; q -= 5) { buf = await base.clone().webp({ quality: q }).toBuffer(); if (buf.length <= j.budget * 1024) break; }
  fs.writeFileSync(dest, buf);
  console.log(`${j.out}: ${(before / 1024).toFixed(0)}KB -> ${(buf.length / 1024).toFixed(0)}KB`);
}
