// Module 15.4 - canonical demo content (pure data). Everything here is fictional: no real people, farms, cards or addresses.
// Emails use reserved/own domains only; phones are obvious placeholders.
export type DemoProduct = {
  categoryName: string; name: string; description: string; price: string; sku: string;
  roleTag: "pest" | "fungal" | "growth" | "weed"; stock: number; rating: string; image: string;
  priceBreaks?: { minQty: number; price: string }[];
  dose?: { value: string; unit: "liters" | "milliliters" | "kilograms" | "grams"; description: string };
};

const IMG = { ins: "/images/products/agrishield.png", pest: "/images/products/pestKill.png", fun: "/images/products/cropGuard.png", grow: "/images/products/bioGrow.png" };

/** Added on top of the 10-product base catalog (seedDefaultCatalog) so pagination, filtering and search have real content. */
export const DEMO_EXTRA_PRODUCTS: DemoProduct[] = [
  { categoryName: "Insecticides", name: "AphidAway Concentrate", description: "Systemic control of aphids and whiteflies on vegetables and cotton.", price: "24.50", sku: "DEMO-INS-101", roleTag: "pest", stock: 90, rating: "4.60", image: IMG.ins, priceBreaks: [{ minQty: 10, price: "22.50" }, { minQty: 25, price: "20.00" }], dose: { value: "2.5", unit: "milliliters", description: "Per litre of water, foliar spray." } },
  { categoryName: "Insecticides", name: "Borer Guard 20SC", description: "Stem borer protection for maize and sugarcane at early whorl stage.", price: "31.00", sku: "DEMO-INS-102", roleTag: "pest", stock: 64, rating: "4.50", image: IMG.pest, priceBreaks: [{ minQty: 12, price: "28.00" }] },
  { categoryName: "Insecticides", name: "Locust Stop Granules", description: "Soil-applied granules for early-season cutworm and wireworm control.", price: "18.75", sku: "DEMO-INS-103", roleTag: "pest", stock: 140, rating: "4.20", image: IMG.ins, dose: { value: "15", unit: "kilograms", description: "Per hectare, broadcast before planting." } },
  { categoryName: "Fungicides", name: "BlightBlock Duo", description: "Preventive and curative control of early and late blight in tomato and potato.", price: "27.90", sku: "DEMO-FUN-101", roleTag: "fungal", stock: 110, rating: "4.80", image: IMG.fun, priceBreaks: [{ minQty: 10, price: "25.00" }, { minQty: 30, price: "22.50" }], dose: { value: "2", unit: "grams", description: "Per litre of water, every 10 days." } },
  { categoryName: "Fungicides", name: "RustFree Triple Action", description: "Three-way fungicide for rust and leaf spot in cereals and coffee.", price: "34.20", sku: "DEMO-FUN-102", roleTag: "fungal", stock: 75, rating: "4.70", image: IMG.fun },
  { categoryName: "Fungicides", name: "MildewMaster WP", description: "Wettable powder for powdery and downy mildew on grapes and cucurbits.", price: "22.40", sku: "DEMO-FUN-103", roleTag: "fungal", stock: 95, rating: "4.30", image: IMG.fun, dose: { value: "3", unit: "grams", description: "Per litre, spray to run-off." } },
  { categoryName: "Fungicides", name: "SeedSafe Dressing", description: "Seed treatment against damping-off and seed-borne fungal disease.", price: "15.60", sku: "DEMO-FUN-104", roleTag: "fungal", stock: 200, rating: "4.40", image: IMG.fun },
  { categoryName: "Organic Crop Care", name: "NeemShield Oil", description: "Cold-pressed neem concentrate: antifeedant and mild repellent for organic growers.", price: "16.80", sku: "DEMO-ORG-101", roleTag: "pest", stock: 130, rating: "4.60", image: IMG.grow, priceBreaks: [{ minQty: 8, price: "15.00" }] },
  { categoryName: "Organic Crop Care", name: "Trichoderma Root Boost", description: "Living biological fungicide that colonises roots and suppresses soil pathogens.", price: "21.00", sku: "DEMO-ORG-102", roleTag: "fungal", stock: 85, rating: "4.70", image: IMG.grow },
  { categoryName: "Organic Crop Care", name: "Seaweed Vital Extract", description: "Cold-extracted kelp stimulant that improves stress tolerance and fruit set.", price: "19.50", sku: "DEMO-ORG-103", roleTag: "growth", stock: 120, rating: "4.50", image: IMG.grow, dose: { value: "5", unit: "milliliters", description: "Per litre, every 14 days." } },
  { categoryName: "Organic Crop Care", name: "Bacillus Bio-Pesticide", description: "Bt-based caterpillar control, safe for beneficials and approved for organic use.", price: "26.30", sku: "DEMO-ORG-104", roleTag: "pest", stock: 60, rating: "4.40", image: IMG.grow },
  { categoryName: "Herbicides", name: "WeedClear Selective", description: "Post-emergence control of broadleaf weeds in maize and sorghum.", price: "23.90", sku: "DEMO-HRB-101", roleTag: "weed", stock: 100, rating: "4.50", image: IMG.pest, priceBreaks: [{ minQty: 10, price: "21.50" }], dose: { value: "1.5", unit: "liters", description: "Per hectare in 200 L water." } },
  { categoryName: "Herbicides", name: "GrassKill Pro", description: "Targets annual and perennial grasses in broadleaf crops.", price: "28.60", sku: "DEMO-HRB-102", roleTag: "weed", stock: 80, rating: "4.30", image: IMG.pest },
  { categoryName: "Herbicides", name: "PreEmerge Shield", description: "Pre-emergence residual herbicide for up to six weeks of weed-free establishment.", price: "30.40", sku: "DEMO-HRB-103", roleTag: "weed", stock: 70, rating: "4.60", image: IMG.pest },
  { categoryName: "Fertilizers", name: "NPK 17-17-17 Balanced", description: "All-round granular NPK for vegetative growth across most crops.", price: "32.00", sku: "DEMO-FRT-101", roleTag: "growth", stock: 300, rating: "4.70", image: IMG.grow, priceBreaks: [{ minQty: 20, price: "29.00" }, { minQty: 50, price: "26.50" }], dose: { value: "250", unit: "kilograms", description: "Per hectare split in two applications." } },
  { categoryName: "Fertilizers", name: "CalMag Fruit Set", description: "Foliar calcium and magnesium to reduce blossom-end rot and improve fruit quality.", price: "18.20", sku: "DEMO-FRT-102", roleTag: "growth", stock: 150, rating: "4.50", image: IMG.grow },
  { categoryName: "Fertilizers", name: "Urea 46 Prilled", description: "High-nitrogen top-dressing for cereals at tillering.", price: "27.50", sku: "DEMO-FRT-103", roleTag: "growth", stock: 400, rating: "4.20", image: IMG.grow, priceBreaks: [{ minQty: 25, price: "25.00" }] },
  { categoryName: "Fertilizers", name: "Micro-Trace Chelate Mix", description: "Chelated zinc, iron, manganese and boron for deficiency correction.", price: "20.90", sku: "DEMO-FRT-104", roleTag: "growth", stock: 90, rating: "4.40", image: IMG.grow },
];

