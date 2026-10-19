// Default catalog seed data — per SRS 2.5.3/5.22.2, the same 5 categories and starter products
// every newly approved tenant (and the permanent demo tenant) is seeded with.
//
// The 5 category names below are NOT taken from data/categories.ts (that file's 6 category names
// — "Insect Control," "Weed Control," etc. — do not match SRS 5.22.2's required list at all,
// aside from "Organic Crop Care," and appear to be stale/unrelated to the actual catalog).
// data/products.ts's own `category` string field already uses exactly SRS's 5 required names
// (Insecticides, Fungicides, Organic Crop Care, Herbicides, Fertilizers) consistently across all
// 10 products, so that field is the authoritative source for category names here, per this
// sub-module's own Master Prompt instruction to derive names from products.ts when a dedicated
// categories file doesn't actually line up.
//
// Every product below is a realistic migration of data/products.ts's existing 10 mock products —
// not invented placeholder data — with `sku`/`roleTag`/`regulatoryClass` added since the original
// mock data never had those fields. None of the original 10 products are restricted_use (the mock
// dataset never tagged any product this way), so no isActive=false gating is needed here — see
// 2.7's own testing prompt item 9.

export type DefaultCategorySeed = {
  name: string;
  description: string;
  icon: string;
};

export type DefaultProductSeed = {
  categoryName: string;
  name: string;
  description: string;
  price: string; // Decimal — passed as a string to avoid float-precision surprises
  sku: string;
  roleTag: "pest" | "fungal" | "growth" | "weed";
  stock: number;
  rating: string;
  images: string[];
};

export const DEFAULT_CATEGORIES: DefaultCategorySeed[] = [
  {
    name: "Insecticides",
    description: "Protect your crops from harmful insects and pests.",
    icon: "Bug",
  },
  {
    name: "Fungicides",
    description: "Prevent and cure fungal diseases in plants.",
    icon: "ShieldAlert",
  },
  {
    name: "Organic Crop Care",
    description: "Bio-based, eco-friendly solutions for sustainable farming.",
    icon: "Sun",
  },
  {
    name: "Herbicides",
    description: "Effective weed control for healthier crop growth.",
    icon: "Sprout",
  },
  {
    name: "Fertilizers",
    description: "Essential nutrients for maximum yield and root development.",
    icon: "Leaf",
  },
];

export const DEFAULT_PRODUCTS: DefaultProductSeed[] = [
  // Insecticides (from data/products.ts: prod-1, prod-4, prod-9)
  {
    categoryName: "Insecticides",
    name: "AgriShield Pro",
    description: "Premium broad-spectrum insecticide for complete pest control.",
    price: "29.99",
    sku: "AGR-INS-001",
    roleTag: "pest",
    stock: 120,
    rating: "5.00",
    images: ["/images/products/agrishield.png"],
  },
  {
    categoryName: "Insecticides",
    name: "PestKill Ultra",
    description: "Fast-acting pest elimination solution.",
    price: "19.99",
    sku: "AGR-INS-002",
    roleTag: "pest",
    stock: 150,
    rating: "4.70",
    images: ["/images/products/pestKill.png"],
  },
  {
    categoryName: "Insecticides",
    name: "MiteGuard Supreme",
    description: "Specialized formula targeting spider mites and aphids.",
    price: "32.99",
    sku: "AGR-INS-003",
    roleTag: "pest",
    stock: 90,
    rating: "4.70",
    images: ["/images/products/pestKill.png"],
  },

  // Fungicides (from data/products.ts: prod-2, prod-10)
  {
    categoryName: "Fungicides",
    name: "CropGuard Max",
    description: "Advanced fungal protection ensuring healthier leaf canopy.",
    price: "45.50",
    sku: "AGR-FUN-001",
    roleTag: "fungal",
    stock: 100,
    rating: "4.80",
    images: ["/images/products/cropGuard.png"],
  },
  {
    categoryName: "Fungicides",
    name: "FungiClear Soil",
    description: "Soil-drench fungicide preventing root rot and damping off.",
    price: "28.50",
    sku: "AGR-FUN-002",
    roleTag: "fungal",
    stock: 85,
    rating: "4.60",
    images: ["/images/products/cropGuard.png"],
  },

  // Organic Crop Care (from data/products.ts: prod-3, prod-7)
  {
    categoryName: "Organic Crop Care",
    name: "BioGrow Spray",
    description: "Eco-friendly nutrient spray for organic farming enthusiasts.",
    price: "34.00",
    sku: "AGR-ORG-001",
    roleTag: "growth",
    stock: 110,
    rating: "4.90",
    images: ["/images/products/bioGrow.png"],
  },
  {
    categoryName: "Organic Crop Care",
    name: "LeafShine Organic",
    description: "100% natural leaf polish and mild insect repellent.",
    price: "15.00",
    sku: "AGR-ORG-002",
    roleTag: "growth",
    stock: 140,
    rating: "4.50",
    images: ["/images/products/cropGuard.png"],
  },

  // Herbicides (from data/products.ts: prod-5)
  {
    categoryName: "Herbicides",
    name: "WeedMaster Pro",
    description: "Selective herbicide for rapid weed control without harming crops.",
    price: "24.50",
    sku: "AGR-HRB-001",
    roleTag: "weed",
    stock: 95,
    rating: "4.60",
    images: ["/images/products/agrishield.png"],
  },

  // Fertilizers (from data/products.ts: prod-6, prod-8)
  {
    categoryName: "Fertilizers",
    name: "RootBoost X",
    description: "Deep soil nutrient blend for explosive root development.",
    price: "39.99",
    sku: "AGR-FRT-001",
    roleTag: "growth",
    stock: 105,
    rating: "4.90",
    images: ["/images/products/bioGrow.png"],
  },
  {
    categoryName: "Fertilizers",
    name: "HydroNutrient Aqua",
    description: "Liquid fertilizer optimized for hydroponic and drip systems.",
    price: "45.00",
    sku: "AGR-FRT-002",
    roleTag: "growth",
    stock: 80,
    rating: "4.80",
    images: ["/images/products/bioGrow.png"],
  },
];
