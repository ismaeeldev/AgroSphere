// Module 11.3 live-audit regression tests (no network, no DB). Run: npx tsx --env-file=.env.local tests/ai-rag/module11-3-live-audit.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { normalizeKindwiseResponse, KindwiseApiError, isHealthyName } from "../../lib/diagnosis/kindwise";
import { runDiagnosis, type DiagnosisDeps } from "../../lib/diagnosis/service";
import { stripImageMetadata } from "../../lib/diagnosis/strip-metadata";
import { validateFileMeta, validateImageBytes } from "../../lib/diagnosis/image-validation";
import { DIAGNOSIS_MAX_IMAGE_BYTES } from "../../lib/diagnosis/config";
import { createMemoryCostStore } from "../../lib/ai/cost-budget";
import { DiagnoseResultAbove } from "../../components/storefront/diagnose/DiagnoseResult";
import { buildCspHeader } from "../../lib/csp";
import { checkDiagnosisIpRateLimit } from "../../lib/diagnosis/rate-limit";
import { createMemoryStore } from "../../lib/rate-limit/store";
import { DiagnoseErrorCard } from "../../components/storefront/diagnose/DiagnoseResult";
import { diagnoseErrorKind } from "../../lib/diagnosis/client-state";
import { humanWait, DIAGNOSIS_MESSAGES } from "../../lib/diagnosis/config";

const live = (name: string, p: number) => ({
  result: { is_plant: { binary: true, probability: 0.99 }, disease: { suggestions: [{ id: "x", name, probability: p }, { id: "y", name: "brown spot of rice", probability: 0.1 }] } },
});
const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0]), Buffer.alloc(200, 7), Buffer.from([0xff, 0xd9])]);
const mkFile = () => new File([new Uint8Array(jpg)], "l.jpg", { type: "image/jpeg" });
const treatment = { description: null, chemical: [], biological: [], prevention: [] };

describe("healthy path (found live: Kindwise returns a suggestion named healthy)", () => {
  it("normalizer flags healthy and never categorizes it", () => {
    const r = normalizeKindwiseResponse(live("healthy", 0.99));
    assert.equal(r.healthy, true);
    assert.equal(r.disease?.categoryId, "healthy");
    assert.equal(normalizeKindwiseResponse(live("Late blight", 0.9)).healthy, false);
    assert.ok(isHealthyName(" Healthy ") && isHealthyName("healthy plant") && !isHealthyName("unhealthy leaf"));
  });
  function mk(kwName: string, conf: number) {
    let productLookups = 0;
    const deps: DiagnosisDeps = {
      kindwise: { identify: async () => normalizeKindwiseResponse(live(kwName, conf)) },
      rateLimit: async () => ({ allowed: true, retryAfterSeconds: 0 }),
      costBudget: async () => ({ allowed: true }),
      releaseBudget: async () => undefined,
      checkQuota: async () => true,
      uploadImage: async () => ({ url: "https://c/x", bytes: jpg.length }),
      addStorageBytes: async () => undefined,
      destroyImage: async () => undefined,
      withTenant: (async (_t: string, fn: (tx: unknown) => unknown) =>
        fn({
          diagnosisRequest: { create: async () => ({ id: "r1" }) },
          product: {
            findMany: async () => { productLookups++; return [{ id: "p1", name: "Any", price: 1, currency: "USD", images: [], category: { name: "c" } }]; },
            findFirst: async () => null,
          },
          diseaseProductMappingRule: { findFirst: async () => null },
        })) as never,
    };
    return { deps, lookups: () => productLookups };
  }
  const input = () => ({ tenantId: "t", identity: { userId: null, anonymousId: "a" }, disclaimerAcknowledged: true, files: [mkFile()] });
  it("healthy above floor: healthy flag, zero products, no product lookup even when unknown-tag products exist", async () => {
    const m = mk("healthy", 0.95);
    const r = await runDiagnosis(input(), m.deps);
    assert.equal(r.httpStatus, 200);
    const b = r.body as unknown as { healthy?: boolean; products: unknown[]; recommendedProductIds: string[] };
    assert.equal(b.healthy, true);
    assert.deepEqual(b.products, []);
    assert.deepEqual(b.recommendedProductIds, []);
    assert.equal(m.lookups(), 0);
  });
  it("healthy below floor: no disease name, no confidence, no products", async () => {
    const r = await runDiagnosis(input(), mk("healthy", 0.55).deps);
    const b = r.body as unknown as Record<string, unknown>;
    assert.equal(b.belowConfidenceThreshold, true);
    assert.deepEqual(b.disease, { name: null });
    assert.ok(!("confidence" in b) && !("products" in b));
  });
  it("UI: healthy result renders a reassurance card, not Detected issue or the no-match block", () => {
    const html = renderToString(
      createElement(DiagnoseResultAbove, {
        result: { status: "complete", requestId: "r", belowConfidenceThreshold: false, healthy: true, disease: { name: "healthy", category: "healthy" }, confidence: { label: "High confidence", percent: 99 }, treatment, recommendedProductIds: [], products: [] },
        cta: null,
        onReset: () => {},
      }),
    );
    assert.match(html, /Your plant looks healthy/);
    assert.doesNotMatch(html, /Detected issue|specific product match/);
  });
});