export const DEMO_CROPS = [
  { name: "Maize", icon: "Wheat", multiplier: "1.00" },
  { name: "Tomato", icon: "Apple", multiplier: "1.25" },
  { name: "Potato", icon: "Sprout", multiplier: "1.15" },
  { name: "Coffee", icon: "Coffee", multiplier: "1.40" },
  { name: "Cotton", icon: "Flower", multiplier: "1.10" },
];

/** Bundles reference products by sku. */
export const DEMO_BUNDLES = [
  { name: "Tomato Season Starter Kit", description: "Everything for a blight-free tomato season: preventive fungicide, aphid control and calcium for fruit set.", price: "62.00", items: [["DEMO-FUN-101", 1], ["DEMO-INS-101", 1], ["DEMO-FRT-102", 1]] as [string, number][] },
  { name: "Organic Grower Pack", description: "A complete certified-friendly programme: neem oil, Trichoderma and seaweed extract.", price: "51.00", items: [["DEMO-ORG-101", 1], ["DEMO-ORG-102", 1], ["DEMO-ORG-103", 1]] as [string, number][] },
  { name: "Maize Establishment Bundle", description: "Pre-emergence weed control, stem borer protection and a balanced NPK base dressing.", price: "88.00", items: [["DEMO-HRB-103", 1], ["DEMO-INS-102", 1], ["DEMO-FRT-101", 1]] as [string, number][] },
];

