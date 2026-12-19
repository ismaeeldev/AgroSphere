// F-2738: a photo that is not a plant, or whose identification failed at the vendor, is not kept.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { runDiagnosis, type DiagnosisDeps } from "../../lib/diagnosis/service";

const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0]), Buffer.alloc(200, 7), Buffer.from([0xff, 0xd9])]);
const file = () => new File([new Uint8Array(jpg)], "photo.jpg", { type: "image/jpeg" });
const base = { tenantId: "t", identity: { userId: null, anonymousId: "a1" }, disclaimerAcknowledged: true, files: [file()] };

function mk(over: Partial<DiagnosisDeps> = {}) {
  const rows: Array<Record<string, unknown>> = [];
  const destroyed: string[] = [];
  const deps: DiagnosisDeps = {
    kindwise: { identify: async () => ({ isPlant: false, disease: null, treatment: { description: null, chemical: [], biological: [], prevention: [] }, snapshot: {} }) } as never,
    rateLimit: async () => ({ allowed: true, retryAfterSeconds: 0 }),
    costBudget: async () => ({ allowed: true }),
    releaseBudget: async () => undefined,
    checkQuota: async () => true,
    uploadImage: async () => ({ url: "https://res.example/x.jpg", bytes: jpg.length }),
    addStorageBytes: async () => undefined,
    destroyImage: async (url: string) => { destroyed.push(url); },
    withTenant: (async (_t: string, fn: (tx: unknown) => unknown) =>
      fn({
        diagnosisRequest: { create: async ({ data }: { data: Record<string, unknown> }) => { rows.push(data); return { id: "r1" }; } },
        product: { findMany: async () => [], findFirst: async () => null },
        diseaseProductMappingRule: { findFirst: async () => null },
      })) as never,
    ...over,
  };
  return { deps, rows, destroyed };
}

describe("F-2738 photo retention", () => {
  it("not a plant: the stored photo is destroyed and the row keeps no image URL", async () => {
    const { deps, rows, destroyed } = mk();
    const r = await runDiagnosis(base, deps);
    assert.equal(r.httpStatus, 422);
    assert.deepEqual(destroyed, ["https://res.example/x.jpg"]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].imageUrl, null);
    assert.equal(rows[0].status, "failed");
  });

  it("vendor failure: the stored photo is destroyed and the row keeps no image URL", async () => {
    const { deps, rows, destroyed } = mk({
      kindwise: { identify: async () => { throw Object.assign(new Error("down"), { status: 500 }); } } as never,
    });
    const r = await runDiagnosis(base, deps);
    assert.equal(r.httpStatus, 502);
    assert.deepEqual(destroyed, ["https://res.example/x.jpg"]);
    assert.equal(rows[0].imageUrl, null);
  });
});
