import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createMemoryCostStore } from "@/lib/ai/cost-budget";
import { readExifOrientation, stripImageMetadata } from "./strip-metadata";
import { monthWindow, releaseMonthlyDiagnosis, reserveMonthlyDiagnosis, getMonthlyDiagnosisState, type MonthlyCapDeps } from "./monthly-cap";
import { runDiagnosis, type DiagnosisDeps } from "./service";

// ---- synthetic images -------------------------------------------------------------------------------------------
function exifWithGps(orientation = 6): Buffer {
  const gps = Buffer.from("GPS\0-1.2921N 36.8219E secret-field-location");
  const tiff = Buffer.alloc(8 + 2 + 12 + 4);
  tiff.write("MM", 0, "latin1");
  tiff.writeUInt16BE(0x2a, 2);
  tiff.writeUInt32BE(8, 4);
  tiff.writeUInt16BE(1, 8);
  tiff.writeUInt16BE(0x0112, 10);
  tiff.writeUInt16BE(3, 12);
  tiff.writeUInt32BE(1, 14);
  tiff.writeUInt16BE(orientation, 18);
  const payload = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff, gps]);
  const seg = Buffer.alloc(4);
  seg[0] = 0xff;
  seg[1] = 0xe1;
  seg.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([seg, payload]);
}
const SCAN = Buffer.from([0x12, 0x34, 0xff, 0x00, 0x56, 0x78]);
function jpeg(withExif: boolean, orientation = 6): Buffer {
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
  const dqt = Buffer.from([0xff, 0xdb, 0x00, 0x04, 0xaa, 0xbb]);
  const sos = Buffer.from([0xff, 0xda, 0x00, 0x04, 0x01, 0x02]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, withExif ? exifWithGps(orientation) : Buffer.alloc(0), dqt, sos, SCAN, Buffer.from([0xff, 0xd9])]);
}
function pngChunk(type: string, data: Buffer): Buffer {
  const b = Buffer.alloc(12 + data.length);
  b.writeUInt32BE(data.length, 0);
  b.write(type, 4, "latin1");
  data.copy(b, 8);
  return b; // CRC left zero: the stripper never validates what it keeps
}
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  pngChunk("IHDR", Buffer.alloc(13, 1)),
  pngChunk("eXIf", Buffer.from("GPS 36.8N secret")),
  pngChunk("tEXt", Buffer.from("Comment\0secret-field")),
  pngChunk("IDAT", Buffer.from("pixels")),
  pngChunk("IEND", Buffer.alloc(0)),
]);
function riffChunk(id: string, data: Buffer): Buffer {
  const pad = data.length & 1 ? Buffer.alloc(1) : Buffer.alloc(0);
  const h = Buffer.alloc(8);
  h.write(id, 0, "latin1");
  h.writeUInt32LE(data.length, 4);
  return Buffer.concat([h, data, pad]);
}
function webp(): Buffer {
  const vp8x = Buffer.alloc(10);
  vp8x[0] = 0x08 | 0x04 | 0x10; // EXIF + XMP + alpha flags
  const body = Buffer.concat([
    Buffer.from("WEBP"),
    riffChunk("VP8X", vp8x),
    riffChunk("VP8 ", Buffer.from("pixel-data!")),
    riffChunk("EXIF", Buffer.from("GPS secret")),
    riffChunk("XMP ", Buffer.from("<x:xmpmeta>secret")),
  ]);
  const h = Buffer.alloc(8);
  h.write("RIFF", 0, "latin1");
  h.writeUInt32LE(body.length, 4);
  return Buffer.concat([h, body]);
}