describe("kindwise payload fuzz", () => {
  const bad: unknown[] = [
    null, undefined, 0, "x", [], {}, { result: null }, { result: [] }, { result: { disease: null } }, { result: { disease: { suggestions: "no" } } },
    { result: { disease: { suggestions: [null, 1, "a", [], {}] } } }, { result: { disease: { suggestions: [{ name: 5, probability: 0.9 }] } } },
    { result: { disease: { suggestions: [{ name: "a", probability: "0.9" }] } } }, { result: { disease: { suggestions: [{ name: "a", probability: NaN }] } } },
    { result: { disease: { suggestions: [{ name: "a", probability: 85 }] } } }, { result: { is_plant: { binary: "yes" }, disease: { suggestions: [] } } },
  ];
  it("never throws anything but KindwiseApiError, never yields an out-of-range confidence", () => {
    for (const b of bad) {
      try {
        const r = normalizeKindwiseResponse(b);
        if (r.disease) assert.ok(r.disease.confidence >= 0 && r.disease.confidence <= 1);
      } catch (e) {
        assert.ok(e instanceof KindwiseApiError, String(e));
      }
    }
  });
  it("huge arrays are bounded; treatment strings truncated", () => {
    const sugg: unknown[] = Array.from({ length: 50_000 }, (_, i) => ({ id: String(i), name: "n" + i, probability: 0.5 }));
    sugg[0] = { id: "t", name: "Rust", probability: 0.9, details: { description: "d".repeat(100_000), treatment: { chemical: Array.from({ length: 5000 }, () => "c".repeat(5000)) } } };
    const r = normalizeKindwiseResponse({ result: { disease: { suggestions: sugg } } });
    assert.ok(r.treatment.description!.length <= 1500);
    assert.ok(r.treatment.chemical.length <= 8 && r.treatment.chemical[0].length <= 600);
    assert.ok((r.snapshot.suggestions as unknown[]).length <= 5);
  });
  it("XSS strings in disease and treatment are escaped when rendered", () => {
    const x = "<img src=x onerror=alert(1)>";
    const html = renderToString(
      createElement(DiagnoseResultAbove, {
        result: { status: "complete", requestId: "r", belowConfidenceThreshold: false, disease: { name: x, category: "unknown" }, confidence: { label: "High confidence", percent: 90 }, treatment: { description: x, chemical: [x], biological: [], prevention: [] }, recommendedProductIds: [], products: [] },
        cta: null,
        onReset: () => {},
      }),
    );
    assert.ok(!html.includes("<img src=x"));
    assert.ok(html.includes("&lt;img"));
  });
});

describe("metadata stripping", () => {
  it("JPEG: GPS EXIF + COM + XMP removed, orientation kept, scan data intact", () => {
    const exif = Buffer.concat([Buffer.from("Exif\0\0"), Buffer.from("MM\0*\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0\x06\0\0\0\0\0\0GPSSECRET", "latin1")]);
    const seg = (m: number, d: Buffer) => { const h = Buffer.from([0xff, m, 0, 0]); h.writeUInt16BE(d.length + 2, 2); return Buffer.concat([h, d]); };
    const sos = Buffer.from([0xff, 0xda, 0, 3, 0, 0x11, 1, 2, 3, 0xff, 0xd9]);
    const src = Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe1, exif), seg(0xe1, Buffer.from("http://ns.adobe.com/xap/1.0/\0SECRETXMP")), seg(0xfe, Buffer.from("secret comment")), sos]);
    const out = stripImageMetadata(src, "image/jpeg");
    assert.ok(!out.includes("GPSSECRET") && !out.includes("SECRETXMP") && !out.includes("secret comment"));
    assert.ok(out.includes(Buffer.from([0x01, 0x12, 0, 3])));
    assert.ok(out.subarray(out.length - sos.length).equals(sos));
  });
  it("garbage input is returned unchanged, never throws", () => {
    for (const m of ["image/jpeg", "image/png", "image/webp"] as const) {
      const g = Buffer.from("garbage-data-not-an-image");
      assert.ok(stripImageMetadata(g, m).equals(g));
    }
  });
});