export const DEMO_DISCOUNTS = [
  { code: "WELCOME10", type: "percentage" as const, value: "10.00", minimumOrderValue: "30.00" },
  { code: "SEASON5", type: "fixed" as const, value: "5.00", minimumOrderValue: "50.00" },
];

export const DEMO_CASE_STUDIES = [
  { crop: "Tomato", location: "Nakuru Highlands", farmer: "Joseph Karanja", sku: "DEMO-FUN-101", yieldIncrease: "+34%", successRate: 92, duration: "14 weeks", tags: ["fungicide", "blight"], problem: "Late blight was wiping out up to 40% of a 2-acre tomato plot each wet season.", solution: "A 10-day preventive BlightBlock Duo programme starting at transplanting, with weekly scouting.", result: "Marketable yield rose by a third and fungicide spend per kilogram fell." },
  { crop: "Maize", location: "Uasin Gishu", farmer: "Esther Chebet", sku: "DEMO-INS-102", yieldIncrease: "+22%", successRate: 88, duration: "18 weeks", tags: ["borer", "maize"], problem: "Stem borer damage was lodging plants before tasselling across 12 acres.", solution: "Borer Guard 20SC applied at early whorl stage, followed by urea top-dressing.", result: "Lodging dropped sharply and the crop was harvested a week earlier." },
  { crop: "Coffee", location: "Nyeri", farmer: "Wambui Mwangi", sku: "DEMO-FUN-102", yieldIncrease: "+18%", successRate: 85, duration: "26 weeks", tags: ["rust", "coffee"], problem: "Coffee leaf rust was causing early defoliation on older trees.", solution: "RustFree Triple Action in a three-spray schedule aligned with the rains.", result: "Canopy retention improved and cherry grade moved up a class." },
  { crop: "Potato", location: "Meru", farmer: "Kenneth Mutua", sku: "DEMO-ORG-102", yieldIncrease: "+15%", successRate: 81, duration: "16 weeks", tags: ["organic", "soil"], problem: "Soil-borne wilt and poor emergence on continuously cropped land.", solution: "Trichoderma Root Boost applied at planting with a seaweed foliar programme.", result: "Emergence evened out and wilt incidence fell without synthetic soil treatments." },
];

export const DEMO_CUSTOMERS = [
  { key: "farmer", email: "farmer@agrosphere.com", name: "Amara Okafor" },
  { key: "c2", email: "brian.kimani@example.com", name: "Brian Kimani" },
  { key: "c3", email: "fatuma.ali@example.com", name: "Fatuma Ali" },
  { key: "c4", email: "david.ndungu@example.com", name: "David Ndungu" },
];

