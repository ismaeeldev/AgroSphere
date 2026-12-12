const fs = require("fs");
function edit(f, fn) {
  let s = fs.readFileSync(f, "utf8");
  const crlf = s.includes("\r\n");
  if (crlf) s = s.replace(/\r\n/g, "\n");
  s = fn(s);
  fs.writeFileSync(f, crlf ? s.replace(/\n/g, "\r\n") : s);
}
const CARD_OLD = 'className="rounded-2xl border bg-card p-5 shadow-sm sm:p-6"';
const CARD_NEW = 'className="rounded-3xl border bg-card p-5 shadow-lg shadow-primary/5 animate-in fade-in-0 slide-in-from-bottom-3 duration-500 [animation-fill-mode:backwards] motion-reduce:animate-none sm:p-7"';
const tile = (Icon) => `<span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary-ink" aria-hidden="true"><${Icon} className="size-5" /></span>`;

edit("app/(storefront)/returns/page.tsx", (s) => {
  s = s.split('className="rounded-2xl border bg-card p-5 shadow-sm sm:p-6"').join(CARD_NEW);
  s = s.replace('className="rounded-2xl border bg-card p-5 text-sm text-muted-foreground shadow-sm sm:p-6"', CARD_NEW.replace('p-5 shadow-lg', 'p-5 text-sm text-muted-foreground shadow-lg'));
  const swap = (id, label, Icon) => {
    const a = `<h2 id="${id}" className="text-lg font-semibold">\n                ${label}\n              </h2>`;
    if (!s.includes(a)) throw new Error("missing " + id);
    s = s.replace(a, `<h2 id="${id}" className="flex items-center gap-3 text-xl font-bold tracking-tight">\n                ${tile(Icon)}\n                ${label}\n              </h2>`);
  };
  swap("delivery-heading", "Delivery", "Truck");
  swap("shipping-heading", "Shipping policy", "PackageCheck");
  swap("returns-heading", "Returns and refunds", "RotateCcw");
  swap("contact-heading", "Questions?", "LifeBuoy");
  s = s.replace('import Link from "next/link";', 'import Link from "next/link";\nimport { LifeBuoy, PackageCheck, RotateCcw, Truck } from "lucide-react";');
  s = s.replace('<p className="mt-3 text-sm font-medium">You can ask for a return', '<p className="mt-4 rounded-xl bg-primary/5 px-4 py-3 text-sm font-medium text-foreground">You can ask for a return');
  return s;
});

edit("components/storefront/PolicyPage.tsx", (s) => {
  s = s.split('className="rounded-2xl border bg-card p-5 shadow-sm sm:p-6"').join(CARD_NEW);
  s = s.replace('className="rounded-2xl border bg-card p-5 text-sm leading-relaxed shadow-sm sm:p-6"', CARD_NEW.replace('p-5 shadow-lg', 'p-5 text-sm leading-relaxed shadow-lg'));
  return s;
});