describe("limits and races", () => {
  it("5 MiB exactly passes, 5 MiB + 1 is rejected at meta and bytes level", () => {
    assert.equal(validateFileMeta([{ type: "image/jpeg", size: DIAGNOSIS_MAX_IMAGE_BYTES }]), null);
    assert.equal(validateFileMeta([{ type: "image/jpeg", size: DIAGNOSIS_MAX_IMAGE_BYTES + 1 }])?.status, 413);
    const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(DIAGNOSIS_MAX_IMAGE_BYTES)]);
    assert.equal((validateImageBytes("image/jpeg", big) as { status?: number }).status, 413);
    assert.equal(validateImageBytes("image/jpeg", Buffer.from("<svg onload=1>")).ok, false);
  });
  it("20 concurrent scans against a monthly cap of 3: exactly 3 reach the vendor, 17 get monthly_cap_reached", async () => {
    const store = createMemoryCostStore();
    let vendor = 0;
    const deps: DiagnosisDeps = {
      kindwise: { identify: async () => { vendor++; await new Promise((r) => setTimeout(r, 5)); return normalizeKindwiseResponse(live("Rust", 0.9)); } },
      rateLimit: async () => ({ allowed: true, retryAfterSeconds: 0 }),
      costBudget: async () => ({ allowed: true }),
      monthlyCap: {
        reserve: async (t) => {
          const r = await store.reserve(`m:${t}`, 1, 3, 9e9);
          return { allowed: r.allowed, key: `m:${t}`, used: r.totalMicro, cap: 3, exhausted: !r.allowed, resetsAt: new Date(Date.now() + 864e5), resetDateLabel: "x" };
        },
        release: async (k) => { await store.release!(k!, 1); },
      },
      checkQuota: async () => true,
      uploadImage: async () => ({ url: "https://c/x", bytes: 1 }),
      addStorageBytes: async () => undefined,
      withTenant: (async (_t: string, fn: (tx: unknown) => unknown) =>
        fn({ diagnosisRequest: { create: async () => ({ id: "r" }) }, product: { findMany: async () => [], findFirst: async () => null }, diseaseProductMappingRule: { findFirst: async () => null } })) as never,
    };
    const res = await Promise.all(Array.from({ length: 20 }, () => runDiagnosis({ tenantId: "t", identity: { userId: null, anonymousId: "a" }, disclaimerAcknowledged: true, files: [mkFile()] }, deps)));
    assert.equal(vendor, 3);
    assert.equal(res.filter((r) => r.httpStatus === 200).length, 3);
    assert.equal(res.filter((r) => r.httpStatus === 429 && (r.body as { error: string }).error === "monthly_cap_reached").length, 17);
  });
});

describe("CSP for signed diagnosis thumbnails (found live: api.cloudinary.com blocked by img-src)", () => {
  it("dashboard img-src allows the signed-download host; storefront and super-admin do not", () => {
    const img = (i: "dashboard" | "storefront" | "super-admin") => (buildCspHeader("n", i, { dev: false }).match(/img-src ([^;]+)/) as RegExpMatchArray)[1];
    assert.match(img("dashboard"), /https:\/\/api\.cloudinary\.com/);
    assert.doesNotMatch(img("storefront"), /api\.cloudinary\.com/);
    assert.doesNotMatch(img("super-admin"), /api\.cloudinary\.com/);
  });
});

