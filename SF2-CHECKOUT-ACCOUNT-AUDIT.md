
---

# Round 2 (2026-11-18): lead-decided gaps built, live rounds

## Requirements added by decision (not in the SRS; record in SRS on next revision)
1. **Address book (customer)**: saved addresses per customer, max 10, one default (DB partial unique index), add/edit/delete/make default on /profile, selectable at checkout, default pre-fills checkout. Table `CustomerAddress` (RLS forced). Erased on account deletion.
2. **Return / refund requests**: customer submits from the order detail (reason list, optional note, shipped/delivered orders inside the tenant's window, one open request per order). Dashboard **Orders > Returns** queue (status new/approved/rejected/refunded, staff note shared in the outcome email, link to the order's existing refund action). Table `ReturnRequest` (RLS forced). Emails through the central Resend layer inside the tenant email context (demo tenants redirected); rate limits 5/h customer, 60/10 min staff. Photos were NOT built (Cloudinary-safe upload path not available for customer files).
3. **Tenant shipping and policy settings** (Dashboard > Settings > Support contact > "Shipping, returns and tax"): delivery lead time, minimum order (enforced server-side in create-session on the priced net, also shown on product page, cart, checkout), shipping policy, returns policy, return window days (0 = off, empty = 14 when a policy exists), tax ID printed on invoices. Public page **/returns** renders the tenant text.
4. **Customer tax ID at checkout** (optional, validated, `Order.customerTaxId`), printed on the invoice next to the store's tax ID.
5. Dropped by the lead: wishlist sharing, guest tracking (SRS has no guest checkout), COD / bank transfer.
New audit actions (visible): `store_policies_updated`, `return_requested`, `return_request_resolved`. Migration `20261118120000_sf2_address_book_returns_policies` (additive, applied, recorded; deploy order in docs/go-live-checklist.md).

## Live verification (production build, throwaway tenants sf2l light #FFF1A6 and sf2d dark #0A0F1F, demo read-only)
Click tests (390px, sf2l): login with returnTo, product delivery + minimum notes, paused-payments notice, save for later (toast + line removed), address book add / inline validation / second address / make default, checkout address radios fill the form, "different address" clears it, tax ID field, shipping info, cancel banner, /returns policy page, return request submit and persistence after reload, sign-out-other-devices. Dashboard (order_manager): returns queue lists the request, Approve then Mark refunded work (badge, toasts). Server-side: with a fake connect id on the throwaway tenant create-session answered 400 `below_minimum_order` ("This store's minimum order is ...") and an invalid tax id 400 with a field error. Screenshots: scratchpad `sf2\` (`r1-*`, `r2-*`, `click-*`, `dash-*`, `min-*`).

Defects found live and fixed: (1) /dashboard/orders/returns served the in-shell 404 (missing from `lib/dashboard/known-routes.ts`); (2) the address dialog treated every response as a 401 (false "session expired"); (3) paused notice sat at the bottom of the mobile cart (moved above the items); (4) minimum-order message was invisible on the mobile cart bar (added); (5) minimum message used "USD 150.00" (now currency formatted); (6) profile section order (Security before the long Wishlist).

Web Vitals (390px, signed in, prod build under load from other agents, remote Neon): CLS 0.000 on every page, 0 to 264 ms long tasks. TTFB about 1.8-2.2 s on all pages (including /login, so environment load, not page specific); /cart LCP 10.3 s and /checkout 8.4 s (DCL 10.0 / 8.4 s) are the slow ones and need a re-measure on an idle machine; /profile 3.7 s, order detail 2.9 s, /returns 2.2 s. No "before" numbers exist because the pages were rebuilt; a before/after delta could not be produced honestly.

## Known remaining
- Dashboard top-bar breadcrumb on /dashboard/orders/returns reads "Orders detail" (shell file owned by the sidebar agent).
- Order-detail first load took up to 22 s once during a rebuild burst; queries were parallelised afterwards, re-measure idle.
- Dark-tenant, 768 and 1536 shots are partial because the production server restarted repeatedly during the run (other agents' rebuilds).
- Customer return photos, address autocomplete, per-order tax invoices beyond the two IDs: not built.