/** [customerKey, status, daysAgo, [[sku, qty], ...]] - spans every lifecycle state visible in the order flow. */
export const DEMO_ORDERS: [string, "pending" | "payment_confirmed" | "processing" | "shipped" | "delivered" | "cancelled" | "refunded" | "payment_failed", number, [string, number][]][] = [
  ["farmer", "delivered", 28, [["DEMO-FUN-101", 2], ["DEMO-FRT-102", 1]]],
  ["farmer", "delivered", 19, [["DEMO-ORG-101", 3]]],
  ["farmer", "shipped", 3, [["DEMO-FRT-101", 4]]],
  ["farmer", "processing", 1, [["DEMO-INS-101", 2], ["DEMO-HRB-101", 1]]],
  ["c2", "delivered", 24, [["DEMO-INS-102", 2]]],
  ["c2", "delivered", 12, [["DEMO-FRT-103", 6]]],
  ["c2", "payment_confirmed", 0, [["DEMO-FUN-102", 1], ["DEMO-FRT-104", 2]]],
  ["c3", "delivered", 21, [["DEMO-ORG-102", 2], ["DEMO-ORG-103", 2]]],
  ["c3", "cancelled", 15, [["DEMO-HRB-102", 1]]],
  ["c3", "pending", 0, [["DEMO-FUN-103", 2]]],
  ["c4", "refunded", 17, [["DEMO-INS-103", 3]]],
  ["c4", "delivered", 9, [["DEMO-HRB-103", 2], ["DEMO-FUN-104", 3]]],
  ["c4", "payment_failed", 5, [["DEMO-ORG-104", 1]]],
  ["farmer", "delivered", 6, [["DEMO-FUN-104", 2]]],
  // One verified purchase per remaining product so every product page has a review (appended: existing order ids stay stable).
  ["farmer", "delivered", 95, [["AGR-FRT-001", 2]]],
  ["c2", "delivered", 88, [["AGR-FRT-002", 1]]],
  ["c3", "delivered", 81, [["DEMO-FRT-101", 4]]],
  ["c4", "delivered", 74, [["DEMO-FRT-102", 2]]],
  ["farmer", "delivered", 67, [["DEMO-FRT-104", 1]]],
  ["c2", "delivered", 110, [["AGR-FUN-001", 2]]],
  ["c3", "delivered", 102, [["AGR-FUN-002", 1]]],
  ["c4", "delivered", 58, [["DEMO-FUN-102", 2]]],
  ["farmer", "delivered", 52, [["DEMO-FUN-103", 2]]],
  ["c2", "delivered", 120, [["AGR-HRB-001", 1]]],
  ["c3", "delivered", 46, [["DEMO-HRB-101", 2]]],
  ["c4", "delivered", 40, [["DEMO-HRB-102", 1]]],
  ["farmer", "delivered", 98, [["AGR-INS-001", 2]]],
  ["c2", "delivered", 91, [["AGR-INS-002", 1]]],
  ["c3", "delivered", 84, [["AGR-INS-003", 1]]],
  ["c4", "delivered", 36, [["DEMO-INS-101", 2]]],
  ["farmer", "delivered", 30, [["DEMO-INS-103", 3]]],
  ["c2", "delivered", 105, [["AGR-ORG-001", 2]]],
  ["c3", "delivered", 77, [["AGR-ORG-002", 1]]],
  ["c4", "delivered", 25, [["DEMO-ORG-103", 2]]],
  ["farmer", "delivered", 18, [["DEMO-ORG-104", 1]]],
];

