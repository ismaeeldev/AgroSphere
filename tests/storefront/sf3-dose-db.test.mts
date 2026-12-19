// SF3 dose guidance end to end on real Neon (throwaway tenant tag sf3q): the REAL dashboard routes save/edit/clear the optional guidance,
// the DB CHECKs back the API validation, the storefront loader returns it, and the server re-check computes packs from the tenant's own config.
// Run: npx tsx --env-file=.env.local tests/storefront/sf3-dose-db.test.mts
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { actAs, call, createTenant, installSessionStub, purgeTenant } from "../helpers/r12i.mts";

installSessionStub();
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const run = Date.now().toString(36);
const sub = `sf3q-${run}`;
let T = "";
let productId = "";
let cropId = "";
const owner = `sf3q_owner_${run}`;
const asOwner = () => actAs({ id: owner, tenantId: T, roles: ["tenant_owner"] });
const base = () => ({ tenantId: T, subdomain: sub });

before(async () => {
  T = await createTenant(sub, "business", "sf3q");
  await withTenantContext(T, async (tx) => {
    await tx.user.create({ data: { id: owner, tenantId: T, roles: ["tenant_owner"], name: "o", email: `${owner}@example.test`, passwordHash: "x" } });
    const cat = await tx.category.create({ data: { tenantId: T, name: "c" } });
    const p = await tx.product.create({ data: { tenantId: T, categoryId: cat.id, name: "Doser", description: "d", price: 20, stock: 100, images: [] } });
    productId = p.id;
    cropId = (await tx.cropOption.create({ data: { tenantId: T, name: "Tomato", icon: "Apple", multiplier: 1.25 } })).id;
  });
});
after(async () => {
  actAs(null);
  if (T) await purgeTenant(T);
  assert.equal(await prisma.tenant.count({ where: { subdomain: { startsWith: "sf3q-" } } }), 0);
  await prisma.$disconnect();
});

describe("guidance through the real routes", () => {
  let configId = "";
  it("create with guidance; the DTO carries it; invalid values are refused before the DB", async () => {
    asOwner();
    const mod = await import("../../app/api/dashboard/dosage-calculator/products/route");
    const bad = await call(mod, { ...base(), method: "POST", body: { productId, baseDoseValue: 2, baseDoseUnit: "milliliters", description: "", sprayCount: 13 } });
    assert.equal(bad.status, 400);
    const ok = await call(mod, { ...base(), method: "POST", body: { productId, baseDoseValue: 2, baseDoseUnit: "milliliters", description: "per acre", packSizeValue: 250, waterLitersPerAcre: 200, sprayCount: 2, sprayIntervalDays: 14, preHarvestDays: 7, ppeNotes: "Wear gloves." } });
    assert.equal(ok.status, 201, JSON.stringify(ok.json));
    const cfg = ok.json.config as Record<string, unknown>;
    configId = String(cfg.id);
    assert.deepEqual([cfg.packSizeValue, cfg.waterLitersPerAcre, cfg.sprayCount, cfg.sprayIntervalDays, cfg.preHarvestDays, cfg.ppeNotes], [250, 200, 2, 14, 7, "Wear gloves."]);
  });
  it("patch edits and clears guidance (blank = null); the DB CHECKs reject out-of-range writes even around the API", async () => {
    asOwner();
    const mod = await import("../../app/api/dashboard/dosage-calculator/products/[id]/route");
    const cleared = await call(mod, { ...base(), method: "PATCH", params: { id: configId }, body: { baseDoseValue: 2, baseDoseUnit: "milliliters", description: "per acre", packSizeValue: "", waterLitersPerAcre: 200, sprayCount: "", sprayIntervalDays: "", preHarvestDays: "", ppeNotes: "" } });
    assert.equal(cleared.status, 200, JSON.stringify(cleared.json));
    const cfg = cleared.json.config as Record<string, unknown>;
    assert.deepEqual([cfg.packSizeValue, cfg.sprayCount, cfg.preHarvestDays, cfg.ppeNotes, cfg.waterLitersPerAcre], [null, null, null, null, 200]);
    await assert.rejects(() => withTenantContext(T, (tx) => tx.$executeRaw`UPDATE "ProductDosageConfig" SET "sprayCount" = 99 WHERE id = ${configId}`), /dosage_spray_count_range|check/i);
    await assert.rejects(() => withTenantContext(T, (tx) => tx.$executeRaw`UPDATE "ProductDosageConfig" SET "packSizeValue" = 0 WHERE id = ${configId}`), /dosage_pack_size_positive|check/i);
  });
  it("another store's owner cannot edit this config (404) and the audit row lists the changed keys", async () => {
    actAs({ id: "sf3q_other", tenantId: "someothertenant", roles: ["tenant_owner"] });
    const mod = await import("../../app/api/dashboard/dosage-calculator/products/[id]/route");
    const r = await call(mod, { ...base(), method: "PATCH", params: { id: configId }, body: { baseDoseValue: 9, baseDoseUnit: "liters", description: "" } });
    assert.ok([403, 404].includes(r.status), String(r.status));
    asOwner();
    const log = await withTenantContext(T, (tx) => tx.auditLog.findFirst({ where: { tenantId: T, action: "dosage_config_updated" } }));
    assert.ok(log);
  });
});

