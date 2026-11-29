// Module 9.6: each entry may carry a `pageKey` (lib/cms/shared.ts PageKey). Entries whose pageKey is one
// of the 3 toggleable pages are filtered out of the navbar when the tenant disables that page.
export const NAV_LINKS: { name: string; href: string; pageKey?: string }[] = [
  { name: "Home", href: "/" },
  { name: "Products", href: "/products" },
  { name: "Nearby Help", href: "/nearby-help", pageKey: "nearby-help" },
  { name: "Farm Results", href: "/case-studies", pageKey: "case-studies" },
  { name: "Precision Dose", href: "/precision-dose", pageKey: "precision-dose" },
  { name: "About", href: "/about", pageKey: "about" }, // SF3: shown only while the About page is published and enabled (layout adds "about" to hiddenPageKeys otherwise)
  // { name: "Contact", href: "#contact" },
];

export const TESTIMONIALS = [
  {
    id: 1,
    name: "Ahmed Khan",
    role: "Wheat Farmer",
    location: "Punjab",
    content: "AgroSphere products helped increase my crop yield significantly. The quality of their pesticides is unmatched.",
    rating: 5,
  },
  {
    id: 2,
    name: "Sarah Jenkins",
    role: "Orchard Owner",
    location: "California",
    content: "The BioGrow Organic Spray has completely transformed how I manage pest control without harming the environment.",
    rating: 5,
  },
  {
    id: 3,
    name: "Rajesh Kumar",
    role: "Rice Cultivator",
    location: "Haryana",
    content: "Fast delivery and expert agriculture support. Their team guided me perfectly on what fungicide to use.",
    rating: 5,
  },
];