export const DEMO_REVIEWS: Record<string, [number, string]> = {
  "DEMO-FUN-101": [5, "Kept blight off my tomatoes all season. Spray schedule on the label was easy to follow."],
  "DEMO-ORG-101": [4, "Works well as a repellent and I like that it is organic. Smell is strong but fades."],
  "DEMO-INS-102": [5, "Noticeably fewer borer holes compared to last year. Delivery was quick too."],
  "DEMO-FRT-103": [4, "Good value in bulk. Top-dressed at tillering and the crop greened up within days."],
  "DEMO-ORG-102": [5, "Roots look healthier and the plants established much faster."],
  "DEMO-HRB-103": [4, "Clean fields for the first five weeks. Followed the label rate exactly."],
  "DEMO-FUN-104": [4, "Seed dressing made emergence more even. Would buy again."],
  "AGR-FRT-001": [5, "Applied RootBoost X at transplanting on a 3-acre vegetable block. Root mass was visibly denser at the three-week check and establishment losses were close to zero. Mixes cleanly and left no residue in the sprayer."],
  "AGR-FRT-002": [4, "Used through our drip lines on greenhouse tomatoes. Dissolves fully, EC stayed stable and there was no emitter clogging over eight weeks. A good fit for fertigation; I would only ask for a larger pack size."],
  "DEMO-FRT-101": [5, "A dependable base fertiliser. Granules spread evenly, nutrient release was steady and the crop colour was uniform across the whole plot. Strong value, especially at the 25-bag price tier."],
  "DEMO-FRT-102": [4, "Foliar CalMag at first fruit set reduced blossom-end rot noticeably on our tomatoes compared with the previous season. Apply in the cool of the morning as the label advises; I saw no leaf scorch."],
  "DEMO-FRT-104": [5, "Our soil test showed low zinc and boron. After two foliar rounds of the chelate mix, new growth recovered within ten days. The chelated form mixed well with our standard fungicide programme."],
  "AGR-FUN-001": [4, "Good protectant cover on wheat during a humid spell. Leaf canopy stayed cleaner than the untreated strip, and the label timing made planning easy. Worth rotating with another mode of action."],
  "AGR-FUN-002": [5, "Soil drench applied at sowing for damping-off in a seedling nursery. Stand count was clearly better than our previous batch, and the product was gentle on emerging roots."],
  "DEMO-FUN-102": [5, "Used on coffee for leaf rust at the recommended interval. Defoliation was much lower than in neighbouring untreated blocks, and the triple-action formulation covered rust and leaf spot in a single pass."],
  "DEMO-FUN-103": [4, "Effective against downy mildew on cucumbers when applied preventively. The wettable powder suspends well with constant agitation. Mildew pressure stayed low through the humid weeks."],
  "AGR-HRB-001": [4, "Fast, selective weed control in our maize. Broadleaves yellowed within a week and the crop showed no stress. Calibrate the sprayer carefully; coverage matters for the best result."],
  "DEMO-HRB-101": [5, "A reliable post-emergence option for broadleaf weeds in maize. We sprayed at the 4-leaf stage and had clean rows within two weeks, with no visible crop injury."],
  "DEMO-HRB-102": [4, "Controlled annual grasses in our soybean block well. Perennial patches needed a second pass, which the label allows. Clear instructions and consistent results."],
  "AGR-INS-001": [5, "Broad-spectrum cover that handled caterpillars and aphids together on our cabbage. Rainfast within hours and a short waiting period suited our harvest schedule."],
  "AGR-INS-002": [4, "Quick knockdown of a sudden whitefly flare-up in the greenhouse. Populations dropped within two days. Follow the resistance-management guidance on the label and rotate chemistries."],
  "AGR-INS-003": [5, "Specialised mite control that actually works. Spider mite counts on our beans fell sharply after one application, with good leaf-underside coverage when we used a fine nozzle."],
  "DEMO-INS-101": [4, "Systemic uptake gave us lasting aphid control on cotton seedlings. Fewer repeat sprays than the contact product we used before. Keep to the pollinator-safety notes on the label."],
  "DEMO-INS-103": [4, "Applied the granules at planting to reduce cutworm losses. Seedling stand was noticeably more even and we replanted far fewer gaps. Incorporate into moist soil for best results."],
  "AGR-ORG-001": [5, "Well suited to our organic certification plan. A gentle nutrient spray that improved leaf colour on lettuce within a week, with no residue concerns at harvest."],
  "AGR-ORG-002": [4, "Gives a clean leaf finish and mild deterrence against soft-bodied insects. Useful as a part of an organic programme, though not a substitute for targeted pest control in heavy infestations."],
  "DEMO-ORG-103": [5, "Seaweed extract during a hot, dry spell helped our peppers hold flowers and set fruit. Plants recovered from heat stress faster than the untreated rows. Dilutes easily and smells mild."],
  "DEMO-ORG-104": [5, "Bt-based control of cabbage looper with no harm to the beneficial insects we rely on. Larval feeding stopped within two to three days. Approved for organic use, which our buyer requires."],
};

