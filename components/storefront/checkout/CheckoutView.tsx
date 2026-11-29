"use client";

import { PriceChangeNotice, type PriceNotice } from "@/components/storefront/PriceChangeNotice";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, BadgeCheck, Loader2, Lock, ShieldAlert, ShoppingCart, Truck } from "lucide-react";
import { DemoStoreNotice, PayingOverlay, SecureChips } from "./CheckoutExtras";
import { toast } from "@/lib/toast";
import { actionSuccess } from "@/lib/storefront/action-toast";
import { formatGpsPin } from "@/lib/checkout/gps-pin";
import { cartToasts, TOAST_DURATION } from "@/lib/toasts";
import { removeCartItemAction, updateCartItemQuantityAction } from "@/app/(storefront)/cart/actions";
import { attemptKeyFor, checkoutFingerprint } from "@/lib/checkout/attempt-key";
import {
  APPLICATOR_LICENSE_MAX_LENGTH,
  EMPTY_SHIPPING_ADDRESS,
  IDEMPOTENCY_HEADER,
  parseShippingAddress,
  type ShippingAddress,
  type ShippingAddressField,
  type ShippingFieldErrors,
  type StockConflictItem,
} from "@/lib/checkout/shared";
import { groupOrderPayload, readGroupOrder } from "@/lib/pricing/group-order-storage";
import { volumeUnitPriceOrNull } from "@/lib/pricing/volume-pricing";
import { mapApiErrorToFields } from "@/lib/form-errors";
import { useStoreBrand } from "@/components/storefront/layout/BrandContext";
import { PaymentsPausedNotice } from "./PaymentsPausedNotice";
import { PaymentTrustCues } from "./PaymentTrustCues";
import type { SupportContact } from "@/lib/checkout/readiness";
import { MAX_ADDRESSES, type SavedAddress } from "@/lib/addresses/shared";
import { belowMinimumOrder, minimumOrderMessage } from "@/lib/store-policies/shared";
import { CheckoutSummary, FOCUS_RING, type DiscountState, type SummaryBundle, type SummaryLine } from "./CheckoutSummary";
import { countryNames } from "@/lib/checkout/country";

// ============================================================================================
// Module 7.6 (SRS 4.3.4) — the /checkout page's client half.
//
// Layout (UI Reference): lg:grid-cols-3 — summary sidebar lg:col-span-1, sticky; form lg:col-span-2.
// Below lg the summary renders ABOVE the form (it is first in DOM order; lg:order-last moves it to
// the right-hand column on desktop).
//
// PAY NOW / DOUBLE-SUBMIT: the very first statements of submit() are synchronous — an in-flight ref
// check-and-set and `button.disabled = true` written straight to the DOM — BEFORE any React state
// update, validation or await. A second click (or Enter) landing in the same frame finds the ref
// already set / the button already disabled, so at most ONE request is ever sent. The button is
// re-enabled only when a request RETURNS an error (or client validation stops it); never while a
// request is pending, and never after success (the page navigates away).
//
// IDEMPOTENCY-KEY: lib/checkout/attempt-key.ts — same cart+code => same key (safe retry), any cart
// change => new key.
// ============================================================================================

export type CheckoutLineProp = SummaryLine & { requiresApplicatorCredential: boolean; dangerousGoods?: boolean };

type Props = {
  initialTaxId?: string;
  /** SD-318 */
  priceNotices?: PriceNotice[];
  /** SD-316: false blocks Pay (the server enforces it too). Undefined = unknown, treated as verified. */
  emailVerified?: boolean;
  lines: CheckoutLineProp[];
  /** Module 12.3 bundle lines (read-only here; edited in /cart). */
  bundles?: SummaryBundle[];
  /** Bundles whose live stock can't cover the cart quantity: Pay Now stays blocked until fixed in /cart. */
  unavailableBundleNames?: string[];
  /** F-2137: names of restricted products inside bundles in the cart (licence-gated like loose lines). */
  bundleRestrictedNames?: string[];
  currency: string;
  /** F-1009: the licence from this customer's last restricted order, when still valid. */
  rememberedLicence?: { ref: string; issuer: string; expiry: string } | null;
  initialAddress: ShippingAddress;
  removedProductNames: string[];
  /** SF2: the pre-Stripe gate evaluated up front (lib/checkout/readiness.ts). */
  payments?: { ready: boolean; storeName: string; support: SupportContact; nearbyHelp: boolean; /** The public demo store: payments are off on purpose. */ isDemo?: boolean };
  /** SF2: the customer came back from Stripe's hosted page without paying (cancel_url ?payment=cancelled). */
  cancelled?: boolean;
  /** SF2: the customer's address book (default first) and the tenant's shipping settings. */
  savedAddresses?: SavedAddress[];
  policies?: { minimumOrderAmount: number | null; deliveryLeadTime: string | null; shippingPolicy: string | null; hasReturnsPolicy?: boolean };
};

type Field = { name: ShippingAddressField; label: string; autoComplete: string; optional?: boolean; type?: string; inputMode?: "tel" | "text"; span?: 2 };

