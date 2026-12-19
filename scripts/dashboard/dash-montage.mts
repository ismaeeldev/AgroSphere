// DEV-ONLY: side-by-side montage of screenshots for quick review. usage: npx tsx scripts/dashboard/dash-montage.mts out.png maxH a.png b.png ...
import sharp from "sharp";
const [out, maxH, ...files] = process.argv.slice(2);
const H = Number(maxH);
const imgs = await Promise.all(files.map(async (f) => { const m = await sharp(f).metadata(); const h = Math.min(H, m.height ?? H); return { buf: await sharp(f).extract({ left: 0, top: 0, width: m.width!, height: h }).toBuffer(), w: m.width!, h }; }));
const W = imgs.reduce((a, i) => a + i.w + 10, 0);
let x = 0;
await sharp({ create: { width: W, height: H, channels: 3, background: "#888" } }).composite(imgs.map((i) => { const c = { input: i.buf, left: x, top: 0 }; x += i.w + 10; return c; })).png().toFile(out);
