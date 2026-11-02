import { Clock, Headphones, Mail, MapPin, Phone, Search, TrendingUp, Users, type LucideIcon } from "lucide-react";
import { CATEGORY_ICON_MAP } from "@/components/dashboard/categories/category-icon-map";

// Module 7.2 — resolves the lucide icon NAME strings stored in SectionContent bodies (and on
// Category.icon) to components. Reuses Module 6.3's curated category icon map plus the handful of
// extra glyphs the original hardcoded Home sections used (WhyChoose / CropSolutions / Contact), so
// a CMS-authored name can only ever pick from a known, bundled set — never `import * as` the whole
// lucide library, and never an arbitrary string-to-component lookup.
const SECTION_ICON_MAP: Record<string, LucideIcon> = {
  ...CATEGORY_ICON_MAP,
  Clock,
  Headphones,
  Mail,
  MapPin,
  Phone,
  Search,
  TrendingUp,
  Users,
};

export function getSectionIcon(name: string | null | undefined, fallback: LucideIcon): LucideIcon {
  if (!name) return fallback;
  // Own-property check: a CMS-authored name like "constructor" / "toString" must not resolve to an
  // Object.prototype member (rendering `Object` as a component crashes the whole Home page).
  return Object.hasOwn(SECTION_ICON_MAP, name) ? SECTION_ICON_MAP[name] : fallback;
}

/** Module 9.6: the closed icon-name list the Content Editor offers (and the API validates against). */
export const SECTION_ICON_NAMES: string[] = Object.keys(SECTION_ICON_MAP);
