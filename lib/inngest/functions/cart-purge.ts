import { inngest } from "@/lib/inngest/client";
import { purgeIdleCarts } from "@/lib/cart/cart-purge";

// F-2126 - daily purge of idle guest (30 days) and customer (90 days) carts.
export const cartPurge = inngest.createFunction(
  { id: "cart-purge", name: "Cart data - idle cart purge", triggers: [{ cron: "TZ=UTC 25 4 * * *" }], concurrency: { limit: 1 } },
  async ({ step }) => step.run("purge", () => purgeIdleCarts())
);