// Five Punjab (Pakistan) field officers: Lahore, Faisalabad, Sargodha, Multan, Bahawalpur. Phones are obviously fictional. Portraits are
// Unsplash-licensed photos (see docs/demo-officer-photo-credits.md) uploaded to Cloudinary through the same flow as a real company's upload.
export const DEMO_OFFICERS = [
  { name: "Muhammad Usman Ghani", role: "Senior Agronomist", spec: ["Wheat","Fungal diseases"], exp: "14 years", phone: "+920000000101", image: "https://res.cloudinary.com/dfrkit2wz/image/upload/v1795890325/agrosphere/cmw7mwnam0000wkulyef9fgpu/officers/agy6yeu0aalwxijhkyqa.jpg", lat: 31.5204, lng: 74.3587, rating: "4.9", reviews: 58 },
  { name: "Tariq Mehmood Chaudhry", role: "Crop Protection Advisor", spec: ["Cotton","Pest management"], exp: "11 years", phone: "+920000000102", image: "https://res.cloudinary.com/dfrkit2wz/image/upload/v1795890331/agrosphere/cmw7mwnam0000wkulyef9fgpu/officers/rcsm4xd4iwrgkb1hgidx.jpg", lat: 31.4504, lng: 73.135, rating: "4.8", reviews: 44 },
  { name: "Naveed Akhtar Bhatti", role: "Field Extension Officer", spec: ["Citrus","Smallholder training"], exp: "8 years", phone: "+920000000103", image: "https://res.cloudinary.com/dfrkit2wz/image/upload/v1795890335/agrosphere/cmw7mwnam0000wkulyef9fgpu/officers/qkmrfkixf7miq3n2am6x.jpg", lat: 32.074, lng: 72.6861, rating: "4.6", reviews: 29 },
  { name: "Dr. Ayesha Siddiqui", role: "Soil and Fertility Specialist", spec: ["Soil health","Mango orchards"], exp: "12 years", phone: "+920000000104", image: "https://res.cloudinary.com/dfrkit2wz/image/upload/v1795890338/agrosphere/cmw7mwnam0000wkulyef9fgpu/officers/kwx8zihahskyj4l7wqvw.jpg", lat: 30.1575, lng: 71.5249, rating: "4.9", reviews: 61 },
  { name: "Dr. Saima Qureshi", role: "Plant Pathologist", spec: ["Rice","Sugarcane","Fungal diseases"], exp: "10 years", phone: "+920000000105", image: "https://res.cloudinary.com/dfrkit2wz/image/upload/v1795890341/agrosphere/cmw7mwnam0000wkulyef9fgpu/officers/oj9ejc121xugtfq9zgcy.jpg", lat: 29.3956, lng: 71.6836, rating: "4.7", reviews: 37 },
];

export const DEMO_DOCS = [
  { fileName: "Crop-Protection-Handbook.pdf", chunks: [
    "Early blight and late blight in tomato and potato are best managed preventively. Begin a fungicide programme at transplanting and repeat every 10 days during wet weather, rotating modes of action to slow resistance.",
    "Stem borers in maize lay eggs on leaf surfaces at the early whorl stage. Scout weekly from emergence and apply a registered insecticide when more than 10 percent of plants show fresh pinhole feeding.",
    "Always read the product label before use: the label rate, re-entry interval and pre-harvest interval are legal requirements and are specific to each crop.",
  ] },
  { fileName: "Safe-Handling-and-PPE-Guide.pdf", chunks: [
    "When mixing concentrates wear chemical-resistant gloves, a long-sleeved coverall, rubber boots and eye protection. Mix in a well-ventilated place and never use your mouth to start a siphon.",
    "Rinse empty containers three times, add the rinsate to the spray tank and puncture containers so they cannot be reused. Store pesticides locked away from food, feed and children.",
    "In case of skin contact remove contaminated clothing and wash with soap and plenty of water for at least 15 minutes. Seek medical help and take the product label with you.",
  ] },
  { fileName: "Fertilizer-Application-Schedule.pdf", chunks: [
    "Apply a balanced NPK base dressing at planting, placed beside and slightly below the seed. Split nitrogen into two or three top-dressings to reduce losses on sandy soils.",
    "Foliar calcium sprays during flowering and early fruit set reduce blossom-end rot in tomato and pepper. Avoid spraying in the heat of the day.",
  ] },
];

export const DEMO_CHAT = [
  { anon: "demo-seed-guest-1", turns: [["user", "How often should I spray against late blight in tomatoes?"], ["assistant", "For preventive control, start at transplanting and repeat about every 10 days, shortening the interval in wet weather and rotating products. Always follow the label rate and pre-harvest interval. (Source: Crop Protection Handbook)"]] },
  { anon: "demo-seed-guest-2", turns: [["user", "What protective equipment do I need when mixing concentrates?"], ["assistant", "Chemical-resistant gloves, a long-sleeved coverall, rubber boots and eye protection, mixed in a well-ventilated place. (Source: Safe Handling and PPE Guide)"], ["user", "And how do I dispose of the empty containers?"], ["assistant", "Triple-rinse them, add the rinsate to the spray tank and puncture the container so it cannot be reused."]] },
];

