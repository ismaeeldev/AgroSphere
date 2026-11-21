// Platform FAQ (product facts only; no adoption claims). Plan prices are deliberately NOT repeated here: the Pricing page reads them
// from the live plan config, so this copy points there instead of risking drift.
export interface FaqGroup {
  id: string;
  title: string;
  items: { q: string; a: string }[];
}

export const FAQ_GROUPS: FaqGroup[] = [
  {
    id: "platform",
    title: "The platform",
    items: [
      { q: "What is AgroSphere?", a: "A storefront platform built for crop-protection retailers. Each company gets its own branded store on its own subdomain, with orders, inventory, finance, a precision dose calculator, AI crop diagnosis and a verified field-officer network." },
      { q: "Can I try it before I apply?", a: "Yes. The live demo store is a real, running AgroSphere tenant. Open it from the home page or the Features page and click through it the way a farmer or a store admin would." },
      { q: "How long does setup take?", a: "You apply in a few steps by choosing a plan and a store address. Our team reviews every application, and once it is approved you receive an invitation to set up your account and start adding products." },
    ],
  },
  {
    id: "payments",
    title: "Pricing and payments",
    items: [
      { q: "Do you take a commission on my sales?", a: "No. AgroSphere takes no commission on any plan. Stripe charges its standard card processing fee, which is passed through at cost with no mark-up. You only pay your monthly plan." },
      { q: "Where does the money from an order go?", a: "Orders are paid out through Stripe directly to your own connected Stripe account. Stripe's fee is shown on each order and on your Finance page so you can reconcile it." },
      { q: "Is there a free trial, and when do I start paying?", a: "Once our team approves your application, your store starts with a 14-day trial. Before it ends, start your monthly plan from the billing page in your dashboard. If no plan has been started when the trial and a short grace period end, the store is suspended until you subscribe. Your data is kept." },
      { q: "What happens to my store if I cancel?", a: "Cancelling takes effect at the end of the period you have paid for. After that the store is suspended: your customers see an unavailable page and cannot view their orders. Export anything you need before you cancel, and tell customers in advance." },
      { q: "Is there a contract?", a: "No. Plans are month-to-month. You can upgrade, downgrade or cancel from your dashboard's billing page. See the Pricing page for what each plan includes." },
      { q: "What happens to my data if I downgrade?", a: "Features your plan no longer includes are switched off, not deleted. Your documents, chat logs and diagnosis history are kept and come back as soon as you upgrade again." },
    ],
  },
  {
    id: "ai",
    title: "AI and advice",
    items: [
      { q: "How does AI crop diagnosis work?", a: "A farmer uploads a photo of a crop problem and receives a likely diagnosis together with matching products from your catalogue. Every diagnosis is logged for your review." },
      { q: "What if the AI is not sure?", a: "Below a confidence floor the farmer is routed to a field officer instead of being handed a guess, so a weak result never reads as firm advice." },
    ],
  },
  {
    id: "trust",
    title: "Security and data",
    items: [
      { q: "Is my company's data kept separate from other companies?", a: "Yes. Every company's data is isolated from every other company's at the database level. The Security and Trust page explains how in detail." },
      { q: "Where can I read the legal terms?", a: "The Terms of Service, Privacy Policy and Data Processing Agreement are linked in the footer of every page." },
    ],
  },
];