const ADDRESS_FIELDS: Field[] = [
  { name: "fullName", label: "Full name", autoComplete: "name", span: 2 },
  { name: "phone", label: "Phone number", autoComplete: "tel", type: "tel", inputMode: "tel", span: 2 },
  { name: "line1", label: "Street address or farm name", autoComplete: "address-line1", span: 2 },
  { name: "line2", label: "Address line 2", autoComplete: "address-line2", optional: true, span: 2 },
  { name: "landmark", label: "Village, landmark or directions", autoComplete: "off", optional: true, span: 2 },
  { name: "gpsPin", label: "GPS pin", autoComplete: "off", optional: true, span: 2 },
  { name: "city", label: "Town / city", autoComplete: "address-level2" },
  { name: "region", label: "State / province", autoComplete: "address-level1", optional: true },
  { name: "postalCode", label: "Postal code", autoComplete: "postal-code", optional: true },
  { name: "country", label: "Country", autoComplete: "country-name" },
];

const INPUT_CLASS = `h-12 w-full rounded-xl border border-input bg-background px-3.5 text-base placeholder:text-muted-foreground transition-[border-color,box-shadow] duration-200 hover:border-foreground/30 aria-invalid:border-destructive disabled:opacity-50 sm:h-11 sm:text-sm ${FOCUS_RING}`;

const PAY_REQUEST_TIMEOUT_MS = 25_000;
const NO_SUPPORT: SupportContact = { email: null, phone: null, hours: null };