describe("per-IP limit (10/hour, 30/day, tenant-scoped)", () => {
  it("11th scan within the hour is refused with a retry-after; other tenants and unknown IPs are unaffected", async () => {
    const store = createMemoryStore();
    for (let i = 0; i < 10; i++) assert.equal((await checkDiagnosisIpRateLimit("t1", "1.2.3.4", store)).allowed, true);
    const r = await checkDiagnosisIpRateLimit("t1", "1.2.3.4", store);
    assert.equal(r.allowed, false); assert.ok(r.retryAfterSeconds > 0 && r.retryAfterSeconds <= 3600);
    assert.equal((await checkDiagnosisIpRateLimit("t2", "1.2.3.4", store)).allowed, true);
    assert.equal((await checkDiagnosisIpRateLimit("t1", "5.6.7.8", store)).allowed, true);
    assert.equal((await checkDiagnosisIpRateLimit("t1", "unknown", store)).allowed, true);
    assert.equal((await checkDiagnosisIpRateLimit("t1", null, store)).allowed, true);
  });
  it("cookie clearing (fresh anonymousId every request) does not bypass the IP limit; vendor and cost reserve see only allowed scans", async () => {
    const store = createMemoryStore(); let vendor = 0; let reserved = 0;
    const deps: DiagnosisDeps = {
      kindwise: { identify: async () => { vendor++; return normalizeKindwiseResponse(live("Rust", 0.9)); } },
      rateLimit: async () => ({ allowed: true, retryAfterSeconds: 0 }), // per-session limit never trips: every request has a fresh id
      ipRateLimit: (t, ip) => checkDiagnosisIpRateLimit(t, ip, store),
      costBudget: async () => { reserved++; return { allowed: true }; },
      checkQuota: async () => true, uploadImage: async () => ({ url: "https://c/x", bytes: 1 }), addStorageBytes: async () => undefined,
      withTenant: (async (_t: string, fn: (tx: unknown) => unknown) => fn({ diagnosisRequest: { create: async () => ({ id: "r" }) }, product: { findMany: async () => [], findFirst: async () => null }, diseaseProductMappingRule: { findFirst: async () => null } })) as never,
    };
    const res = [];
    for (let i = 0; i < 14; i++) res.push(await runDiagnosis({ tenantId: "t", identity: { userId: null, anonymousId: "fresh-" + i }, disclaimerAcknowledged: true, files: [mkFile()], clientIp: "9.9.9.9" }, deps));
    assert.equal(res.filter((r) => r.httpStatus === 200).length, 10);
    const blocked = res.filter((r) => r.httpStatus === 429);
    assert.equal(blocked.length, 4); assert.equal(vendor, 10); assert.equal(reserved, 10);
    const b = blocked[0] as { body: { error: string; message: string; retryable: boolean; retryAfterSeconds: number }; headers?: Record<string, string> };
    assert.equal(b.body.error, "rate_limited"); assert.equal(b.body.retryable, true); assert.ok(b.headers?.["Retry-After"]);
    assert.match(b.body.message, /try again in about \d+ (minute|hour)/);
  });
  it("humanWait is plain language", () => {
    assert.equal(humanWait(1), "1 minute"); assert.equal(humanWait(600), "10 minutes"); assert.equal(humanWait(3 * 3600), "3 hours");
    assert.match(DIAGNOSIS_MESSAGES.ipRateLimited(7200), /2 hours/);
  });
});

describe("dedicated error cards", () => {
  const card = (kind: "not_plant" | "limit" | "generic", message = "m") => renderToString(createElement(DiagnoseErrorCard, { message, errorKind: kind, cta: { kind: "support-email", href: "mailto:a@b.co", email: "a@b.co" }, onReset: () => {} }));
  it("not a plant: own title and advice, retake button, never the generic title", () => {
    const h = card("not_plant");
    assert.match(h, /This doesn(&#x27;|')t look like a plant leaf/); assert.match(h, /clear close-up photo of the affected leaf/); assert.match(h, /Take another photo/);
    assert.doesNotMatch(h, /could not complete the scan/);
  });
  it("limit: paused title, shows when to try again, no Try again button", () => {
    const h = card("limit", "This store has used all 30 photo diagnoses included this month. Scanning opens again on 1 December 2026. Until then, please talk to a field officer.");
    assert.match(h, /Scanning is paused for now/); assert.match(h, /1 December 2026/); assert.doesNotMatch(h, /Try again/); assert.match(h, /Talk to a field officer/); assert.doesNotMatch(h, /could not complete the scan/);
  });
  it("generic keeps the old card", () => assert.match(card("generic"), /We could not complete the scan[\s\S]*Try again/));
  it("kind mapping from the API error", () => {
    assert.equal(diagnoseErrorKind(422, { error: "not_a_plant" }), "not_plant");
    for (const e of ["rate_limited", "monthly_cap_reached", "daily_cap_reached"]) assert.equal(diagnoseErrorKind(e === "daily_cap_reached" ? 503 : 429, { error: e }), "limit");
    assert.equal(diagnoseErrorKind(500, { error: "internal_error" }), "generic"); assert.equal(diagnoseErrorKind(502, null), "generic");
  });
});