export const DEMO_DIAGNOSES = [
  { disease: "Late blight", category: "fungal", confidence: "0.9120", skus: ["DEMO-FUN-101", "DEMO-FUN-102"] },
  { disease: "Aphid infestation", category: "pest", confidence: "0.8540", skus: ["DEMO-INS-101"] },
  { disease: "Powdery mildew", category: "fungal", confidence: "0.7810", skus: ["DEMO-FUN-103"] },
];

export const DEMO_TENANT_FIELDS = {
  supportEmail: "support@agrosphere.com",
  supportPhone: "+254700000100",
  supportHours: "Mon-Fri 08:00-17:00 EAT",
  // Printed in the From block of every invoice (fictional details, clearly a demo).
  legalName: "AgroSphere Demo Ltd",
  legalAddress: "14 Riverside Drive\nNairobi, Kenya",
  taxId: "DEMO-TAX-0001",
  // Store policies shown on the Shipping & returns and Privacy pages (fictional sample text for the demo).
  deliveryLeadTime: "Orders ship within 1-2 business days; delivery takes 2-5 days depending on your region.",
  returnWindowDays: 14,
  shippingPolicy: "We deliver to farm gates and collection points across the country.\n\nShipping is arranged and charged separately by the store, based on weight and distance. You will see the courier and tracking number on your order page once it ships.\n\nChemical products are shipped only with carriers permitted to carry them.",
  returnsPolicy: "You can request a return within 14 days of delivery from your order page.\n\nProducts must be unopened, in their original sealed packaging and in resaleable condition. Opened or partly used agrochemicals cannot be returned for safety reasons.\n\nIf an item arrives damaged or wrong, contact us with a photo within 48 hours and we will replace it or refund you.\n\nApproved refunds go back to your original payment method; your bank may take 5-10 business days to show it.",
  chatbotEnabled: true,
  hasReviewedAiContent: true,
  chatAssistantName: "AgroAssist",
  chatTone: "friendly",
  defaultLowStockThreshold: 5,
};

/** SF3: published About page of the demo tenant (rows are JSON bodies exactly as the Content Editor stores them). */
export const DEMO_ABOUT: { sectionKey: string; headline: string; subheadline: string; body: string | null; imageUrl?: string }[] = [
  {
    sectionKey: "story",
    headline: "About {{storeName}}",
    subheadline: "A demo store that shows every feature of the AgroSphere platform.",
    body: [
      "We are a **fictional** crop-protection and nutrition distributor created to show what a store on AgroSphere looks like.",
      "Everything you see here, from the dose calculator to the AI assistant, works for real. Your own store would carry your products, your photos and your story.",
      "- Browse the catalogue and bundles\n- Work out a dose for your field\n- Ask the AI assistant or send a crop photo",
    ].join("\n\n"),
    imageUrl: "/images/storefront/hero-farmer.webp",
  },
  { sectionKey: "mission", headline: "Our mission", subheadline: "Make good advice as easy to find as good products.", body: "Farmers should never have to guess a dose. We pair every product with clear guidance, local officers and honest information." },
  { sectionKey: "values", headline: "What you can expect from us", subheadline: "", body: JSON.stringify({ items: [{ icon: "ShieldCheck", title: "Genuine products", description: "Sourced from licensed suppliers with batch records." }, { icon: "Sprout", title: "Advice that fits your field", description: "Dose, timing and safety notes for every product." }, { icon: "Users", title: "People who answer", description: "Field officers and support you can actually reach." }] }) },
  { sectionKey: "team", headline: "Meet the team", subheadline: "The people behind the demo.", body: JSON.stringify({ members: [{ photo: "", name: "Demo Agronomist", role: "Head of Advisory", bio: "Writes the dose guidance and trains the field team." }, { photo: "", name: "Demo Support Lead", role: "Customer Care", bio: "Answers calls, messages and chats every day." }] }) },
  { sectionKey: "trust", headline: "Licences and certifications", subheadline: "Demo badges, shown to illustrate the layout.", body: JSON.stringify({ badges: [{ icon: "ShieldCheck", title: "Licensed distributor", description: "Example licence badge" }, { icon: "Leaf", title: "Organic range available", description: "Example certification badge" }] }) },
  { sectionKey: "cta", headline: "Questions? Talk to us", subheadline: "We are happy to help you choose.", body: JSON.stringify({ buttonLabel: "Contact us" }) },
];

