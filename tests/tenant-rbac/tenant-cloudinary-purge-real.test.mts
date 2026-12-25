// REAL Cloudinary (throwaway tenant ids tagged cdl1 / cdl2): 3 tiny assets (public image, authenticated image, authenticated raw) under
// cdl1's folder + 1 asset under cdl2's. The helper purges cdl1 only; cdl1 must list 0 afterwards and cdl2's asset must be untouched.
// Everything is removed at the end. Run: npx tsx --env-file=.env.local tests/tenant-rbac/tenant-cloudinary-purge-real.test.mts
import assert from "node:assert/strict";
import { v2 as cloudinary } from "cloudinary";
import { purgeTenantCloudinaryAssets } from "../../lib/cloudinary/purge-tenant-assets";

cloudinary.config({ cloud_name: process.env.CLOUDINARY_CLOUD_NAME, api_key: process.env.CLOUDINARY_API_KEY, api_secret: process.env.CLOUDINARY_API_SECRET, secure: true });
const rnd = () => Math.random().toString(36).slice(2).padEnd(10, "0").slice(0, 10) + Date.now().toString(36).slice(-6).padStart(6, "0");
const T1 = ("cdl1" + rnd() + rnd()).slice(0, 25);
const T2 = ("cdl2" + rnd() + rnd()).slice(0, 25);
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const count = async (tenant: string, folder = "") => {
  let n = 0;
  for (const resource_type of ["image", "raw", "video"] as const) {
    for (const type of ["upload", "authenticated", "private"] as const) {
      const r = await cloudinary.api.resources({ resource_type, type, prefix: `agrosphere/${folder}${tenant}/`, max_results: 100 }).catch(() => ({ resources: [] }));
      n += r.resources.length;
    }
  }
  return n;
};
try {
  await cloudinary.uploader.upload(PNG, { folder: `agrosphere/${T1}/cms`, resource_type: "image", type: "upload", public_id: "pub" });
  await cloudinary.uploader.upload(PNG, { folder: `agrosphere/${T1}/diagnosis`, resource_type: "image", type: "authenticated", public_id: "auth" });
  await new Promise<void>((res, rej) => cloudinary.uploader.upload_stream({ folder: `agrosphere/${T1}/ai-documents`, resource_type: "raw", type: "authenticated", public_id: "doc.txt" }, (e) => (e ? rej(e) : res())).end(Buffer.from("cdl1 raw")));
  await cloudinary.uploader.upload(PNG, { folder: `agrosphere/${T2}/cms`, resource_type: "image", type: "upload", public_id: "other" });
  assert.equal(await count(T1), 3, "3 assets uploaded for cdl1");
  assert.equal(await count(T2), 1);
  console.log("ok  uploaded 3 (public image + authenticated image + authenticated raw) for cdl1, 1 for cdl2");

  const r = await purgeTenantCloudinaryAssets(T1);
  console.log(`    result: ok=${r.ok} deleted=${r.deleted} calls=${r.calls} retries=${r.retries} folders=${r.foldersDeleted} errors=${JSON.stringify(r.errors)}`);
  assert.equal(r.deleted, 3);
  assert.equal(await count(T1), 0, "0 assets remain for cdl1");
  assert.equal(await count(T2), 1, "cdl2 asset untouched");
  console.log("ok  cdl1 emptied (0 remain), cdl2 untouched");
  assert.equal(r.ok, true, "helper reported success: " + JSON.stringify(r.errors));
  console.log("ok  helper ok=true (all 18 prefix/type combos accepted by the Admin API)");
} finally {
  const c = await purgeTenantCloudinaryAssets(T2);
  await purgeTenantCloudinaryAssets(T1);
  console.log(`cleanup: cdl2 deleted=${c.deleted}; remaining cdl1=${await count(T1)} cdl2=${await count(T2)}`);
}
