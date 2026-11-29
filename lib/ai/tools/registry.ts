import { z } from "zod";
import { ALL_TOOLS, TOOL_BY_NAME } from "./definitions";
import { wrapToolError, wrapToolOutput } from "./untrusted";
import { isToolName } from "./tool-names";
import { TOOL_LABELS } from "./tool-labels";
import { TOOL_NAMES, type ToolContext, type ToolName, type ToolOutcome, type ToolSideEffects, type ToolSpec } from "./types";

export { TOOL_NAMES };
export type { ToolName };

export { isToolName };
export { TOOL_LABELS };

/** Parses the stored disabled list defensively (unknown names are dropped, never trusted). */
export function parseDisabledTools(raw: unknown): ToolName[] {
  return Array.isArray(raw) ? raw.filter(isToolName) : [];
}

/** The tools this tenant has on (default: all). */
export function enabledToolNames(disabled: readonly string[] | null | undefined): ToolName[] {
  const off = new Set(disabled ?? []);
  return TOOL_NAMES.filter((n) => !off.has(n));
}

/** Vendor-facing definitions (JSON Schema generated from the zod schemas, which carry no identity fields). */
export function toolSpecs(enabled: readonly ToolName[]): ToolSpec[] {
  return enabled.flatMap((name) => {
    const def = TOOL_BY_NAME.get(name);
    if (!def) return [];
    const json = z.toJSONSchema(def.schema, { target: "draft-7", io: "input", unrepresentable: "any" }) as Record<string, unknown>;
    delete json.$schema;
    return [{ name, description: def.description, parameters: json }];
  });
}

export interface ToolRun {
  name: string;
  ok: boolean;
  /** The envelope given to the model (sanitised, capped, wrapped). */
  modelText: string;
  effects: ToolSideEffects;
  paidCostUsd: number;
  loginRequired: boolean;
  /** Why it failed, for logs/tests (never sent to the model verbatim beyond the safe message). */
  reason?: "unknown_tool" | "disabled" | "bad_json" | "bad_args" | "exception" | "tool_error" | "timeout";
}

const EMPTY: ToolSideEffects = {};
export const TOOL_TIMEOUT_MS = 8_000;
class ToolTimeout extends Error {}

/**
 * Executes one model-requested tool call safely. NEVER throws: an unknown / disabled tool, malformed JSON, schema
 * violation (including smuggled identity keys, the schemas are strict) or a thrown exception becomes a short error
 * envelope for the model. The caller counts every call toward the step limit.
 */
export async function executeToolCall(
  ctx: ToolContext,
  enabled: readonly ToolName[],
  call: { name: string; rawArgs: string },
  opts: { timeoutMs?: number } = {},
): Promise<ToolRun> {
  const fail = (reason: NonNullable<ToolRun["reason"]>, message: string): ToolRun => ({
    name: call.name,
    ok: false,
    modelText: wrapToolError(isToolName(call.name) ? call.name : "unknown", message),
    effects: EMPTY,
    paidCostUsd: 0,
    loginRequired: false,
    reason,
  });
  if (!isToolName(call.name) || !TOOL_BY_NAME.has(call.name)) return fail("unknown_tool", "Unknown tool. Use only the tools you were given.");
  if (!enabled.includes(call.name)) return fail("disabled", "This tool is not available in this store.");
  const def = TOOL_BY_NAME.get(call.name)!;
  let parsedJson: unknown;
  try {
    parsedJson = call.rawArgs.trim() === "" ? {} : JSON.parse(call.rawArgs);
  } catch {
    return fail("bad_json", "Arguments were not valid JSON. Call the tool again with a valid JSON object.");
  }
  const parsed = def.schema.safeParse(parsedJson);
  if (!parsed.success) {
    // Paths and messages only: never echo the offending values back.
    const issues = parsed.error.issues.slice(0, 4).map((i) => `${i.path.join(".") || "arguments"}: ${i.message}`.slice(0, 120));
    return fail("bad_args", `Invalid arguments (${issues.join("; ")}).`);
  }
  let outcome: ToolOutcome;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // A hung database / vendor call must not eat the whole turn budget: every tool is bounded.
    outcome = await Promise.race([
      def.run(ctx, parsed.data as never),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new ToolTimeout()), opts.timeoutMs ?? TOOL_TIMEOUT_MS);
      }),
    ]);
  } catch (err) {
    if (err instanceof ToolTimeout) return fail("timeout", "The tool took too long. Tell the farmer you could not look that up right now.");
    console.error(`[ai-tools] ${call.name} threw`, (err as Error)?.message);
    return fail("exception", "The tool failed. Tell the farmer you could not look that up right now.");
  } finally {
    clearTimeout(timer);
  }
  if (!outcome.ok)
    return {
      name: call.name,
      ok: false,
      modelText: wrapToolError(call.name, outcome.error),
      effects: EMPTY,
      paidCostUsd: 0,
      loginRequired: outcome.loginRequired === true,
      reason: "tool_error",
    };
  return {
    name: call.name,
    ok: true,
    modelText: wrapToolOutput(call.name, outcome.data),
    effects: { chunkIds: outcome.chunkIds, sources: outcome.sources, products: outcome.products },
    paidCostUsd: outcome.paidCostUsd ?? 0,
    loginRequired: false,
  };
}

export const REGISTERED_TOOLS = ALL_TOOLS;