describe("S100 EXIF/GPS stripping", () => {
  it("JPEG: GPS removed, pixel data and APP0 kept, orientation preserved", () => {
    const src = jpeg(true, 6);
    assert.ok(src.includes("secret-field-location"));
    const out = stripImageMetadata(src, "image/jpeg");
    assert.ok(!out.includes("secret-field-location") && !out.includes("GPS"));
    assert.ok(out.includes(SCAN) && out.includes(Buffer.from("JFIF")));
    assert.equal(readExifOrientation(out.subarray(out.indexOf(Buffer.from("Exif\0\0")) - 4 + 4)), 6);
    assert.ok(out.length < src.length);
  });
  it("clean JPEG is returned as is; orientation 1 leaves no EXIF segment", () => {
    const clean = jpeg(false);
    assert.equal(stripImageMetadata(clean, "image/jpeg"), clean);
    assert.ok(!stripImageMetadata(jpeg(true, 1), "image/jpeg").includes(Buffer.from("Exif")));
  });
  it("PNG: eXIf and tEXt chunks removed, image chunks kept", () => {
    const out = stripImageMetadata(png, "image/png");
    assert.ok(!out.includes("secret") && !out.includes("eXIf") && !out.includes("tEXt"));
    assert.ok(out.includes("IDAT") && out.includes("IEND") && out.includes("IHDR"));
  });
  it("WebP: EXIF/XMP chunks removed, RIFF size and VP8X flags fixed", () => {
    const out = stripImageMetadata(webp(), "image/webp");
    assert.ok(!out.includes("secret") && !out.includes("EXIF") && !out.includes("XMP "));
    assert.equal(out.readUInt32LE(4), out.length - 8);
    const vp8x = out.indexOf("VP8X");
    assert.equal(out[vp8x + 8] & 0x0c, 0);
    assert.equal(out[vp8x + 8] & 0x10, 0x10);
    assert.ok(out.includes("pixel-data!"));
  });
  it("never rejects: truncated/garbage input is returned unchanged", () => {
    const bad = jpeg(true).subarray(0, 40);
    assert.equal(stripImageMetadata(bad, "image/jpeg"), bad);
    const junk = Buffer.from("not an image at all");
    for (const m of ["image/jpeg", "image/png", "image/webp"] as const) assert.equal(stripImageMetadata(junk, m), junk);
  });
});

// ---- monthly cap ------------------------------------------------------------------------------------------------
function capDeps(cap: number | null, tz: string, nowRef: { t: Date }, store = createMemoryCostStore()): MonthlyCapDeps {
  return {
    store,
    fallback: createMemoryCostStore(),
    read: async (k) => store._map.get(k)?.v ?? null,
    getLimits: async () => ({ cap, timezone: tz }),
    now: () => nowRef.t,
  };
}
const T = (iso: string) => ({ t: new Date(iso) });

describe("S111 monthly diagnosis cap", () => {
  it("boundary: cap-1 allowed, cap allowed (last), cap+1 denied; state reports exhausted", async () => {
    const d = capDeps(3, "UTC", T("2026-11-10T12:00:00Z"));
    const r = [];
    for (let i = 0; i < 4; i++) r.push(await reserveMonthlyDiagnosis("t1", d));
    assert.deepEqual(r.map((x) => x.allowed), [true, true, true, false]);
    assert.equal(r[3].used, 3);
    const s = await getMonthlyDiagnosisState("t1", d);
    assert.equal(s?.exhausted, true);
    assert.equal(s?.resetDateLabel, "1 December 2026");
  });
  it("release frees one slot; unlimited plan (null cap) never counts or blocks", async () => {
    const d = capDeps(1, "UTC", T("2026-11-10T12:00:00Z"));
    const a = await reserveMonthlyDiagnosis("t1", d);
    assert.equal((await reserveMonthlyDiagnosis("t1", d)).allowed, false);
    await releaseMonthlyDiagnosis(a.key, d);
    assert.equal((await reserveMonthlyDiagnosis("t1", d)).allowed, true);
    const u = capDeps(null, "UTC", T("2026-11-10T12:00:00Z"));
    for (let i = 0; i < 20; i++) assert.equal((await reserveMonthlyDiagnosis("t1", u)).allowed, true);
  });
  it("concurrency x5 against cap 3 admits exactly 3", async () => {
    const d = capDeps(3, "UTC", T("2026-11-10T12:00:00Z"));
    const rs = await Promise.all(Array.from({ length: 5 }, () => reserveMonthlyDiagnosis("t1", d)));
    assert.equal(rs.filter((x) => x.allowed).length, 3);
  });
  it("tenants are isolated", async () => {
    const d = capDeps(1, "UTC", T("2026-11-10T12:00:00Z"));
    assert.equal((await reserveMonthlyDiagnosis("a", d)).allowed, true);
    assert.equal((await reserveMonthlyDiagnosis("b", d)).allowed, true);
  });
  it("month rolls over at LOCAL midnight (Asia/Karachi UTC+5, America/Los_Angeles UTC-8)", async () => {
    const now = T("2026-11-30T18:59:00Z");
    const d = capDeps(1, "Asia/Karachi", now);
    assert.equal(monthWindow(now.t, "Asia/Karachi").month, "2026-11");
    assert.equal((await reserveMonthlyDiagnosis("t1", d)).allowed, true);
    assert.equal((await reserveMonthlyDiagnosis("t1", d)).allowed, false);
    now.t = new Date("2026-11-30T19:00:00Z"); // local midnight, 1 Dec
    assert.equal(monthWindow(now.t, "Asia/Karachi").month, "2026-12");
    assert.equal((await reserveMonthlyDiagnosis("t1", d)).allowed, true);
    // Los Angeles: 2026-12-01T03:00Z is still 30 Nov 19:00 local -> same month, still capped.
    const la = T("2026-12-01T03:00:00Z");
    const dl = capDeps(1, "America/Los_Angeles", la);
    assert.equal(monthWindow(la.t, "America/Los_Angeles").month, "2026-11");
    assert.equal((await reserveMonthlyDiagnosis("t2", dl)).allowed, true);
    assert.equal((await reserveMonthlyDiagnosis("t2", dl)).allowed, false);
    la.t = new Date("2026-12-01T08:00:00Z");
    assert.equal((await reserveMonthlyDiagnosis("t2", dl)).allowed, true);
  });
  it("December -> January year rollover", () => {
    const w = monthWindow(new Date("2026-12-31T23:30:00Z"), "UTC");
    assert.equal(w.month, "2026-12");
    assert.equal(w.resetsAt.toISOString(), "2027-01-01T00:00:00.000Z");
  });
});

