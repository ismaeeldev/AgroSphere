import { getBlockDefinition } from "@/lib/cms/blocks/registry";

// Editor-side icon NAME per block type. The registry's `icon` is the default; where two types share one (the registry is owned by the CMS module) the
// editor overrides it here so every block has a unique glyph. BlockIcon maps the name to a lucide component.
const OVERRIDE: Readonly<Record<string, string>> = { "cta-banner": "flag", banner: "panel-top" };

export function blockIconName(type: string): string {
  return OVERRIDE[type] ?? getBlockDefinition(type)?.icon ?? "";
}