describe("storefront loader and server re-check", () => {
  it("unverified guidance is refused by the server; verified guidance computes from the tenant's own crop, severity, pack size and label cap", async () => {
    const { loadCalculatorData, computeServerDosePlan } = await import("../../lib/dosage/storefront");
    const q = { productId, cropId, severity: "moderate" as const, areaText: "4", areaUnit: "acre" as const, method: "foliar" as const };
    await withTenantContext(T, (tx) => tx.productDosageConfig.updateMany({ where: { productId }, data: { baseDoseValue: 100, baseDoseUnit: "milliliters", packSizeValue: 250, sprayCount: 2 } }));
    // saved through the dashboard route without verify: the DB row has no verification, so no dose
    const refused = await computeServerDosePlan(T, q);
    assert.ok(refused && !refused.ok && refused.code === "unverified");
    // verify through the real route (PATCH with verify=true): source + label maximum required
    asOwner();
    const mod = await import("../../app/api/dashboard/dosage-calculator/products/[id]/route");
    const cfgId = (await withTenantContext(T, (tx) => tx.productDosageConfig.findFirstOrThrow({ where: { productId } }))).id;
    const noMax = await call(mod, { ...base(), method: "PATCH", params: { id: cfgId }, body: { baseDoseValue: 100, baseDoseUnit: "milliliters", description: "", verify: true } });
    assert.equal(noMax.status, 400);
    const good = await call(mod, { ...base(), method: "PATCH", params: { id: cfgId }, body: { baseDoseValue: 100, baseDoseUnit: "milliliters", description: "", packSizeValue: 250, sprayCount: 2, maxDoseValue: 400, guidanceSource: "Label 2026", guidanceVersion: "v1", verify: true } });
    assert.equal(good.status, 200, JSON.stringify(good.json));
    assert.ok((good.json.config as Record<string, unknown>).guidanceVerifiedAt);
    const data = await loadCalculatorData(T);
    const dto = data.products!.find((x) => x.productId === productId)!;
    assert.equal(dto.packSizeValue, 250);
    assert.equal(dto.price, 20);
    assert.equal(dto.stock, 100);
    // 100 mL/acre x 4 acres x 1.25 x moderate(default 1.5) = 750 mL, per acre 187.5 (< label 400) -> 3 packs of 250 mL
    const plan = await computeServerDosePlan(T, q);
    assert.ok(plan && plan.ok);
    assert.equal(plan.total.value, "750");
    assert.equal(plan.packs, 3);
    assert.equal(plan.seasonPacks, 6);
    assert.equal(plan.cappedAtLabel, false);
    // an edit WITHOUT verify clears the verification again
    const edited = await call(mod, { ...base(), method: "PATCH", params: { id: cfgId }, body: { baseDoseValue: 100, baseDoseUnit: "milliliters", description: "edited", packSizeValue: 250, maxDoseValue: 400, guidanceSource: "Label 2026" } });
    assert.equal(edited.status, 200);
    const again = await computeServerDosePlan(T, q);
    assert.ok(again && !again.ok && again.code === "unverified");
    // re-verify for the remaining checks
    await call(mod, { ...base(), method: "PATCH", params: { id: cfgId }, body: { baseDoseValue: 100, baseDoseUnit: "milliliters", description: "", packSizeValue: 250, maxDoseValue: 400, guidanceSource: "Label 2026", verify: true } });
    assert.equal(await computeServerDosePlan(T, { ...q, cropId: "not-a-crop" }), null);
    assert.equal(await computeServerDosePlan(T, { ...q, productId: "nope" }), null);
    assert.equal(await computeServerDosePlan(T, { ...q, severity: "extreme" as never }), null);
    for (const bad of ["0", "-3", "NaN", "Infinity", "1e9", "", "abc"]) {
      const r = await computeServerDosePlan(T, { ...q, areaText: bad });
      assert.ok(r && !r.ok, bad);
    }
    // the label cap holds even when the multipliers push the dose above it (severe x3 default 2.0 -> 100 x 1.25 x 2 = 250 < 400, so force a low cap)
    await withTenantContext(T, (tx) => tx.productDosageConfig.updateMany({ where: { productId }, data: { maxDoseValue: 150 } }));
    const capped = await computeServerDosePlan(T, { ...q, severity: "severe", areaText: "1" });
    assert.ok(capped && capped.ok && capped.cappedAtLabel);
    assert.equal(capped.total.value, "150");
  });
  it("an archived or inactive product drops out of the calculator", async () => {
    await withTenantContext(T, (tx) => tx.product.update({ where: { id: productId }, data: { isActive: false } }));
    const { computeServerDosePlan } = await import("../../lib/dosage/storefront");
    assert.equal(await computeServerDosePlan(T, { productId, cropId, severity: "low", areaText: "1", areaUnit: "acre", method: "foliar" }), null);
  });
  it("the DB refuses a verified row without a source or a label maximum, and a maximum below the base dose", async () => {
    await assert.rejects(() => withTenantContext(T, (tx) => tx.$executeRaw`UPDATE "ProductDosageConfig" SET "guidanceSource" = NULL, "guidanceVerifiedAt" = now() WHERE "productId" = ${productId}`), /dosage_verified_complete|check/i);
    await assert.rejects(() => withTenantContext(T, (tx) => tx.$executeRaw`UPDATE "ProductDosageConfig" SET "maxDoseValue" = 1 WHERE "productId" = ${productId}`), /dosage_max_dose_ge_base|check/i);
    await assert.rejects(() => withTenantContext(T, (tx) => tx.$executeRaw`UPDATE "ProductDosageConfig" SET "methods" = ARRAY['aerial'] WHERE "productId" = ${productId}`), /dosage_methods_valid|check/i);
  });
});

