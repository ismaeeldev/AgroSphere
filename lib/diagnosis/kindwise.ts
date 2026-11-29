import { getProviderKey, recordCall } from "@/lib/ai/byok/context";
import { categorizeKindwiseDisease } from "./categories";
import { NonRetryableAiError, callWithPolicy, safeJson, type RetryOptions } from "@/lib/ai/resilience";
import { VENDOR_POLICIES } from "@/lib/ai/vendor-policies";

// Module 11.3 - Kindwise crop.health client. INJECTABLE: the route/service take a KindwiseClient, tests pass a
// fake; the real implementation below is the only code that ever talks to the vendor.

export interface KindwiseTreatment {
  description: string | null;
  chemical: string[];
  biological: string[];
  prevention: string[];
}

export interface KindwiseIdentification {
  isPlant: boolean;
  /** Top disease suggestion, or null when Kindwise returned none (healthy / unrecognised). */
  disease: { id: string | null; name: string; categoryId: string; confidence: number } | null;
  treatment: KindwiseTreatment;
  /** True when the top suggestion is Kindwise's own "healthy" class: nothing to treat, never a product match. */
  healthy?: boolean;
  /** Compact evidentiary snapshot stored on DiagnosisRequest.kindwiseResponse (no image URLs). */
  snapshot: Record<string, unknown>;
}

/** Kindwise's "no disease" class comes back as an ordinary suggestion named "healthy" (live-verified 2026-11-16). */
export const HEALTHY_CATEGORY_ID = "healthy";
export const isHealthyName = (name: string): boolean => /^healthy( plant)?$/i.test(name.trim());

export interface KindwiseClient {
  identify(image: { buffer: Buffer; mimeType: string }): Promise<KindwiseIdentification>;
}

export class KindwiseApiError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    /** Response headers (Retry-After) so classifyVendorError can honour them. */
    public readonly headers?: Headers,
  ) {
    super(message);
    this.name = "KindwiseApiError";
  }
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const strList = (v: unknown, max = 8): string[] =>
  Array.isArray(v)
    ? v
        .map(str)
        .filter((s): s is string => !!s)
        .slice(0, max)
        .map((s) => s.slice(0, 600))
    : [];

/** Pure normalizer of a raw crop.health response. Exported for tests. */
export function normalizeKindwiseResponse(raw: unknown): KindwiseIdentification {
  const r = (raw as { result?: Record<string, unknown> } | null)?.result;
  if (!r || typeof r !== "object") throw new KindwiseApiError("Malformed Kindwise response");
  const isPlantObj = r.is_plant as { binary?: unknown; probability?: unknown } | undefined;
  const isPlant = typeof isPlantObj?.binary === "boolean" ? isPlantObj.binary : Number(isPlantObj?.probability ?? 0) >= 0.5;
  const suggestions = ((r.disease as { suggestions?: unknown[] } | undefined)?.suggestions ?? []) as Record<string, unknown>[];
  // A valid probability is a finite number in [0, 1]. Anything else (NaN, a percent like 85, a boolean, a numeric
  // string) is unusable - never clamped into a confident-looking 1.0. If the vendor's first suggestion is unusable
  // the whole result is treated as "no disease identified"; otherwise the highest valid probability wins.
  const list = (Array.isArray(suggestions) ? suggestions : []).filter((s) => !!s && typeof s === "object");
  const validProb = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;
  const usable = (s: Record<string, unknown>) => validProb(s.probability) && !!str(s.name);
  const top = list.length > 0 && usable(list[0])
    ? list.filter(usable).reduce((best, s) => ((s.probability as number) > (best.probability as number) ? s : best), list[0])
    : undefined;
  const empty: KindwiseTreatment = { description: null, chemical: [], biological: [], prevention: [] };
  const snapshot = {
    isPlant,
    suggestions: list.slice(0, 5).map((s) => ({ id: s.id ?? null, name: s.name ?? null, probability: s.probability ?? null })),
  };
  const probability = top?.probability as number;
  const name = str(top?.name);
  if (!top || !name) return { isPlant, disease: null, treatment: empty, snapshot };
  const details = (top.details ?? {}) as Record<string, unknown>;
  const t = (details.treatment ?? {}) as Record<string, unknown>;
  const treatment: KindwiseTreatment = {
    description: str(details.description)?.slice(0, 1500) ?? null,
    chemical: strList(t.chemical),
    biological: strList(t.biological),
    prevention: strList(t.prevention),
  };
  const classification = Array.isArray(details.classification)
    ? (details.classification as unknown[]).map(String).join(" ")
    : str(details.classification);
  const healthy = isHealthyName(name);
  return {
    isPlant,
    healthy,
    disease: {
      id: typeof top.id === "string" ? top.id : null,
      name,
      categoryId: healthy ? HEALTHY_CATEGORY_ID : categorizeKindwiseDisease(name, classification),
      confidence: probability,
    },
    treatment,
    snapshot: { ...snapshot, treatment },
  };
}

const ENDPOINT = "https://crop.kindwise.com/api/v1/identification?details=description,treatment,classification&language=en";

export function createKindwiseClient(
  opts: {
    apiKey?: string;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    /** Test seam: fake sleep/random/now for the retry loop. */
    policyExtra?: Partial<RetryOptions>;
  } = {},
): KindwiseClient {
  return {
    async identify({ buffer, mimeType }) {
      // The resolver is the only key source (R-2): own key, trial pool or demo key; a refusal is a typed ai_misconfigured error.
      const resolved = opts.apiKey ? { key: opts.apiKey, source: "platform_legacy" as const } : await getProviderKey("kindwise");
      const apiKey = resolved.key;
      const doFetch = opts.fetchImpl ?? fetch;
      const body = JSON.stringify({ images: [`data:${mimeType};base64,${buffer.toString("base64")}`] });
      const policy = opts.timeoutMs ? { ...VENDOR_POLICIES.kindwise, timeoutMs: opts.timeoutMs } : VENDOR_POLICIES.kindwise;
      // 5xx / 429 / network / timeout retry (twice) under the kindwise breaker; 4xx and malformed bodies never loop.
      const raw = await callWithPolicy(
        policy,
        async (signal) => {
          const res = await doFetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "application/json", "Api-Key": apiKey }, body, signal });
          if (!res.ok) throw new KindwiseApiError(`Kindwise responded ${res.status}`, res.status, res.headers);
          const text = typeof res.text === "function" ? await res.text() : JSON.stringify(await res.json().catch(() => null));
          const parsed = safeJson<unknown>(text);
          // A 200 with an unusable body is a vendor-contract problem, not a transient one: do not retry.
          if (!parsed.ok) throw new NonRetryableAiError("Kindwise returned unparseable JSON", { code: "ai_validation", httpStatus: 502, vendor: "kindwise" });
          return parsed.value;
        },
        opts.policyExtra,
      );
      recordCall({ provider: "kindwise", model: "identification", feature: "diagnosis", source: resolved.source, usage: null, units: 1 });
      return normalizeKindwiseResponse(raw);
    },
  };
}
