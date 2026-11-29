import { DEMO_ORDERS, DEMO_REVIEWS } from "./content";

// More demo product reviews: every product gets a full, varied thread (not a single lone review), from different customers, with a few
// 3-4 star honest ones and seller replies, so rating bars, review lists and the average all look like a real store.

/** Extra reviewers so a product's reviews come from different people (appended after DEMO_CUSTOMERS' original four). */
export const DEMO_EXTRA_CUSTOMERS = [
  { key: "c5", email: "grace.wanjiru@example.com", name: "Grace Wanjiru" },
  { key: "c6", email: "hassan.omar@example.com", name: "Hassan Omar" },
  { key: "c7", email: "lydia.chepkoech@example.com", name: "Lydia Chepkoech" },
  { key: "c8", email: "moses.otieno@example.com", name: "Moses Otieno" },
];

const SR = "Thank you for the honest feedback. We have passed it to our product team, and our field officers can help you fine-tune the rate for your conditions.";

/** Further reviews per product: [rating, body, optional seller response]. Written per product so each page reads like a real thread. */
export const DEMO_MORE_REVIEWS: Record<string, [number, string, string?][]> = {
  "AGR-FRT-001": [[5, "Second season using it on onions. Bulbs sized up evenly and the root system was far stronger at lifting. Blends well with our basal programme."], [4, "Solid root-development product. Results were clear on nursery seedlings; on established trees the effect was subtler. Packaging is sturdy."], [5, "Applied through a soil drench at transplanting. Establishment losses fell compared with last year, and delivery arrived on the promised day."]],
  "AGR-FRT-002": [[5, "Ideal for our hydroponic lettuce. Clear solution, no precipitate in the tank and consistent leaf colour from week to week."], [4, "Works well in drip irrigation. We monitored EC daily and it behaved predictably. A larger can would improve the cost per litre."], [3, "Good quality, but we had to bring the pH down more than expected with our water. Plants responded well once corrected.", SR]],
  "DEMO-FRT-101": [[5, "We use it as the base dressing on maize every season. Uniform stand, good early vigour and no clumping in the bag."], [4, "A balanced, honest NPK. Easy to broadcast and the crop response matched the label. Bulk pricing makes it the sensible choice for us."], [5, "Reliable results on potatoes. Foliage stayed healthy through bulking and tuber size was above our farm average."]],
  "DEMO-FRT-102": [[5, "Blossom-end rot nearly disappeared on our plum tomatoes after three foliar rounds. A clear, practical improvement in fruit quality."], [4, "Fruit firmness improved and shelf life was longer at the market. Sprayed in the early morning to avoid any leaf marking."], [4, "Good product for peppers as well. We saw fewer cracked fruits. Follow the dilution on the label closely."]],
  "DEMO-FRT-103": [[5, "A dependable top-dressing for wheat at tillering. Greening was visible within four days and the price per kilogram is hard to beat."], [4, "Prills are consistent and spread evenly. Best applied just before rain to limit losses. Good service from the store."], [4, "We used it on sugarcane ratoons with a strong tillering response. Store it dry; the bag was well sealed on arrival."]],
  "DEMO-FRT-104": [[5, "Corrected a visible zinc deficiency in our maize within two weeks. The chelate stays soluble and mixes without clogging nozzles."], [4, "Boron response on our sunflowers was excellent. A useful tool when a soil test shows micronutrient gaps."], [5, "Mixed with our fungicide programme without compatibility issues. Leaf colour and flowering improved noticeably."]],
  "AGR-FUN-001": [[5, "Strong preventive cover on wheat. Our flag leaves stayed clean through grain fill, and the label timing was easy to follow."], [4, "Good protectant fungicide. Coverage depends on a fine spray, so calibrate well. We saw less leaf spotting than in the control strip."], [4, "Reliable on barley. Rotating it with a systemic partner kept disease pressure low for the whole season."]],
  "AGR-FUN-002": [[5, "We drench seedling trays at sowing. Damping-off essentially stopped and seedlings were sturdier at transplanting."], [4, "Effective for root rot in our greenhouse peppers. Apply to moist soil for a better result. Clear safety notes on the pack."], [5, "Saved a nursery batch that was starting to collapse. Visible recovery within a week of the drench."]],
  "DEMO-FUN-101": [[5, "Second year using it on tomatoes. Late blight stayed away even during a wet fortnight, and the curative effect on early lesions was real."], [4, "Excellent protection on potatoes. I would like a slightly larger pack for big plots, but the performance is first rate."], [5, "Easy to mix, rainfast and the schedule on the label is realistic. Our agronomist now recommends it to neighbours."]],
  "DEMO-FUN-102": [[5, "On wheat the rust pressure was severe this year and this held it back well. The triple action is convenient in a single pass."], [4, "Used on coffee and saw reduced leaf drop. Results are best when sprayed early, before the rust establishes."], [4, "Good value for large fields. Coverage and sticking were fine in light rain."]],
  "DEMO-FUN-103": [[5, "Powdery mildew on our grapes was stopped in its tracks. The wettable powder mixes well with steady agitation."], [4, "Cucumber downy mildew was under control all season. Spray at the first sign and keep to the interval."], [3, "It worked, but the powder needs thorough mixing to avoid settling in the tank. Results were good once we adjusted our routine.", SR]],
  "DEMO-FUN-104": [[5, "Treated our bean seed and emergence was even and fast. Damping-off losses were close to zero compared with last season."], [4, "Seed dressing coverage is good with a proper mixer. A professional-grade product at a fair price."], [5, "Maize stand count improved clearly. A simple step that protects the whole season."]],
  "AGR-HRB-001": [[5, "Fast, clean weed control in our sorghum. Weeds were visibly burning off within a week with no crop damage at the label rate."], [4, "Good selective herbicide. Spray on a calm day and weeds are controlled evenly. The label guidance is clear."], [4, "Controlled difficult broadleaf weeds on the second pass. Cost per hectare is competitive."]],
  "DEMO-HRB-101": [[5, "Our maize rows were clean by week two after spraying. No yellowing in the crop and the label stages were easy to follow."], [4, "Controlled morning glory and pigweed well. A second spot treatment handled the survivors."], [5, "A reliable broadleaf herbicide we now use every season. Consistent, predictable results."]],
  "DEMO-HRB-102": [[5, "Annual grass control in our soybeans was excellent. Weeds stopped growing within days and the crop was unaffected."], [4, "Good on couch grass patches with a repeat application. Add the recommended adjuvant for best uptake."], [3, "Effective on annual grasses; perennials needed more than one pass, which the label does allow. Clear instructions.", SR]],
  "DEMO-HRB-103": [[5, "Applied pre-emergence on maize and had six clean weeks, just as the label promised. Saved us a hand-weeding round."], [4, "Works best on a fine, moist seedbed. We followed the rate carefully and saw very consistent control."], [4, "A strong residual option. Planning the application before rain made a clear difference."]],
  "AGR-INS-001": [[5, "A dependable broad-spectrum insecticide. Aphids and caterpillars on our kale were cleared in two days."], [4, "Good cover and a short waiting period that suits our harvest schedule. Rotate chemistries as advised."], [5, "Reliable rainfast performance. Worth having in the store for emergencies."]],
  "AGR-INS-002": [[5, "Quick knockdown on a whitefly outbreak in our tunnel. Counts dropped sharply within 48 hours."], [4, "Fast acting, but plan a follow-up to deal with new hatching. Safety notes are clear and thorough."], [4, "Controlled thrips on our onions at the recommended rate. Good value for the volume."]],
  "AGR-INS-003": [[5, "Spider mites on our beans collapsed after one application. Good underside coverage with a fine nozzle."], [4, "Effective on aphids too. Repeat after seven days for heavy infestations, as the label suggests."], [5, "A specialised miticide that actually delivers. We saw clean new growth within a week."]],
  "DEMO-INS-101": [[5, "Systemic action gave us lasting aphid control on cotton seedlings. We needed fewer repeat sprays than before."], [4, "Controls whiteflies on tomatoes well. Observe the pollinator notes and spray in the evening."], [4, "A concentrated formula that goes a long way. Clean mixing and easy to measure."]],
  "DEMO-INS-102": [[5, "Stem borer damage dropped sharply in our maize. Applied at early whorl as advised and the difference was clear."], [4, "Also gave good protection on sugarcane. Timing is critical, so scout the field regularly."], [5, "Fewer dead hearts than last year and a healthier stand at tasselling. Strongly recommended."]],
  "DEMO-INS-103": [[5, "Cutworm losses in our seedbeds fell dramatically after incorporating the granules at planting."], [4, "Easy to apply with our existing spreader, with a consistent stand across the field."], [4, "Good wireworm control on potatoes. Apply into moist soil to get the full benefit."]],
  "AGR-ORG-001": [[5, "Our lettuce leaves were greener and firmer after two sprays. A gentle, reliable organic nutrient option."], [4, "Works well in an organic programme. No residue concerns, and our certifier was satisfied with the documentation."], [5, "Easy to dilute with no nozzle blockages. Customer support answered our questions the same day."]],
  "AGR-ORG-002": [[5, "Leaves look clean and healthy and we noticed fewer soft-bodied insects. A pleasant, natural product to use."], [4, "Good supporting spray in an organic plan. Do not expect it to replace targeted control in a heavy outbreak."], [3, "Pleasant finish and mild repellency. Needed repeat applications after rain to keep the effect.", SR]],
  "DEMO-ORG-101": [[5, "A strong neem formulation. Caterpillar feeding on our cabbage dropped within days and plants stayed clean."], [4, "Effective as an antifeedant. Apply in the evening to avoid leaf burn. The smell fades quickly."], [5, "Fits perfectly in our organic programme and the cold-pressed quality is obvious."]],
  "DEMO-ORG-102": [[5, "Root health on our tomatoes was noticeably better, with fewer soil-borne problems through the season."], [4, "A living product, so we stored it cool and used it fresh. Colonised roots well and established quickly."], [5, "Reduced wilt on our potatoes compared with last year. Great for organic growers."]],
  "DEMO-ORG-103": [[5, "Plants recovered from a heat wave much faster than untreated rows. Fruit set was better too."], [4, "Dilutes easily and the smell is mild. A useful biostimulant when plants are under stress."], [5, "Better flowering and stronger growth on our strawberries. Good value for the quality."]],
  "DEMO-ORG-104": [[5, "Caterpillar control without harming the ladybirds and bees we rely on. Feeding stopped within two to three days."], [4, "Spray in the evening and target young larvae for the best results. Approved for organic production, which our buyer needs."], [5, "Reliable Bt product. Our cabbage was clean at harvest and the documentation was thorough."]],
};

