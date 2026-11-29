import type { ToolName } from "./tool-names";

// Client-safe labels for the dashboard "Smart assistant (tools)" list and the chat logs.
export const TOOL_LABELS: Record<ToolName, { label: string; hint: string }> = {
  search_documents: { label: "Search documents", hint: "Answers from your uploaded documents." },
  search_products: { label: "Search products", hint: "Finds live products with price and stock status." },
  check_stock: { label: "Check stock", hint: "Tells a farmer whether one product is in stock." },
  order_status: { label: "Order status", hint: "A logged-in customer can ask about their own orders only." },
  dose_calculator: { label: "Dose calculator", hint: "Uses your dosage, crop and severity settings." },
  nearby_field_officer: { label: "Field officers", hint: "Lists officers by name and speciality, never phone numbers." },
};
