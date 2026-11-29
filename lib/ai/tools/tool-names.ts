// Client-safe tool names (no server imports): shared by the dashboard settings, chat logs and the server registry.
export const TOOL_NAMES = [
  "search_documents",
  "search_products",
  "check_stock",
  "order_status",
  "dose_calculator",
  "nearby_field_officer",
] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

export function isToolName(v: unknown): v is ToolName {
  return typeof v === "string" && (TOOL_NAMES as readonly string[]).includes(v);
}