export interface DemoExtraReviewOrder {
  cust: string;
  daysAgo: number;
  items: { sku: string; rating: number; body: string; response: string | null; reviewedAfterDays: number }[];
}

const POOL = ["farmer", "c2", "c3", "c4", "c5", "c6", "c7", "c8"];

/**
 * Deterministic plan: every extra review gets a different reviewer than the product's earlier ones, and the reviews are packed into
 * delivered orders of up to three products per customer (one review per order+product, as the real flow requires).
 */
export function planDemoExtraReviewOrders(): DemoExtraReviewOrder[] {
  const used = new Map<string, Set<string>>();
  for (const [cust, status, , lines] of DEMO_ORDERS) {
    const sku = lines[0][0];
    if (status === "delivered" && DEMO_REVIEWS[sku]) (used.get(sku) ?? used.set(sku, new Set()).get(sku)!).add(cust);
  }
  const perCust = new Map<string, { sku: string; rating: number; body: string; response: string | null; daysAgo: number }[]>();
  Object.keys(DEMO_MORE_REVIEWS).forEach((sku, idx) => {
    const taken = used.get(sku) ?? new Set<string>();
    DEMO_MORE_REVIEWS[sku].forEach(([rating, body, response], k) => {
      let c = POOL[(idx * 3 + k + 1) % POOL.length];
      for (let step = 0; taken.has(c) && step < POOL.length; step++) c = POOL[(POOL.indexOf(c) + 1) % POOL.length];
      taken.add(c);
      const list = perCust.get(c) ?? [];
      list.push({ sku, rating, body, response: response ?? null, daysAgo: 8 + ((idx * 11 + k * 29) % 110) });
      perCust.set(c, list);
    });
  });
  const out: DemoExtraReviewOrder[] = [];
  for (const cust of POOL) {
    const list = (perCust.get(cust) ?? []).sort((a, b) => b.daysAgo - a.daysAgo);
    for (let i = 0; i < list.length; i += 3) {
      const chunk = list.slice(i, i + 3);
      const daysAgo = Math.max(...chunk.map((c) => c.daysAgo)) + 4;
      out.push({ cust, daysAgo, items: chunk.map((c) => ({ sku: c.sku, rating: c.rating, body: c.body, response: c.response, reviewedAfterDays: Math.max(1, daysAgo - c.daysAgo) })) });
    }
  }
  return out;
}
