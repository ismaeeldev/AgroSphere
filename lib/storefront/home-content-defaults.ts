// Module 7.2 — the GLOBAL default content for every pure-content section of the Storefront Home
// page (`/`). Single source of truth for two consumers:
//
//  1. lib/tenant-content-seed.ts (Module 5.2's approval-time seed) writes one tenant-owned
//     SectionContent row per entry below, so every newly-approved tenant starts with a complete
//     Home page row set.
//  2. lib/storefront/home-content.ts falls back to the matching entry when a tenant's row for a
//     section is genuinely MISSING at render time (a seed gap / provisioning race) — SRS 4.2's
//     "never a blank gap" rule — and logs a warning naming the tenant + section, so a real seed
//     gap is surfaced rather than silently masked.
//
// Copy is the pre-migration single-tenant Home page's own hardcoded JSX text, de-branded: every
// literal "AgroSphere" became the `{{storeName}}` token, which the read side replaces with the
// tenant's own name (Tenant.name) — a tenant storefront is not the AgroSphere platform. Two
// deliberate departures from the original copy, both to avoid seeding claims that would be false
// for a real tenant: the Hero stat bubble no longer asserts "+32% Yield / 15+ Regions", and the
// Contact section no longer lists the original's fictional HQ address / phone / email (a farmer
// would call a number that does not exist). Tenants edit all of this in Module 9's CMS editor.
//
// Storage convention (SectionContent has only headline/subheadline/body/imageUrl): `headline` is
// the section's h2/h1, `subheadline` its intro paragraph, `imageUrl` its image (Hero only), and
// `body` a JSON object carrying the section's structured extras (eyebrow, highlighted headline
// fragment, list items). `highlight` must be a substring of `headline`; the renderer colors it.

export const HOME_PAGE_KEY = "home";
export const HOME_LOCALE = "en";
export const STORE_NAME_TOKEN = "{{storeName}}";

export type HeroBody = {
  eyebrow: string;
  highlight: string;
  primaryCtaLabel: string;
  secondaryCtaLabel: string;
  badgeTitle: string;
  badgeSubtitle: string;
  stats: { value: string; label: string }[];
};

export type IconItem = { icon: string; title: string; description: string };

export type WhyChooseBody = { eyebrow: string; highlight: string; items: IconItem[] };

export type CropSolutionsBody = { highlight: string; items: { icon: string; label: string }[] };

export type TestimonialItem = {
  name: string;
  role: string;
  location: string;
  problem: string;
  solution: string;
  quote: string;
  resultValue: string;
  resultLabel: string;
  product: string;
  tag: string;
};

export type TestimonialsBody = { eyebrow: string; highlight: string; items: TestimonialItem[] };

export type ChatFaqBody = {
  eyebrow: string;
  highlight: string;
  assistantName: string;
  welcomeMessage: string;
  items: { question: string; answer: string }[];
};

export type NewsletterBody = {
  eyebrow: string;
  highlight: string;
  trustLine: string;
  placeholder: string;
  buttonLabel: string;
  finePrint: string;
};

export type ContactBody = {
  eyebrow: string;
  highlight: string;
  formTitle: string;
  details: { icon: string; title: string; value: string }[];
};

export type HomeSectionBodies = {
  hero: HeroBody;
  "why-choose": WhyChooseBody;
  "crop-solutions": CropSolutionsBody;
  testimonials: TestimonialsBody;
  "chat-faq": ChatFaqBody;
  newsletter: NewsletterBody;
  contact: ContactBody;
};

export type HomeSectionKey = keyof HomeSectionBodies;

export type HomeSectionDefault<K extends HomeSectionKey> = {
  sectionKey: K;
  order: number;
  headline: string;
  subheadline: string;
  imageUrl: string | null;
  body: HomeSectionBodies[K];
};

type HomeSectionDefaults = { [K in HomeSectionKey]: HomeSectionDefault<K> };

