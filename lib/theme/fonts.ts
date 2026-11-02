import { Lora } from "next/font/google";
import type { FontValue } from "./font-options";

// Module 9.6 - Lora is the only face NOT already loaded platform-wide (Geist + Inter are in the root
// layout). `preload: false` keeps it out of every storefront's <head> preload list; the @font-face
// rule is only fetched by the browser when a tenant's override actually references the family.
const lora = Lora({ subsets: ["latin"], display: "swap", preload: false });

/** CSS font-family for a tenant font choice, or null when the platform default must be left alone. */
export function fontFamilyCss(value: FontValue | string): string | null {
  switch (value) {
    case "inter":
      return "var(--font-inter), system-ui, -apple-system, sans-serif";
    case "lora":
      return `${lora.style.fontFamily}, Georgia, serif`;
    default:
      return null; // geist-sans = the platform stack, no override emitted
  }
}