// ---- service wiring ---------------------------------------------------------------------------------------------
describe("S100/S111 in runDiagnosis", () => {
  const now = new Date("2026-11-15T10:00:00Z");
  function build(cap: number) {
    const calls = { upload: [] as Buffer[], kindwise: [] as Buffer[], daily: 0 };
    const d = capDeps(cap, "UTC", { t: now });
    const deps = {
      kindwise: {
        identify: async ({ buffer }: { buffer: Buffer }) => {
          calls.kindwise.push(buffer);
          return { isPlant: false, disease: null, treatment: {}, snapshot: {} };
        },
      },
      rateLimit: async () => ({ allowed: true, retryAfterSeconds: 0 }),
      costBudget: async () => {
        calls.daily++;
        return { allowed: true };
      },
      releaseBudget: async () => undefined,
      monthlyCap: { reserve: (t: string) => reserveMonthlyDiagnosis(t, d), release: (k: string | null) => releaseMonthlyDiagnosis(k, d) },
      checkQuota: async () => true,
      uploadImage: async (b: Buffer) => {
        calls.upload.push(b);
        return { url: "https://x/y.jpg", bytes: b.length };
      },
      addStorageBytes: async () => undefined,
      withTenant: async (_t: string, fn: (tx: unknown) => Promise<unknown>) => fn({ diagnosisRequest: { create: async () => ({ id: "r" }) } }),
      now: () => now,
    } as unknown as DiagnosisDeps;
    return { deps, calls };
  }
  const input = () => ({
    tenantId: "tenant-s111",
    identity: { userId: null, anonymousId: "anon" },
    disclaimerAcknowledged: true,
    files: [new File([new Uint8Array(jpeg(true))], "a.jpg", { type: "image/jpeg" })],
  });

  it("stores and sends a metadata-free photo", async () => {
    const { deps, calls } = build(10);
    await runDiagnosis(input(), deps);
    assert.equal(calls.upload.length, 1);
    assert.ok(!calls.upload[0].includes("secret-field-location"));
    assert.ok(!calls.kindwise[0].includes("secret-field-location"));
  });
  it("cap+1 -> 429 monthly_cap_reached with Retry-After and reset date; nothing uploaded or spent", async () => {
    const { deps, calls } = build(1);
    const first = await runDiagnosis(input(), deps);
    assert.notEqual(first.httpStatus, 429);
    const second = await runDiagnosis(input(), deps);
    assert.equal(second.httpStatus, 429);
    const body = second.body as { error: string; message: string; retryAfterSeconds: number; resetsAt: string };
    assert.equal(body.error, "monthly_cap_reached");
    assert.match(body.message, /1 December 2026/);
    assert.equal(body.resetsAt, "2026-12-01T00:00:00.000Z");
    assert.equal(body.retryAfterSeconds, Math.ceil((Date.parse("2026-12-01T00:00:00Z") - now.getTime()) / 1000));
    assert.equal((second as { headers?: Record<string, string> }).headers?.["Retry-After"], String(body.retryAfterSeconds));
    assert.equal(calls.upload.length, 1);
    assert.equal(calls.daily, 1);
  });
  it("a denied daily cost cap gives the monthly slot back", async () => {
    const { deps } = build(1);
    (deps as { costBudget: unknown }).costBudget = async () => ({ allowed: false });
    assert.equal((await runDiagnosis(input(), deps)).httpStatus, 503);
    (deps as { costBudget: unknown }).costBudget = async () => ({ allowed: true });
    assert.notEqual((await runDiagnosis(input(), deps)).httpStatus, 429);
  });
});