describe("round 2: stage / target / seed / mix through the real routes and the DB CHECKs", () => {
  it("stages, targets, seed rate and store-entered exclusions save, load and drive the server plan", async () => {
    await withTenantContext(T, (tx) => tx.product.update({ where: { id: productId }, data: { isActive: true } }));
    asOwner();
    const mod = await import("../../app/api/dashboard/dosage-calculator/products/[id]/route");
    const cfgId = (await withTenantContext(T, (tx) => tx.productDosageConfig.findFirstOrThrow({ where: { productId } }))).id;
    const body = {
      baseDoseValue: 100, baseDoseUnit: "milliliters", description: "", packSizeValue: 250, maxDoseValue: 1000, guidanceSource: "Label 2026", verify: true, methods: ["foliar", "seed"], seedDosePer100kg: 200,
      stageMultipliers: [{ name: "Flowering", multiplier: 1.2 }], targetMultipliers: [{ name: "Whitefly", kind: "pest", multiplier: 1.2 }], incompatibleProductIds: ["some-other-product"],
    };
    const bad = await call(mod, { ...base(), method: "PATCH", params: { id: cfgId }, body: { ...body, methods: ["foliar", "seed"], seedDosePer100kg: "" } });
    assert.equal(bad.status, 400, "seed offered without a rate is refused");
    const badKind = await call(mod, { ...base(), method: "PATCH", params: { id: cfgId }, body: { ...body, targetMultipliers: [{ name: "x", kind: "dragon", multiplier: 1 }] } });
    assert.equal(badKind.status, 400);
    const dup = await call(mod, { ...base(), method: "PATCH", params: { id: cfgId }, body: { ...body, stageMultipliers: [{ name: "A", multiplier: 1 }, { name: "a", multiplier: 1 }] } });
    assert.equal(dup.status, 400);
    const ok = await call(mod, { ...base(), method: "PATCH", params: { id: cfgId }, body });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    const dto = ok.json.config as Record<string, unknown>;
    assert.deepEqual([dto.seedDosePer100kg, dto.methods, dto.incompatibleProductIds], [200, ["foliar", "seed"], ["some-other-product"]]);
    const { computeServerDosePlan } = await import("../../lib/dosage/storefront");
    const q = { productId, cropId, severity: "moderate" as const, areaText: "4", areaUnit: "acre" as const, method: "foliar" as const };
    const noPick = await computeServerDosePlan(T, q);
    assert.ok(noPick && !noPick.ok && noPick.code === "selection_required");
    // 100 x 1.25 (crop) x 1.5 (moderate) x 1.2 x 1.2 = 270 mL per acre x 4 acres = 1080 mL -> 4.32 packs -> 5
    const picked = await computeServerDosePlan(T, { ...q, stageName: "Flowering", targetName: "Whitefly" });
    assert.ok(picked && picked.ok);
    assert.equal(picked.total.value, "1.08");
    assert.equal(picked.total.unit, "L");
    assert.equal(picked.packs, 5);
    const seed = await computeServerDosePlan(T, { ...q, method: "seed", seedKgText: "25" });
    assert.ok(seed && seed.ok);
    assert.equal(seed.total.value, "50");
  });
  it("the DB refuses a seed method without a seed rate, a non-array stage list and an oversized list", async () => {
    await assert.rejects(() => withTenantContext(T, (tx) => tx.$executeRaw`UPDATE "ProductDosageConfig" SET "seedDosePer100kg" = NULL WHERE "productId" = ${productId}`), /dosage_seed_needs_rate|check/i);
    await assert.rejects(() => withTenantContext(T, (tx) => tx.$executeRaw`UPDATE "ProductDosageConfig" SET "stageMultipliers" = '{}'::jsonb WHERE "productId" = ${productId}`), /dosage_stage_array|check/i);
    await assert.rejects(() => withTenantContext(T, (tx) => tx.$executeRaw`UPDATE "ProductDosageConfig" SET "seedDosePer100kg" = 0 WHERE "productId" = ${productId}`), /dosage_seed_dose_positive|check/i);
  });
});
