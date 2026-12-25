// 17.10 gate 10.3d: cart, checkout and checkout success (payment-adjacent Kind C pages). The functional core is ALWAYS rendered (inside the locked
// region, never behind CMS state); only the page-header copy and the above/below slots are editable; edit mode (the editor canvas) never starts
// any payment code. Run: npx tsx --test --test-force-exit tests/cms/cms-payment-pages-wiring.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { SECTION_INVENTORY } from "../../lib/cms/shared";
import { coverageFor } from "../../lib/cms/page-coverage";
import { EDIT_MODE_PAGES, buildSectionEdit } from "../../lib/cms/edit-attrs";
import { PAGE_PATHS } from "../../lib/cms/page-paths";
import { parseEntityParam } from "../../lib/cms/preview-entity";

const root = path.resolve(import.meta.dirname, "..", "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");
const CART = read("app/(storefront)/cart/page.tsx");
const CHECKOUT = read("app/(storefront)/checkout/page.tsx");
const SUCCESS = read("app/(storefront)/checkout/success/page.tsx");

describe("10.3d registry, coverage, paths", () => {
  it("page-header sections carry the built-in text as the default (headline text lives in the page, registry only declares the slot)", () => {
    for (const k of ["cart", "checkout", "checkout-success"] as const) {
      assert.ok(SECTION_INVENTORY[k].some((s) => s.key === "page-header"), k);
      assert.ok((EDIT_MODE_PAGES as readonly string[]).includes(k), k);
      assert.doesNotThrow(() => buildSectionEdit(k, "page-header"));
    }
    assert.deepEqual(PAGE_PATHS.cart, "/cart");
    assert.deepEqual(PAGE_PATHS.checkout, "/checkout");
    assert.deepEqual(PAGE_PATHS["checkout-success"], "/checkout/success");
  });
  it("the built-in defaults are the current visitor text", () => {
    assert.match(CART, /defaultTitle=\{<>Your <span className="text-white">Cart<\/span><\/>\}/);
    assert.match(CART, /defaultIntro="Review your products, adjust quantities and check out when you are ready\."/);
    assert.match(CART, /eyebrow="Secure checkout"/);
    assert.match(CHECKOUT, /\?\? "Checkout"/);
    assert.match(SUCCESS, /NO_ORDER_TITLE = "No order to show"/);
    assert.match(SUCCESS, /NO_ORDER_BODY = "This page opens automatically after you check out\."/);
  });
  it("coverage regions match the ids the pages use", () => {
    assert.ok(coverageFor("/cart")!.locked.some((l) => l.id === "cart-core"));
    assert.ok(coverageFor("/checkout")!.locked.some((l) => l.id === "checkout-core"));
    assert.ok(coverageFor("/checkout/success")!.locked.some((l) => l.id === "order-confirmation"));
    assert.match(CART, /regionId="cart-core"/);
    assert.match(CHECKOUT, /regionId="checkout-core"/);
    assert.match(SUCCESS, /regionId="order-confirmation"/);
  });
  it("an order can never be a preview entity (no real order data in the canvas)", () => {
    for (const e of ["order:abc123", "orders:abc", "checkout:abc"]) assert.equal(parseEntityParam(e), null, e);
  });
});

describe("Kind C: the functional core is present, unconditional, inside the shell", () => {
  it("cart: CartView inside the cart-core LockedRegion, never behind CMS state", () => {
    const open = CART.indexOf("<LockedRegion");
    const core = CART.indexOf("<CartView {...props}");
    assert.ok(open > 0 && core > open && core < CART.indexOf("</LockedRegion>"));
    const line = CART.slice(CART.lastIndexOf("\n", core), CART.indexOf("\n", core));
    assert.doesNotMatch(line, /(copy|editMode|banner)\b[^=]*&&/);
    assert.doesNotMatch(line, /\?\s/);
  });
  it("checkout: the visitor CheckoutView follows the TemplateShell opening, unconditionally", () => {
    const core = CHECKOUT.indexOf("<CheckoutView");
    const shell = CHECKOUT.lastIndexOf("<TemplateShell", core);
    assert.ok(shell > 0 && core > shell && core < CHECKOUT.lastIndexOf("</TemplateShell>"));
    const line = CHECKOUT.slice(CHECKOUT.lastIndexOf("\n", core), CHECKOUT.indexOf("\n", core));
    assert.doesNotMatch(line, /(copy|editMode)\b[^=]*&&/);
    assert.match(CHECKOUT, /<TemplateShell pageKey="checkout"[^>]*editMode=\{false\}/);
  });
  it("success: the status poller follows the TemplateShell opening, selected only by the orderId", () => {
    const core = SUCCESS.indexOf("<CheckoutSuccessStatus orderId");
    const shell = SUCCESS.lastIndexOf("<TemplateShell", core);
    assert.ok(shell > 0 && core > shell);
    assert.match(SUCCESS, /\{orderId \? <CheckoutSuccessStatus orderId=\{orderId\} \/> : <NoOrderCard/);
  });
});

describe("edit mode (the canvas) runs no payment code", () => {
  it("checkout: the edit branch returns before any customer/cart/cancel-release read and renders no CheckoutView", () => {
    const edit = CHECKOUT.indexOf("await isEditModeFor(tenantId)");
    const end = CHECKOUT.indexOf("const copy = await getPageCopy");
    assert.ok(edit > 0 && end > edit);
    const branch = CHECKOUT.slice(edit, end);
    assert.match(branch, /return \(/);
    for (const bad of ["CheckoutView", "getStorefrontCustomer", "releaseCancelledCheckout", "getCart", "fetch(", "stripe", "redirect("]) assert.ok(!branch.includes(bad), bad);
    for (const later of ["getStorefrontCustomer(tenantId)", "releaseCancelledCheckout(tenantId"]) assert.ok(CHECKOUT.indexOf(later) > end, later);
  });
  it("success: the edit branch returns before the session read and never renders the status component", () => {
    const edit = SUCCESS.indexOf("await isEditModeFor(tenantId)");
    const end = SUCCESS.indexOf("const raw =");
    const branch = SUCCESS.slice(edit, end);
    for (const bad of ["CheckoutSuccessStatus", "getStorefrontCustomer", "searchParams", "orderId", "fetch("]) assert.ok(!branch.includes(bad), bad);
    assert.ok(SUCCESS.indexOf("getStorefrontCustomer(tenantId)") > end);
  });
  it("cart: in edit mode no cart is read (EMPTY_CART), the loader is only called otherwise", () => {
    assert.match(CART, /const props = editMode \? EMPTY_CART : await loadCartProps\(\)/);
  });
  it("none of the three pages (nor the shell) import Stripe or create sessions/orders directly", () => {
    for (const src of [CART, CHECKOUT, SUCCESS]) assert.doesNotMatch(src, /from "stripe"|createStripeCheckoutSession|createTenantCheckoutSession|order\.create/);
  });
  it("the create-session route still sits behind withCsrfCheck (assertNotEditorMutation first)", () => {
    assert.match(read("app/api/storefront/checkout/create-session/route.ts"), /withCsrfCheck\(/);
    const csrf = read("lib/csrf.ts");
    assert.ok(csrf.indexOf("assertNotEditorMutation(req)") > 0);
  });
});