export function CheckoutView({ lines: initialLines, bundles = [], unavailableBundleNames = [], bundleRestrictedNames = [], currency, rememberedLicence = null, initialAddress, removedProductNames, payments, cancelled = false, savedAddresses = [], policies, priceNotices = [], emailVerified = true, initialTaxId = "" }: Props) {
  const router = useRouter();
  const { name: storeName, legalBaseUrl } = useStoreBrand();
  const [lines, setLines] = useState(initialLines);
  const [address, setAddress] = useState<ShippingAddress>(initialAddress);
  const [fieldErrors, setFieldErrors] = useState<ShippingFieldErrors>({});
  // F-1009: pre-filled from the licence on the customer's last restricted order while it is still valid.
  const [license, setLicense] = useState(rememberedLicence?.ref ?? "");
  const [licenceIssuer, setLicenceIssuer] = useState(rememberedLicence?.issuer ?? "");
  const [licenceExpiry, setLicenceExpiry] = useState(rememberedLicence?.expiry ?? "");
  const [licenseError, setLicenseError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<Record<string, StockConflictItem>>({});
  const [busyLineId, setBusyLineId] = useState<string | null>(null);
  const [discount, setDiscount] = useState<DiscountState>({ kind: "idle", error: null });
  const [discountInput, setDiscountInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  // True only once the order has passed validation and the payment session is being created (drives the full-screen hand-off), so a client-side validation stop never flashes it.
  const [paying, setPaying] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  // SF2: the store cannot take payments yet (gate), known up front or learned from the create-session response.
  const [paused, setPaused] = useState(payments ? !payments.ready : false);
  // SF2: address book selection, optional tax ID, "save this address".
  const sameAs = (a: SavedAddress) => ADDRESS_FIELDS.every((f) => (a[f.name] ?? "") === (initialAddress[f.name] ?? ""));
  const [selectedId, setSelectedId] = useState<string>(() => savedAddresses.find(sameAs)?.id ?? "new");
  const [taxId, setTaxId] = useState(initialTaxId);
  const [saveAddress, setSaveAddress] = useState(false);
  const [locating, setLocating] = useState(false);
  // SF2: offline guard: Pay Now explains itself instead of failing after a long spinner.
  const [online, setOnline] = useState(true);
  const [showCancelled, setShowCancelled] = useState(cancelled);
  useEffect(() => {
    const sync = () => setOnline(navigator.onLine !== false);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  const inFlightRef = useRef(false);
  const payButtonRef = useRef<HTMLButtonElement>(null);
  const summaryRef = useRef<HTMLElement>(null);

  // F-2137: a restricted product inside a bundle needs the applicator license too (the server enforces the same rule).
  const needsLicense = lines.some((l) => l.requiresApplicatorCredential) || bundleRestrictedNames.length > 0;
  const hasConflicts = Object.keys(conflicts).length > 0;
  // SF2: client pre-check of the tenant's minimum order (the server enforces it again on the priced net).
  const clientNet =
    (lines.reduce((s, l) => s + Math.round((discount.kind === "applied" && discount.reductions?.[l.productId] === "coupon" ? l.price : (l.volumeUnitPrice ?? l.price)) * 100) * l.quantity, 0) +
      bundles.reduce((s, b) => s + Math.round(b.unitPrice * 100) * b.quantity, 0)) /
      100 -
    (discount.kind === "applied" ? discount.amountOff : 0);
  const minCheck = belowMinimumOrder(clientNet, policies?.minimumOrderAmount);
  const fmtMoney = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency }).format(n);
  const licenseMissing = needsLicense && license.trim() === "";
  const bundleBlocked = unavailableBundleNames.length > 0;
  const blocked = !emailVerified || paused || !online || minCheck.below || (lines.length === 0 && bundles.length === 0) || hasConflicts || bundleBlocked || licenseMissing || busyLineId !== null || discount.kind === "applying";
  const appliedCode = discount.kind === "applied" ? discount.code : null;

  const blockedReason = useMemo(() => {
    if (!emailVerified) return "Verify your email address to check out. We sent you a verification link when you signed up.";
    if (paused) return "Online payment is not available for this store yet. Your cart is saved.";
    if (!online) return "You're offline. Reconnect to continue. Your cart is saved.";
    if (minCheck.below && policies?.minimumOrderAmount) return minimumOrderMessage(policies.minimumOrderAmount, minCheck.shortBy, fmtMoney);
    if (hasConflicts) return "Update the highlighted items in your order summary to continue.";
    if (bundleBlocked) return `${unavailableBundleNames.join(", ")} can't be fulfilled right now. Adjust or remove it in your cart to continue.`;
    if (licenseMissing) return "Enter your applicator license reference to continue.";
    return null;
  }, [emailVerified, paused, online, minCheck.below, minCheck.shortBy, policies?.minimumOrderAmount, currency, hasConflicts, bundleBlocked, unavailableBundleNames, licenseMissing]);

  // ---- Discount (validate only) ---------------------------------------------------------
  const validateCode = useCallback(async (code: string): Promise<DiscountState> => {
    try {
      const res = await fetch("/api/storefront/checkout/validate-discount", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const body = await res.json().catch(() => null);
      if (body?.valid === true) return {
          kind: "applied",
          code: body.code,
          amountOff: Number(body.amountOff),
          reductions: Object.fromEntries(((body.lines ?? []) as { productId: string; reduction: "coupon" | "volume" | "none" }[]).map((x) => [x.productId, x.reduction])),
        };
      return { kind: "idle", error: typeof body?.message === "string" ? body.message : "We couldn't check that code. Please try again." };
    } catch {
      return { kind: "idle", error: "We couldn't check that code — check your connection and try again." };
    }
  }, []);

  const applyDiscount = async () => {
    const code = discountInput.trim();
    if (!code || discount.kind === "applying") return;
    setDiscount({ kind: "applying" });
    const next = await validateCode(code);
    setDiscount(next);
    if (next.kind === "applied") toast.success(`Code ${next.code} applied.`, { duration: TOAST_DURATION.success });
    else if (next.kind === "idle" && next.error) toast.error(next.error, { duration: TOAST_DURATION.error });
  };

  const removeDiscount = () => {
    setDiscount({ kind: "idle", error: null });
  };

  // After any cart change, an applied code's amount (or eligibility) may have changed — re-check it.
  const revalidateAppliedCode = useCallback(
    async (code: string | null) => {
      if (!code) return;
      const next = await validateCode(code);
      setDiscount(next);
      if (next.kind === "idle") {
        setDiscountInput(code);
        toast.info("Your discount code no longer applies to this cart.", { duration: TOAST_DURATION.info });
      }
    },
    [validateCode]
  );

  // ---- Stock-conflict resolution (per line) ---------------------------------------------
  const adjustLine = async (productId: string, quantity: number) => {
    if (quantity < 1) return;
    setBusyLineId(productId);
    try {
      const result = await updateCartItemQuantityAction(productId, quantity);
      if (!result.ok) {
        if (result.error === "not_available" || result.error === "out_of_stock") {
          setConflicts((c) => ({
            ...c,
            [productId]: { productId, available: 0, requested: quantity, reason: result.error === "not_available" ? "unavailable" : undefined },
          }));
        }
        toast.error(result.message, { duration: TOAST_DURATION.error });
        return;
      }
      setLines((ls) => ls.map((l) => (l.productId === productId ? { ...l, quantity: result.quantity, stock: result.maxAvailable, volumeUnitPrice: volumeUnitPriceOrNull(l.price, l.tiers ?? [], result.quantity) } : l)));
      setConflicts((c) => {
        const next = { ...c };
        if (result.quantity <= result.maxAvailable) delete next[productId];
        else next[productId] = { productId, available: result.maxAvailable, requested: result.quantity };
        return next;
      });
      router.refresh(); // navbar cart badge
      void revalidateAppliedCode(appliedCode);
    } catch {
      toast.error("We couldn't update that item — check your connection and try again.", { duration: TOAST_DURATION.error });
    } finally {
      setBusyLineId(null);
    }
  };

  const removeLine = async (productId: string) => {
    setBusyLineId(productId);
    try {
      const { removed } = await removeCartItemAction(productId);
      if (!removed) {
        toast.error("We couldn't remove that item. Please try again.", { duration: TOAST_DURATION.error });
        return;
      }
      const removedName = lines.find((l) => l.productId === productId)?.name;
      if (removedName) actionSuccess(cartToasts.remove.success(removedName), "removed");
      setLines((ls) => ls.filter((l) => l.productId !== productId));
      setConflicts((c) => {
        const next = { ...c };
        delete next[productId];
        return next;
      });
      router.refresh();
      void revalidateAppliedCode(appliedCode);
    } catch {
      toast.error("We couldn't remove that item — check your connection and try again.", { duration: TOAST_DURATION.error });
    } finally {
      setBusyLineId(null);
    }
  };

  // ---- Pay Now --------------------------------------------------------------------------
  // submit() writes `disabled = true` straight to the DOM (synchronous double-submit guard), which
  // React does not know about. After EVERY render, re-assert the DOM attribute to exactly what React
  // rendered — otherwise, e.g. after an insufficient_stock error, React's `disabled` prop stays true
  // (submitting -> blocked), React sees "no change" and never re-applies it, and a manual
  // `disabled = false` would leave Pay Now clickable during an unresolved stock conflict.
  const payDisabled = submitting || blocked;
  useLayoutEffect(() => {
    if (payButtonRef.current && !inFlightRef.current) payButtonRef.current.disabled = payDisabled;
  });
  const [, forceRender] = useState(0);
  const reEnable = () => {
    inFlightRef.current = false;
    setSubmitting(false);
    setPaying(false);
    forceRender((n) => n + 1); // guarantees a render (and the layout-effect re-sync) even if no other state changed
  };

  // Browser Back from the hosted payment page can restore this page from the back/forward cache with
  // Pay Now still disabled + spinning (we deliberately never re-enable on success). Re-arm it then.
  useEffect(() => {
    const onPageShow = (ev: PageTransitionEvent) => {
      if (ev.persisted && inFlightRef.current) reEnable();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // FIRST, synchronously, before anything else: claim the attempt and disable the button in the
    // DOM itself. Nothing below this line can run twice for one click burst.
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    if (payButtonRef.current) payButtonRef.current.disabled = true;
    setSubmitting(true);
    setFormError(null);

    if (blocked) {
      reEnable();
      return;
    }
    const parsed = parseShippingAddress(address);
    if (!parsed.ok) {
      setFieldErrors(parsed.fieldErrors);
      const first = ADDRESS_FIELDS.find((f) => parsed.fieldErrors[f.name]);
      if (first) document.getElementById(`ship-${first.name}`)?.focus();
      reEnable();
      return;
    }
    setFieldErrors({});

    // SF2: "save this address" (best effort, never blocks the payment).
    if (saveAddress && selectedId === "new" && savedAddresses.length < MAX_ADDRESSES) {
      try {
        await fetch("/api/storefront/profile/addresses", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...parsed.data, label: "", isDefault: savedAddresses.length === 0 }), signal: AbortSignal.timeout(8000) });
      } catch {
        /* the address book is a convenience */
      }
    }

    setPaying(true);
    const idempotencyKey = attemptKeyFor(checkoutFingerprint(lines, appliedCode, bundles));
    let res: Response;
    let body: Record<string, unknown> | null;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), PAY_REQUEST_TIMEOUT_MS);
    try {
      res = await fetch("/api/storefront/checkout/create-session", {
        signal: controller.signal,
        method: "POST",
        headers: { "Content-Type": "application/json", [IDEMPOTENCY_HEADER]: idempotencyKey },
        body: JSON.stringify({
          shippingAddress: parsed.data,
          applicatorLicenseRef: needsLicense ? license.trim() : undefined,
          applicatorLicenceIssuer: needsLicense && licenceIssuer.trim() ? licenceIssuer.trim() : undefined,
          applicatorLicenceExpiry: needsLicense && licenceExpiry ? licenceExpiry : undefined,
          customerTaxId: taxId.trim() || undefined,
          discountCode: appliedCode ?? undefined,
          groupOrderMembers: groupOrderPayload(readGroupOrder(window.sessionStorage))?.filter((m) => !m.productId || lines.some((l) => l.productId === m.productId)),
        }),
      });
      body = await res.json().catch(() => null);
    } catch (err) {
      // Network failure / timeout: the request may or may not have reached the server. Retrying is safe — the
      // cart is unchanged, so the SAME Idempotency-Key is resent and a success can't be duplicated.
      const timedOut = err instanceof DOMException && err.name === "AbortError";
      const netMsg = timedOut
        ? "This is taking longer than expected. Press Pay Now again when you are ready. You won't be charged twice."
        : "We couldn't reach the store. Check your connection and press Pay Now again — you won't be charged twice.";
      setFormError(netMsg);
      toast.error(netMsg, { duration: TOAST_DURATION.error });
      reEnable();
      return;
    } finally {
      window.clearTimeout(timeout);
    }

    if (res.ok && body && typeof body.checkoutUrl === "string") {
      // F-2400: do NOT clear the attempt key here. If the customer presses Back from Stripe and pays again, the SAME key
      // must go to the server so it returns the existing session instead of creating a second pending order.
      // The key is cleared on /checkout/success.
      // Leave the button disabled + spinning: we are navigating away.
      window.location.assign(body.checkoutUrl);
      return;
    }

    const error = typeof body?.error === "string" ? body.error : "internal_error";
    const message = typeof body?.message === "string" ? body.message : "Something went wrong. Please try again.";
    if (error === "insufficient_stock" && Array.isArray(body?.items)) {
      const map: Record<string, StockConflictItem> = {};
      for (const item of body.items as StockConflictItem[]) map[item.productId] = item;
      setConflicts(map);
      setLines((ls) => ls.map((l) => (map[l.productId] ? { ...l, stock: map[l.productId].available } : l)));
      summaryRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      summaryRef.current?.focus({ preventScroll: true });
    } else if (error === "applicator_credential_required") {
      setLicenseError(message);
      document.getElementById("applicator-license")?.focus();
    } else if (error === "validation_error" && body?.fieldErrors && typeof body.fieldErrors === "object" && (body.fieldErrors as Record<string, unknown>).customerTaxId) {
      setFormError("Check the tax ID. Use letters, digits, spaces and . - / only.");
      document.getElementById("ship-taxId")?.focus();
    } else if (error === "validation_error" && body?.fieldErrors && typeof body.fieldErrors === "object") {
      // Module 14.2: shared mapping (server sends string[] per field; the form shows the first message).
      const mapped = mapApiErrorToFields(body).fields;
      const flat: Record<string, string> = {};
      for (const [k, v] of Object.entries(mapped)) flat[k.split(".").pop() as string] = v;
      setFieldErrors(flat as ShippingFieldErrors);
      setFormError(message);
    } else if (error === "discount_invalid") {
      setDiscount({ kind: "idle", error: message });
      if (appliedCode) setDiscountInput(appliedCode);
      setFormError(`${message}. Remove the code or try another to continue.`);
    } else if (error === "below_minimum_order") {
      setFormError(message);
    } else if (error === "stripe_not_ready" || error === "demo_live_mode_blocked") {
      // The gate closed (or was closed all along): a calm state with contact options, never a red error or a toast.
      setPaused(true);
      window.scrollTo({ top: 0, behavior: "smooth" });
      reEnable();
      return;
    } else if (error === "unauthorized") {
      toast.info("Your session expired. Sign in again to finish checking out — your cart is saved.", { duration: TOAST_DURATION.info });
      window.location.assign("/login?returnTo=/checkout");
      return;
    } else if (error === "invalid_origin") {
      setFormError("Your request was blocked for security reasons. Refresh the page and try again.");
    } else {
      setFormError(message);
    }
    toast.error(error === "insufficient_stock" ? "Some items are low on stock — update your order summary to continue." : message, { duration: TOAST_DURATION.error });
    reEnable();
  };

  if (lines.length === 0 && bundles.length === 0) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-4 rounded-xl border bg-card p-8 text-center shadow-sm">
        <ShoppingCart className="size-10 text-muted-foreground" aria-hidden="true" />
        <h1 className="text-xl font-semibold">Your cart is empty</h1>
        <p className="text-sm text-muted-foreground">Add a product to your cart, then come back here to check out.</p>
        <Link
          href="/products"
          className={`inline-flex min-h-11 items-center rounded-lg bg-[color:var(--primary)] px-5 text-sm font-semibold text-primary-foreground hover:opacity-90 ${FOCUS_RING}`}
        >
          Browse products
        </Link>
      </div>
    );
  }

  const setField = (name: ShippingAddressField, value: string) => {
    setAddress((a) => ({ ...a, [name]: value }));
    if (fieldErrors[name]) setFieldErrors((f) => ({ ...f, [name]: undefined }));
  };

  return (
    <>
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 lg:gap-8">
      {/* Summary first in the DOM => ABOVE the form below lg; lg:order-last => right column. */}
      <aside className="lg:order-last lg:col-span-1">
        <div className="lg:sticky lg:top-24">
          <CheckoutSummary
            ref={summaryRef}
            lines={lines}
            bundles={bundles}
            currency={currency}
            conflicts={conflicts}
            busyLineId={busyLineId}
            locked={submitting}
            onAdjust={adjustLine}
            onRemove={removeLine}
            discount={discount}
            discountInput={discountInput}
            onDiscountInput={(v) => {
              setDiscountInput(v);
              if (discount.kind === "idle" && discount.error) setDiscount({ kind: "idle", error: null });
            }}
            onApplyDiscount={applyDiscount}
            onRemoveDiscount={removeDiscount}
          />
        </div>
      </aside>

      <form onSubmit={submit} noValidate className="flex flex-col gap-6 lg:col-span-2" aria-describedby={formError ? "checkout-form-error" : undefined}>
        {!emailVerified && (
          <p role="alert" data-testid="email-unverified" className="rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
            Please verify your email address before checking out. Check your inbox for the verification link, then reload this page. Your cart is saved.
          </p>
        )}
        <PriceChangeNotice notices={priceNotices} />
        {paused && (payments?.isDemo ? <DemoStoreNotice storeName={payments.storeName ?? storeName} /> : <PaymentsPausedNotice storeName={payments?.storeName ?? storeName} support={payments?.support ?? NO_SUPPORT} nearbyHelp={payments?.nearbyHelp ?? false} />)}
        {showCancelled && !paused && (
          <p role="status" className="flex items-start justify-between gap-3 rounded-lg border bg-muted/50 px-4 py-3 text-sm">
            <span>Payment was not completed and you have not been charged. Your cart is saved. Press Pay Now when you are ready.</span>
            <button type="button" onClick={() => setShowCancelled(false)} className={`-my-1 min-h-11 shrink-0 rounded-md px-2 text-sm font-medium underline underline-offset-4 ${FOCUS_RING}`}>
              Dismiss
            </button>
          </p>
        )}
        {removedProductNames.length > 0 && (
          <p role="status" className="rounded-lg border bg-muted/50 px-4 py-3 text-sm">
            {removedProductNames.join(", ")} {removedProductNames.length === 1 ? "is" : "are"} no longer available and{" "}
            {removedProductNames.length === 1 ? "was" : "were"} removed from your cart.
          </p>
        )}

        <section aria-labelledby="shipping-heading" className="page-rise rounded-3xl border bg-card p-5 text-card-foreground shadow-sm sm:p-7">
          <div className="flex items-center gap-3.5">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary-ink ring-1 ring-primary/20" aria-hidden="true"><Truck className="size-5" /></span>
            <div>
              <h2 id="shipping-heading" className="text-lg font-bold tracking-tight">
                Shipping details
              </h2>
              <p className="text-sm text-muted-foreground">Where should we deliver your order?</p>
            </div>
          </div>
          {savedAddresses.length > 0 && (
            <fieldset className="mt-5" disabled={submitting}>
              <legend className="text-sm font-medium">Deliver to</legend>
              <div className="mt-2 grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Saved addresses">
                {savedAddresses.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    role="radio"
                    aria-checked={selectedId === a.id}
                    onClick={() => {
                      setSelectedId(a.id);
                      setAddress({ fullName: a.fullName, phone: a.phone, line1: a.line1, line2: a.line2, city: a.city, region: a.region, postalCode: a.postalCode, country: a.country });
                      setFieldErrors({});
                    }}
                    className={`min-h-11 rounded-2xl border p-3.5 text-left text-sm transition-[background-color,border-color,box-shadow,translate] duration-200 active:scale-[0.99] ${selectedId === a.id ? "border-primary bg-primary/5 shadow-sm ring-2 ring-primary/30" : "hover:-translate-y-0.5 hover:bg-muted/60 hover:shadow-sm"} ${FOCUS_RING}`}
                  >
                    <span className="block font-semibold">{a.label || a.fullName}{a.isDefault ? " (default)" : ""}</span>
                    <span className="mt-0.5 block text-muted-foreground">{[a.line1, a.city, a.country].filter(Boolean).join(", ")}</span>
                  </button>
                ))}
                <button
                  type="button"
                  role="radio"
                  aria-checked={selectedId === "new"}
                  onClick={() => {
                    setSelectedId("new");
                    setAddress({ ...EMPTY_SHIPPING_ADDRESS, fullName: initialAddress.fullName });
                    setFieldErrors({});
                  }}
                  className={`min-h-11 rounded-2xl border border-dashed p-3.5 text-left text-sm transition-[background-color,border-color,box-shadow,translate] duration-200 active:scale-[0.99] ${selectedId === "new" ? "border-primary bg-primary/5 shadow-sm ring-2 ring-primary/30" : "hover:-translate-y-0.5 hover:bg-muted/60 hover:shadow-sm"} ${FOCUS_RING}`}
                >
                  <span className="block font-semibold">Use a different address</span>
                  <span className="mt-0.5 block text-muted-foreground">Type it in below</span>
                </button>
              </div>
            </fieldset>
          )}
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <datalist id="ship-country-options">{countryNames().map((n) => <option key={n} value={n} />)}</datalist>
            {ADDRESS_FIELDS.map((f) => {
              const err = fieldErrors[f.name];
              return (
                <div key={f.name} className={f.span === 2 ? "sm:col-span-2" : undefined}>
                  <label htmlFor={`ship-${f.name}`} className="text-sm font-medium">
                    {f.label}
                    {f.optional && <span className="font-normal text-muted-foreground"> (optional)</span>}
                  </label>
                  <input
                    id={`ship-${f.name}`}
                    name={f.name}
                    type={f.type ?? "text"}
                    inputMode={f.inputMode}
                    autoComplete={`shipping ${f.autoComplete}`}
                    list={f.name === "country" ? "ship-country-options" : undefined}
                    value={address[f.name] ?? ""}
                    onChange={(e) => setField(f.name, e.target.value)}
                    required={!f.optional}
                    disabled={submitting}
                    aria-invalid={err ? true : undefined}
                    aria-describedby={err ? `ship-${f.name}-error` : undefined}
                    className={`mt-1.5 ${INPUT_CLASS}`}
                  />
                  {err && (
                    <p id={`ship-${f.name}-error`} className="mt-1 text-sm text-destructive">
                      {err}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
          <div className="mt-2">
            <button
              type="button"
              disabled={submitting || locating}
              onClick={() => {
                if (!navigator.geolocation) { toast.error("Your browser cannot share a location. Type the pin or describe the place above."); return; }
                setLocating(true);
                navigator.geolocation.getCurrentPosition(
                  (p) => { setField("gpsPin", formatGpsPin(p.coords.latitude, p.coords.longitude)); setLocating(false); },
                  () => { setLocating(false); toast.error("Could not get your location. You can skip this or type the pin."); },
                  { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 }
                );
              }}
              className={`min-h-11 rounded-lg border border-input px-3 text-sm font-medium hover:bg-muted/40 disabled:opacity-50 ${FOCUS_RING}`}
            >
              {locating ? "Finding your location..." : "Use my current location for the GPS pin"}
            </button>
            <p className="mt-1 text-xs text-muted-foreground">Optional. Helps the courier find a farm without a street address. Shared only with your order.</p>
          </div>
          {selectedId === "new" && savedAddresses.length < MAX_ADDRESSES && (
            <label htmlFor="save-address" className="mt-4 flex min-h-11 cursor-pointer items-center gap-3 text-sm">
              <input id="save-address" type="checkbox" checked={saveAddress} onChange={(e) => setSaveAddress(e.target.checked)} disabled={submitting} className="size-5 accent-[color:var(--primary)]" />
              Save this address for next time
            </label>
          )}
          <div className="mt-4">
            <label htmlFor="ship-taxId" className="text-sm font-medium">
              Tax ID / GST number<span className="font-normal text-muted-foreground"> (optional, printed on your invoice)</span>
            </label>
            <input id="ship-taxId" name="taxId" value={taxId} onChange={(e) => setTaxId(e.target.value)} maxLength={40} autoComplete="off" disabled={submitting} className={`mt-1.5 ${INPUT_CLASS}`} />
          </div>
        </section>

        {lines.some((l) => l.dangerousGoods) && (
          <section aria-labelledby="hazard-heading" className="rounded-xl border bg-card p-4 text-card-foreground shadow-sm sm:p-6">
            <h2 id="hazard-heading" className="text-base font-semibold">Dangerous goods</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {lines.filter((l) => l.dangerousGoods).map((l) => l.name).join(", ")} {lines.filter((l) => l.dangerousGoods).length === 1 ? "is" : "are"} classed as dangerous goods. The store ships these only with carriers permitted to carry hazardous goods, so delivery may take longer or the store may contact you about delivery options.
            </p>
          </section>
        )}

        {needsLicense && (
          <section aria-labelledby="license-heading" className="rounded-xl border bg-card p-4 text-card-foreground shadow-sm sm:p-6">
            <div className="flex items-start gap-3">
              <ShieldAlert className="mt-0.5 size-5 shrink-0 text-warning-ink" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <h2 id="license-heading" className="text-base font-semibold">
                  Applicator license
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  This product requires a valid applicator license to purchase, per regulatory requirements. Enter the
                  reference number shown on your license — the store keeps it on record with this order.
                </p>
                <ul className="mt-2 text-sm text-muted-foreground">
                  {lines
                    .filter((l) => l.requiresApplicatorCredential)
                    .map((l) => (
                      <li key={l.productId} className="flex items-center gap-1.5">
                        <BadgeCheck className="size-3.5 shrink-0" aria-hidden="true" />
                        {l.name}
                      </li>
                    ))}
                  {bundleRestrictedNames.map((n) => (
                    <li key={`bundle-${n}`} className="flex items-center gap-1.5">
                      <BadgeCheck className="size-3.5 shrink-0" aria-hidden="true" />
                      {n} (in a bundle)
                    </li>
                  ))}
                </ul>
                <label htmlFor="applicator-license" className="mt-4 block text-sm font-medium">
                  License reference number
                </label>
                <input
                  id="applicator-license"
                  value={license}
                  onChange={(e) => {
                    setLicense(e.target.value);
                    if (licenseError) setLicenseError(null);
                  }}
                  maxLength={APPLICATOR_LICENSE_MAX_LENGTH}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="e.g. APL-2024-88213"
                  required
                  disabled={submitting}
                  aria-invalid={licenseError ? true : undefined}
                  aria-describedby={licenseError ? "applicator-license-error" : undefined}
                  className={`mt-1.5 ${INPUT_CLASS}`}
                />
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="applicator-issuer" className="block text-sm font-medium">Issued by (optional)</label>
                    <input id="applicator-issuer" value={licenceIssuer} onChange={(e) => setLicenceIssuer(e.target.value)} maxLength={80} autoComplete="off" disabled={submitting} className={`mt-1.5 ${INPUT_CLASS}`} />
                  </div>
                  <div>
                    <label htmlFor="applicator-expiry" className="block text-sm font-medium">Expiry date (optional)</label>
                    <input id="applicator-expiry" type="date" value={licenceExpiry} onChange={(e) => setLicenceExpiry(e.target.value)} disabled={submitting} className={`mt-1.5 ${INPUT_CLASS}`} />
                  </div>
                </div>
                {licenseError && (
                  <p id="applicator-license-error" role="alert" className="mt-1 text-sm text-destructive">
                    {licenseError}
                  </p>
                )}
              </div>
            </div>
          </section>
        )}

        <div className="flex flex-col gap-3">
          {formError && (
            <p id="checkout-form-error" role="alert" className="flex items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              {formError}
            </p>
          )}
          <button
            ref={payButtonRef}
            type="submit"
            disabled={payDisabled}
            aria-describedby={blockedReason ? "pay-blocked-reason" : undefined}
            className={`inline-flex min-h-14 w-full items-center justify-center gap-2.5 rounded-2xl bg-[color:var(--primary)] px-6 text-base font-bold text-primary-foreground shadow-lg shadow-primary/25 transition-[transform,box-shadow,opacity] duration-300 hover:shadow-xl hover:shadow-primary/30 active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none motion-reduce:transition-none ${FOCUS_RING}`}
          >
            {submitting ? (
              <>
                <Loader2 className="size-5 animate-spin" aria-hidden="true" />
                Setting up secure payment…
              </>
            ) : paused ? (
              payments?.isDemo ? "Payments are off in the demo" : "Online payment unavailable"
            ) : (
              <>
                <Lock className="size-4" aria-hidden="true" />
                Pay Now
              </>
            )}
          </button>
          {blockedReason ? (
            <p id="pay-blocked-reason" className="text-center text-sm text-muted-foreground">
              {blockedReason}
            </p>
          ) : (
            <p className="text-center text-xs text-muted-foreground">
              You&apos;ll confirm payment on the next step. Tax is calculated there.
            </p>
          )}
          {!paused && <SecureChips />}
          <p className="text-center text-xs text-muted-foreground" data-testid="checkout-shipping-separate">Shipping and delivery are arranged and charged separately by the seller; they are not included in this total.</p>
          {(policies?.deliveryLeadTime || policies?.shippingPolicy) && (
            <div className="rounded-xl border bg-card px-4 py-3 text-sm" data-testid="checkout-shipping-info">
              {policies.deliveryLeadTime && (
                <p>
                  <span className="font-semibold">Delivery:</span> {policies.deliveryLeadTime}
                </p>
              )}
              {policies.shippingPolicy && (
                <details className="mt-1">
                  <summary className={`min-h-11 cursor-pointer py-2.5 font-medium text-primary-ink underline-offset-4 hover:underline ${FOCUS_RING}`}>Shipping policy</summary>
                  <p className="whitespace-pre-line pb-2 text-muted-foreground">{policies.shippingPolicy}</p>
                </details>
              )}
            </div>
          )}
          {!paused && <PaymentTrustCues storeName={payments?.storeName ?? storeName} support={payments?.support ?? NO_SUPPORT} legalBaseUrl={legalBaseUrl} hasReturnsPolicy={policies?.hasReturnsPolicy} />}
          {/* Module 15.6: Stripe expects terms, privacy and who handles refunds to be visible at checkout. */}
          <p className="text-center text-xs text-muted-foreground" data-testid="checkout-policy-notice">
            By paying you agree to the{" "}
            <a href={`${legalBaseUrl ?? ""}/terms`} className={`underline underline-offset-4 ${FOCUS_RING}`}>Terms of Service</a>{" "}and{" "}
            <a href={`${legalBaseUrl ?? ""}/privacy`} className={`underline underline-offset-4 ${FOCUS_RING}`}>Privacy Policy</a>.{" "}
            {storeName} is the seller and handles returns and refunds; payments are processed securely by Stripe.
          </p>
        </div>
      </form>
    </div>
    <PayingOverlay open={paying} />
    {/* Phones: the total and the pay button stay in reach while scrolling the long form. */}
    <div className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/90 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 shadow-[0_-12px_30px_-18px_rgb(15_23_42/0.35)] backdrop-blur-md lg:hidden">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 pr-14">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">Estimated total</p>
          <p className="text-xl font-extrabold leading-tight tabular-nums">{fmtMoney(Math.max(0, clientNet))}</p>
        </div>
        <button
          type="button"
          disabled={payDisabled}
          onClick={() => payButtonRef.current?.click()}
          className={`inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-2xl bg-[color:var(--primary)] px-6 text-sm font-bold text-primary-foreground shadow-lg shadow-primary/25 transition-[transform,opacity] duration-300 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
        >
          {submitting ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Lock className="size-4" aria-hidden="true" />}
          {submitting ? "Please wait" : paused ? (payments?.isDemo ? "Payments off" : "Unavailable") : "Pay Now"}
        </button>
      </div>
    </div>
    </>
  );
}
