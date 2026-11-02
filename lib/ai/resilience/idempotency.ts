import { createHash } from "node:crypto";

type Part = string | number | boolean | null | undefined | readonly Part[] | { readonly [k: string]: Part };

function canonical(p: Part): string {
  if (p === undefined || p === null) return "null";
  if (Array.isArray(p)) return `[${(p as readonly Part[]).map(canonical).join(",")}]`;
  if (typeof p === "object") {
    const o = p as { readonly [k: string]: Part };
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(p);
}

/** Stable key (sha256, 32 hex chars) for deduplicating AI side effects. Object key order is irrelevant. */
export function idempotencyKey(...parts: Part[]): string {
  return createHash("sha256").update(canonical(parts)).digest("hex").slice(0, 32);
}
