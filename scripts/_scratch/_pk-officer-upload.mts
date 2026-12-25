// DEV one-off: uploads the five Pakistani demo-officer portraits to Cloudinary exactly like app/api/dashboard/agents/upload-image
// (folder agrosphere/{tenantId}/officers, quota recorded) and prints the URLs. Usage: tsx --env-file=.env.local scripts/_scratch/_pk-officer-upload.mts <dir>
import { readFileSync } from "node:fs";
import { v2 as cloudinary } from "cloudinary";
const { prisma } = await import("../../lib/prisma");
const { recordUploadedAsset } = await import("../../lib/storage-assets");
cloudinary.config({ cloud_name: process.env.CLOUDINARY_CLOUD_NAME, api_key: process.env.CLOUDINARY_API_KEY, api_secret: process.env.CLOUDINARY_API_SECRET });
const dir = process.argv[2];
const t = await prisma.tenant.findFirst({ where: { subdomain: "demo" }, select: { id: true } });
if (!t) throw new Error("no demo tenant");
const out: string[] = [];
for (let i = 1; i <= 5; i++) {
  const buf = readFileSync(`${dir}/o${i}.jpg`);
  const r = await new Promise<{ secure_url: string; bytes: number }>((res, rej) => {
    const s = cloudinary.uploader.upload_stream({ folder: `agrosphere/${t.id}/officers`, resource_type: "image", transformation: [{ width: 600, height: 600, crop: "thumb", gravity: "face" }] }, (e, r) => (e || !r ? rej(e) : res({ secure_url: r.secure_url, bytes: r.bytes })));
    s.end(buf);
  });
  await recordUploadedAsset(t.id, r.secure_url, r.bytes);
  out.push(r.secure_url);
}
console.log(JSON.stringify(out, null, 1));
await prisma.$disconnect();
