import type { z } from "zod";
import type { EmbedFn } from "@/lib/ai/chat/llm";
import type { RetrieveFn } from "@/lib/ai/chat/retrieval";

// RAG-2 (Module 11.2/11.3 tool-using assistant). Tool contract.
//
// HARD RULES, enforced by construction and by tests:
//  - A tool's zod schema NEVER contains tenantId / userId / customerId. Identity lives only in ToolContext, which the
//    server builds from the session; the model cannot supply or override it.
//  - Schemas are .strict(): an extra key (a model trying to smuggle "tenantId") is an invalid-arguments error.
//  - Every tool is read-only and runs inside withTenantContext (RLS) with an explicit tenantId filter as well.

import { TOOL_NAMES, type ToolName } from "./tool-names";
export { TOOL_NAMES };
export type { ToolName };

export interface ToolContext {
  /** From the resolved storefront tenant. */
  readonly tenantId: string;
  /** From the signed-in customer session; null for anonymous visitors (order_status then answers "log in"). */
  readonly customerId: string | null;
  /** Seams for the document tool (the existing embedding + retrieval functions). */
  readonly embed: EmbedFn;
  readonly retrieve: RetrieveFn;
}

export interface ToolSideEffects {
  /** DocumentChunk ids the answer relied on (ChatMessage.sourceChunkIds). */
  chunkIds?: string[];
  sources?: Array<{ documentId: string; name: string }>;
  products?: Array<{ productId: string; name: string }>;
}

export type ToolOutcome =
  | ({ ok: true; data: unknown; paidCostUsd?: number } & ToolSideEffects)
  | { ok: false; error: string; loginRequired?: boolean };

export interface ToolDef<S extends z.ZodType = z.ZodType> {
  name: ToolName;
  description: string;
  schema: S;
  run(ctx: ToolContext, args: z.infer<S>): Promise<ToolOutcome>;
}

/** What the vendor sees (name + description + JSON schema). */
export interface ToolSpec {
  name: ToolName;
  description: string;
  parameters: Record<string, unknown>;
}
