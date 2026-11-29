import type { LucideIcon } from "lucide-react";
import {
  Bug,
  ShieldAlert,
  Sprout,
  Sun,
  Droplets,
  Leaf,
  Boxes,
  FlaskConical,
  Trees,
  Wheat,
} from "lucide-react";
import { CATEGORY_ICON_MAP } from "@/components/dashboard/categories/category-icon-map";

function safeImageUrl(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 2048) return null;
  const s = v.trim();
  if (s.length === 0) return null;
  if (/[\u0000-\u001f\u007f\\]/.test(s)) return null;
  if (s.startsWith("/") && !s.startsWith("//")) return s;
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:" ? s : null;
  } catch {
    return null;
  }
}

export type CategoryVisual = {
  image: string;
  Icon: LucideIcon;
  description: string;
  badge: string;
  accent: {
    bg: string;
    border: string;
    text: string;
    glow: string;
  };
};

export function getCategoryVisual(category: {
  name: string;
  description?: string | null;
  icon?: string | null;
  image?: string | null;
}): CategoryVisual {
  const n = category.name.toLowerCase();

  // 1. Photographic Image
  let image = safeImageUrl(category.image);
  if (!image) {
    if (n.includes("insect") || n.includes("pest")) {
      image = "/images/storefront/cat-insect.webp";
    } else if (n.includes("fung") || n.includes("disease") || n.includes("mold") || n.includes("blight")) {
      image = "/images/storefront/cat-fungus.webp";
    } else if (n.includes("herb") || n.includes("weed")) {
      image = "/images/storefront/cat-weed.webp";
    } else if (n.includes("organic") || n.includes("bio")) {
      image = "/images/storefront/cat-organic.webp";
    } else if (n.includes("fert") || n.includes("growth") || n.includes("nutri")) {
      image = "/images/storefront/cat-growth.webp";
    } else {
      image = "/images/storefront/cat-crop.webp";
    }
  }

  // 2. Curated Icon
  let Icon: LucideIcon = Leaf;
  if (category.icon && Object.hasOwn(CATEGORY_ICON_MAP, category.icon)) {
    Icon = CATEGORY_ICON_MAP[category.icon];
  } else {
    if (n.includes("insect") || n.includes("pest")) {
      Icon = Bug;
    } else if (n.includes("fung") || n.includes("disease") || n.includes("mold")) {
      Icon = ShieldAlert;
    } else if (n.includes("herb") || n.includes("weed")) {
      Icon = Sprout;
    } else if (n.includes("organic") || n.includes("bio")) {
      Icon = Sun;
    } else if (n.includes("fert") || n.includes("growth") || n.includes("nutri")) {
      Icon = Droplets;
    } else {
      Icon = Leaf;
    }
  }

  // 3. Informative Agronomy Description
  let description = category.description?.trim();
  if (!description) {
    if (n.includes("insect") || n.includes("pest")) {
      description = "Broad-spectrum pest & insect elimination";
    } else if (n.includes("fung") || n.includes("disease")) {
      description = "Targeted disease, mold & blight protection";
    } else if (n.includes("herb") || n.includes("weed")) {
      description = "Selective & non-selective weed control";
    } else if (n.includes("organic") || n.includes("bio")) {
      description = "Certified natural & biological plant inputs";
    } else if (n.includes("fert") || n.includes("growth") || n.includes("nutri")) {
      description = "Essential macro & micronutrient boosters";
    } else {
      description = "High-efficacy crop protection solutions";
    }
  }

  // 4. Accent Palette & Category Tag
  let badge = "Formulation";
  let accent = {
    bg: "bg-emerald-500/10",
    border: "border-emerald-500/25",
    text: "text-emerald-700",
    glow: "shadow-emerald-500/15",
  };

  if (n.includes("insect") || n.includes("pest")) {
    badge = "Pest Control";
    accent = {
      bg: "bg-amber-500/10",
      border: "border-amber-500/30",
      text: "text-amber-800",
      glow: "shadow-amber-500/20",
    };
  } else if (n.includes("fung") || n.includes("disease")) {
    badge = "Disease Defense";
    accent = {
      bg: "bg-blue-500/10",
      border: "border-blue-500/30",
      text: "text-blue-800",
      glow: "shadow-blue-500/20",
    };
  } else if (n.includes("herb") || n.includes("weed")) {
    badge = "Weed Control";
    accent = {
      bg: "bg-emerald-500/10",
      border: "border-emerald-500/30",
      text: "text-emerald-800",
      glow: "shadow-emerald-500/20",
    };
  } else if (n.includes("organic") || n.includes("bio")) {
    badge = "Bio & Organic";
    accent = {
      bg: "bg-lime-500/10",
      border: "border-lime-500/30",
      text: "text-lime-800",
      glow: "shadow-lime-500/20",
    };
  } else if (n.includes("fert") || n.includes("growth")) {
    badge = "Plant Nutrition";
    accent = {
      bg: "bg-teal-500/10",
      border: "border-teal-500/30",
      text: "text-teal-800",
      glow: "shadow-teal-500/20",
    };
  }

  return { image, Icon, description, badge, accent };
}