// `order` mirrors the page's real render sequence (Hero → [Categories → Products → WhyChoose]
// inside ScrollStack → CropSolutions → Testimonials → ChatFAQ → Newsletter → Contact); gaps at 1/2
// are Categories/Products, which are live Category/Product data, not SectionContent.
export const HOME_SECTION_DEFAULTS: HomeSectionDefaults = {
  hero: {
    sectionKey: "hero",
    order: 0,
    headline: "Smart Crop Protection for Modern Agriculture",
    subheadline:
      "{{storeName}} provides trusted pesticide and crop protection solutions that help farmers grow healthier, stronger yields.",
    imageUrl: "/hero_image.png",
    body: {
      eyebrow: "Certified Crop Protection",
      highlight: "Agriculture",
      primaryCtaLabel: "Explore Products",
      secondaryCtaLabel: "View Categories",
      badgeTitle: "100% Certified",
      badgeSubtitle: "Quality Assured",
      stats: [
        { value: "Lab-tested", label: "Certified formulas" },
        { value: "Expert help", label: "Agronomy support" },
      ],
    },
  },
  "why-choose": {
    sectionKey: "why-choose",
    order: 3,
    headline: "Why Choose {{storeName}}",
    subheadline: "",
    imageUrl: null,
    body: {
      eyebrow: "Our Guarantee",
      highlight: "{{storeName}}",
      items: [
        {
          icon: "ShieldCheck",
          title: "Certified Crop Protection",
          description: "Genuine, lab-tested agriculture chemicals that protect your long-term soil health.",
        },
        {
          icon: "Truck",
          title: "Fast Delivery",
          description: "Reliable delivery straight to farming districts, so treatments arrive when you need them.",
        },
        {
          icon: "Headphones",
          title: "Expert Agriculture Support",
          description: "Agronomists on hand to help you choose the right product and mixture for your crop.",
        },
        {
          icon: "Users",
          title: "Trusted by Farmers",
          description: "Built around the crop protection standards working farmers rely on every season.",
        },
      ],
    },
  },
  "crop-solutions": {
    sectionKey: "crop-solutions",
    order: 4,
    headline: "Find the Right Solution for Your Crop Disease",
    subheadline:
      "Select your specific agricultural challenge, and we'll guide you to the tested solutions farmers trust.",
    imageUrl: null,
    body: {
      highlight: "Disease",
      items: [
        { icon: "Bug", label: "Insect Control" },
        { icon: "Sprout", label: "Weed Control" },
        { icon: "Droplets", label: "Fungal Diseases" },
        { icon: "Search", label: "Browse All" },
      ],
    },
  },
  testimonials: {
    sectionKey: "testimonials",
    order: 5,
    headline: "Farmers Who Transformed Their Fields",
    subheadline: "Not just reviews — case studies from growers who solved specific crop problems.",
    imageUrl: null,
    body: {
      eyebrow: "Real Stories",
      highlight: "Transformed Their Fields",
      items: [
        {
          name: "Ahmed Khan",
          role: "Wheat Farmer",
          location: "Punjab, PK",
          problem:
            "Persistent aphid infestation was destroying nearly half my wheat crop every season. Conventional sprays weren't working.",
          solution: "Switched to AgriShield Pro and applied the recommended foliar spray dosage on schedule.",
          quote: "After switching to {{storeName}}, our crop yield increased by 32% in a single season. I couldn't believe the difference.",
          resultValue: "+32%",
          resultLabel: "Yield Increase",
          product: "AgriShield Pro",
          tag: "Pest Control",
        },
        {
          name: "Sarah Jenkins",
          role: "Orchard Owner",
          location: "California, US",
          problem:
            "Fungal blight was spreading across my apple orchard and I was reluctant to use harsh chemicals on organic-certified land.",
          solution: "Applied BioGrow Spray, which cleared the blight without putting the orchard's organic status at risk.",
          quote: "BioGrow Spray has completely transformed how I manage pest control without harming the environment or my certification.",
          resultValue: "−85%",
          resultLabel: "Crop Loss Reduced",
          product: "BioGrow Spray",
          tag: "Organic Farming",
        },
        {
          name: "Rajesh Kumar",
          role: "Rice Cultivator",
          location: "Haryana, IN",
          problem: "Unpredictable fungal outbreaks in paddy fields after monsoon were causing massive post-harvest losses.",
          solution: "Used CropGuard Max fungicide after getting an exact disease diagnosis from the store's support team.",
          quote: "Fast delivery and expert agriculture support. Their team guided me to exactly the right fungicide for my paddy.",
          resultValue: "₹2.3L",
          resultLabel: "Post-harvest Savings",
          product: "CropGuard Max",
          tag: "Fungal Disease",
        },
      ],
    },
  },
  "chat-faq": {
    sectionKey: "chat-faq",
    order: 6,
    headline: "Have Questions? Ask the AI",
    subheadline: "Select a question below to get an instant answer from our virtual agronomist.",
    imageUrl: null,
    body: {
      eyebrow: "Interactive FAQ",
      highlight: "Ask the AI",
      assistantName: "{{storeName}} Support",
      welcomeMessage: "Hello! I'm the {{storeName}} assistant. What would you like to know about our crop protection products?",
      items: [
        {
          question: "Is it safe for my crops?",
          answer:
            "Yes. Our products are certified and tested. Used according to the dosage on the label, they are safe and highly effective.",
        },
        {
          question: "How fast is delivery?",
          answer: "Most orders are processed within 24 hours and delivered directly to your farm within 2-3 business days.",
        },
        {
          question: "Do you provide agronomy support?",
          answer: "Absolutely. Our agronomists can help you pick the right product, and you can also use our AI assistant for instant guidance.",
        },
        {
          question: "Do you offer bulk discounts?",
          answer: "Yes, we offer special pricing for large-scale farmers and cooperatives. Contact us for a custom quote.",
        },
        {
          question: "Is it safe for organic farming?",
          answer: "Our Organic Crop Care range is made for organic farming. Check each product's label for its certification.",
        },
        {
          question: "What if it rains after application?",
          answer: "Many of our products are rainfast once dry. Allow at least 2 hours of drying time before rainfall for full effect.",
        },
        {
          question: "Can I mix it with fertilizers?",
          answer: "Most of our formulations are compatible, but always do a small jar test before mixing with other chemicals.",
        },
        {
          question: "How do I apply the products?",
          answer: "Most products are designed for foliar spray or drip irrigation. Always follow the label on the bottle for exact instructions and timings.",
        },
      ],
    },
  },
  newsletter: {
    sectionKey: "newsletter",
    order: 7,
    headline: "Get Smart Crop Alerts",
    subheadline: "Receive seasonal crop protection tips, exclusive offers, and expert agronomy guides.",
    imageUrl: null,
    body: {
      eyebrow: "Smart Alerts",
      highlight: "Crop Alerts",
      trustLine: "Weekly insights for farmers, straight to your inbox",
      placeholder: "Enter email for smart farming tips...",
      buttonLabel: "Subscribe",
      finePrint: "No spam. Just pure farming value. Unsubscribe anytime.",
    },
  },
  contact: {
    sectionKey: "contact",
    order: 8,
    headline: "Expert Agriculture Support",
    subheadline: "Have questions about our crop solutions? Our agronomists are ready to help.",
    imageUrl: null,
    body: {
      eyebrow: "Get In Touch",
      highlight: "Support",
      formTitle: "Send us a message",
      details: [{ icon: "Clock", title: "Support Hours", value: "Mon-Fri: 8AM - 6PM, Sat: 9AM - 2PM" }],
    },
  },
};

export const HOME_SECTION_KEYS = Object.keys(HOME_SECTION_DEFAULTS) as HomeSectionKey[];
