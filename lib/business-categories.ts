// Controlled taxonomy per SRS 0.6's businessCategory field spec: "string (controlled taxonomy,
// e.g. 'Pesticide Manufacturer,' 'Agri-Input Distributor,' 'Fertilizer Producer')" — the SRS
// gives 3 illustrative examples, not an exhaustive fixed list, and the schema stores this as a
// plain String (not a Prisma enum). This file is this project's own judgment call for a
// reasonable, closed dropdown list a real applicant can pick from — extend this list, not the
// schema, if a new category is needed later (editable post-approval per SRS 0.6's own note).
export const BUSINESS_CATEGORIES = [
  "Pesticide Manufacturer",
  "Agri-Input Distributor",
  "Fertilizer Producer",
  "Seed Supplier",
  "Crop Protection Retailer",
  "Agricultural Cooperative",
  "Other",
] as const;