/**
 * SAMPLE dose guidance for the demo store. Clearly labelled demo data: these are plausible illustrative numbers, NOT a real product label, and
 * the source text says so wherever the calculator prints it. Rates are per ACRE in `unit`; pack size is in `unit`. `incompatibleSkus` is the
 * kind of store-entered "do not mix" entry the tank-mix check reports (it never invents compatibility).
 */
export interface DemoDoseSample {
  value: string; unit: "liters" | "milliliters" | "kilograms" | "grams"; max: string; pack: string; water: number | null; sprays: number; interval: number | null; phi: number; reentry: number;
  maxApps: number; methods: string[]; restricted?: boolean; mixing: string; storage: string; ppe: string; seedPer100kg?: string;
  stages?: { name: string; multiplier: string }[]; targets?: { name: string; kind: "pest" | "disease" | "weed" | "nutrient"; multiplier: string }[]; incompatibleSkus?: string[];
}
export const DEMO_DOSE_SOURCE = "Sample demo guidance (illustrative, not a real product label)";
export const DEMO_DOSE_VERSION = "demo-2026.1";
const PPE = "Wear gloves, a mask and goggles. Do not spray in strong wind or before rain.";
const STORE = "Keep in the original container, locked, cool and dry, away from food and feed. Triple-rinse empty containers and never reuse them.";
export const DEMO_DOSE_SAMPLES: Record<string, DemoDoseSample> = {
  "DEMO-INS-101": { value: "100", unit: "milliliters", max: "150", pack: "250", water: 200, sprays: 2, interval: 14, phi: 7, reentry: 12, maxApps: 3, methods: ["foliar", "seed"], seedPer100kg: "200", mixing: "Do not mix with strongly alkaline products.", storage: STORE, ppe: PPE,
    stages: [{ name: "Vegetative", multiplier: "1.00" }, { name: "Flowering", multiplier: "1.20" }], targets: [{ name: "Aphids", kind: "pest", multiplier: "1.00" }, { name: "Whitefly", kind: "pest", multiplier: "1.20" }] },
  "DEMO-INS-103": { value: "15", unit: "kilograms", max: "20", pack: "25", water: null, sprays: 1, interval: null, phi: 14, reentry: 24, maxApps: 2, methods: ["soil"], mixing: "Apply dry; do not mix with fertilizer in the same pass.", storage: STORE, ppe: PPE },
  "DEMO-FUN-101": { value: "400", unit: "grams", max: "600", pack: "500", water: 200, sprays: 3, interval: 10, phi: 7, reentry: 24, maxApps: 4, methods: ["foliar"], mixing: "Do not mix with alkaline products or with MildewMaster WP.", storage: STORE, ppe: PPE, incompatibleSkus: ["DEMO-FUN-103"],
    targets: [{ name: "Early blight", kind: "disease", multiplier: "1.00" }, { name: "Late blight", kind: "disease", multiplier: "1.20" }] },
  "DEMO-FUN-103": { value: "600", unit: "grams", max: "900", pack: "500", water: 200, sprays: 2, interval: 10, phi: 7, reentry: 24, maxApps: 3, methods: ["foliar"], mixing: "Agitate the tank while spraying.", storage: STORE, ppe: PPE },
  "DEMO-ORG-103": { value: "500", unit: "milliliters", max: "750", pack: "1000", water: 200, sprays: 3, interval: 14, phi: 0, reentry: 4, maxApps: 5, methods: ["foliar", "drip"], mixing: "Shake well before use.", storage: STORE, ppe: "Wear gloves. Avoid contact with eyes." },
  "DEMO-HRB-101": { value: "0.6", unit: "liters", max: "0.9", pack: "1", water: 200, sprays: 1, interval: null, phi: 30, reentry: 24, maxApps: 1, methods: ["foliar"], restricted: true, mixing: "Use a dedicated sprayer and flush it after use.", storage: STORE, ppe: PPE },
  "DEMO-FRT-101": { value: "50", unit: "kilograms", max: "100", pack: "50", water: null, sprays: 2, interval: 30, phi: 0, reentry: 0, maxApps: 3, methods: ["soil"], mixing: "Do not mix with urea in storage.", storage: "Store off the ground, dry and covered.", ppe: "Wear gloves while handling." },
};
