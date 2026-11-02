"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, Loader2, Minus, Plus, Search, TriangleAlert, UserPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { ORDER_NOTE_MAX_LENGTH, ORDER_NOTE_COUNTER_THRESHOLD } from "@/lib/orders/notes";

// Module 6.5 (SRS 3.5.1d) — SRS 0.3a's ManualOrderForm. Creates a normal `pending` order through
// POST /api/dashboard/orders; it never bypasses the state machine. The stock warning here is a
// courtesy only — the real decrement happens in transitionOrderStatus at payment confirmation,
// and proceeding past the warning intentionally lets that confirmation land on oversold.

interface CustomerOption {
  id: string;
  name: string;
  email: string;
}

interface ProductOption {
  id: string;
  name: string;
  sku: string | null;
  price: number;
  currency: string;
  stock: number;
  image: string | null;
  requiresApplicatorCredential: boolean;
}

interface LineItem {
  product: ProductOption;
  quantity: string;
}

const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

function formatMoney(amount: number, currency: string) {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

// Network failures (fetch TypeError) show the specific fallback, never "Failed to fetch".
const errorMessage = apiErrorMessage;

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return debounced;
}

function FormSection({ step, title, children }: { step: number; title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-lg border bg-card p-4 sm:p-5">
      <h2 className="flex items-center gap-2 text-base font-semibold">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
          {step}
        </span>
        {title}
      </h2>
      {children}
    </section>
  );
}

// ---- Customer combobox --------------------------------------------------------------------
function CustomerPicker({
  selected,
  onSelect,
  creating,
  onCreatingChange,
  newCustomer,
  onNewCustomerChange,
}: {
  selected: CustomerOption | null;
  onSelect: (c: CustomerOption | null) => void;
  creating: boolean;
  onCreatingChange: (v: boolean) => void;
  newCustomer: { name: string; email: string };
  onNewCustomerChange: (v: { name: string; email: string }) => void;
}) {
  const listId = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<CustomerOption[]>([]);
  const [searching, setSearching] = useState(false);
  const [active, setActive] = useState(0);
  const debouncedQuery = useDebounced(query.trim(), 250);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const run = async () => {
      setSearching(true);
      try {
        const res = await fetch(`/api/dashboard/orders/lookup?type=customers&q=${encodeURIComponent(debouncedQuery)}`);
        const body = await res.json().catch(() => null);
        if (!cancelled && res.ok) {
          setResults(body.customers ?? []);
          setActive(0);
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [debouncedQuery, open]);

  // Option list = matching customers + the trailing "+ Create new customer" option.
  const optionCount = results.length + 1;

  function choose(index: number) {
    if (index === results.length) {
      onCreatingChange(true);
      onNewCustomerChange({ name: query.includes("@") ? "" : query.trim(), email: query.includes("@") ? query.trim() : "" });
    } else {
      onSelect(results[index]);
    }
    setOpen(false);
    setQuery("");
  }

  if (selected) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-md border bg-muted/30 px-3 py-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{selected.name}</p>
          <p className="truncate text-xs text-muted-foreground">{selected.email}</p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => onSelect(null)} className={FOCUS_RING}>
          Change
        </Button>
      </div>
    );
  }

  if (creating) {
    return (
      <div className="flex flex-col gap-3 rounded-md border border-dashed p-3">
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium">New customer</p>
          <Button variant="ghost" size="sm" onClick={() => onCreatingChange(false)} className={FOCUS_RING}>
            Search existing instead
          </Button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="new-customer-name">Full name</Label>
            <Input
              id="new-customer-name"
              value={newCustomer.name}
              onChange={(e) => onNewCustomerChange({ ...newCustomer, name: e.target.value })}
              autoComplete="off"
              className={FOCUS_RING}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="new-customer-email">Email</Label>
            <Input
              id="new-customer-email"
              type="email"
              value={newCustomer.email}
              onChange={(e) => onNewCustomerChange({ ...newCustomer, email: e.target.value })}
              autoComplete="off"
              className={FOCUS_RING}
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative">
      <Label htmlFor="customer-search" className="sr-only">
        Search customers
      </Label>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <Input
        id="customer-search"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open ? `${listId}-opt-${active}` : undefined}
        placeholder="Search by name or email…"
        value={query}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setActive((a) => (a + 1) % optionCount);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => (a - 1 + optionCount) % optionCount);
          } else if (e.key === "Enter" && open) {
            e.preventDefault();
            choose(active);
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
        className={cn("pl-9", FOCUS_RING)}
        autoComplete="off"
      />
      {open && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-md border bg-popover p-1 shadow-md"
        >
          {searching && results.length === 0 && (
            <li className="px-3 py-2 text-sm text-muted-foreground" aria-hidden="true">
              Searching…
            </li>
          )}
          {!searching && results.length === 0 && debouncedQuery && (
            <li className="px-3 py-2 text-sm text-muted-foreground" aria-hidden="true">
              No customers match “{debouncedQuery}”
            </li>
          )}
          {results.map((c, i) => (
            <li
              key={c.id}
              id={`${listId}-opt-${i}`}
              role="option"
              aria-selected={active === i}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(i);
              }}
              onMouseEnter={() => setActive(i)}
              className={cn("cursor-pointer rounded-sm px-3 py-2", active === i && "bg-muted")}
            >
              <p className="text-sm font-medium">{c.name}</p>
              <p className="text-xs text-muted-foreground">{c.email}</p>
            </li>
          ))}
          <li
            id={`${listId}-opt-${results.length}`}
            role="option"
            aria-selected={active === results.length}
            onMouseDown={(e) => {
              e.preventDefault();
              choose(results.length);
            }}
            onMouseEnter={() => setActive(results.length)}
            className={cn(
              "flex cursor-pointer items-center gap-2 rounded-sm border-t px-3 py-2 text-sm font-medium text-primary",
              active === results.length && "bg-muted"
            )}
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" /> Create new customer
          </li>
        </ul>
      )}
    </div>
  );
}

// ---- Product search -----------------------------------------------------------------------
function ProductAdder({ onAdd, excludeIds }: { onAdd: (p: ProductOption) => void; excludeIds: Set<string> }) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const [results, setResults] = useState<ProductOption[]>([]);
  const [loading, setLoading] = useState(true);
  const debouncedQuery = useDebounced(query.trim(), 250);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/dashboard/orders/lookup?type=products&q=${encodeURIComponent(debouncedQuery)}`);
        const body = await res.json().catch(() => null);
        if (!cancelled && res.ok) setResults(body.products ?? []);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [debouncedQuery]);

  const visible = results.filter((p) => !excludeIds.has(p.id));
  // Treat the debounce window as loading too: otherwise, right after the box is cleared, the
  // empty-state still reads "No active products match <old term>" for ~250ms.
  const pending = loading || query.trim() !== debouncedQuery;

  return (
    <div className="flex flex-col gap-2">
      <div className="relative">
        <Label htmlFor="product-search" className="sr-only">
          Search products
        </Label>
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          id="product-search"
          ref={inputRef}
          placeholder="Search products by name or SKU…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className={cn("pl-9", FOCUS_RING)}
          autoComplete="off"
        />
      </div>
      {/* Dimmed while a new search is in flight so the previous query's results never read as the
          answer to the text now in the box. */}
      <ul
        className={cn("flex max-h-56 flex-col divide-y overflow-auto rounded-md border transition-opacity", pending && visible.length > 0 && "opacity-50")}
        aria-label="Products"
        aria-busy={pending}
      >
        {pending && visible.length === 0 ? (
          <li className="flex items-center gap-2 px-3 py-3 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading products…
          </li>
        ) : visible.length === 0 ? (
          <li className="px-3 py-3 text-sm text-muted-foreground">
            {debouncedQuery ? `No active products match “${debouncedQuery}”` : "No more products to add"}
          </li>
        ) : (
          visible.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <div className="flex min-w-0 items-center gap-3">
                {p.image ? (
                  // eslint-disable-next-line @next/next/no-img-element -- remote Cloudinary origin
                  <img src={p.image} alt="" className="h-8 w-8 shrink-0 rounded object-cover" />
                ) : (
                  <div className="h-8 w-8 shrink-0 rounded bg-muted" aria-hidden="true" />
                )}
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{p.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatMoney(p.price, p.currency)} · {p.stock} in stock
                  </p>
                </div>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  // Rapid phone-in entry: clear the search and return focus to it, ready for the
                  // next product, instead of leaving the previous term (and its results) behind.
                  onAdd(p);
                  setQuery("");
                  inputRef.current?.focus();
                }}
                className={FOCUS_RING}
                aria-label={`Add ${p.name}`}
              >
                <Plus className="h-4 w-4" aria-hidden="true" /> Add
              </Button>
            </li>
          ))
        )}
      </ul>
    </div>
  );
}

// ---- The form -----------------------------------------------------------------------------
export function ManualOrderForm() {
  const router = useRouter();
  const [customer, setCustomer] = useState<CustomerOption | null>(null);
  const [creatingCustomer, setCreatingCustomer] = useState(false);
  const [newCustomer, setNewCustomer] = useState({ name: "", email: "" });
  const [lines, setLines] = useState<LineItem[]>([]);
  const [address, setAddress] = useState({ line1: "", line2: "", city: "", region: "", postalCode: "", country: "", phone: "" });
  const [applicatorRef, setApplicatorRef] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"payment_link" | "off_platform">("payment_link");
  const [paymentNote, setPaymentNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const paymentNoteRef = useRef<HTMLTextAreaElement>(null);

  const currency = lines[0]?.product.currency ?? "USD";
  const subtotal = useMemo(
    () => lines.reduce((sum, l) => sum + l.product.price * (Number.parseInt(l.quantity, 10) || 0), 0),
    [lines]
  );
  const needsApplicator = lines.some((l) => l.product.requiresApplicatorCredential);
  const lineIds = useMemo(() => new Set(lines.map((l) => l.product.id)), [lines]);

  // Validation — mirrors the server's manualOrderSchema (the server is the real gate).
  const errors: Record<string, string> = {};
  if (!customer && !creatingCustomer) errors.customer = "Select a customer or create a new one.";
  if (creatingCustomer && !newCustomer.name.trim()) errors.customerName = "Enter the customer's name.";
  if (creatingCustomer && !/^\S+@\S+\.\S+$/.test(newCustomer.email.trim())) errors.customerEmail = "Enter a valid email.";
  if (lines.length === 0) errors.items = "Add at least one product.";
  if (lines.some((l) => !/^\d+$/.test(l.quantity) || Number(l.quantity) < 1)) errors.items = "Every quantity must be a whole number of 1 or more.";
  if (!address.line1.trim()) errors.line1 = "Required.";
  if (!address.city.trim()) errors.city = "Required.";
  if (!address.country.trim()) errors.country = "Required.";
  if (needsApplicator && !applicatorRef.trim()) errors.applicator = "Required for restricted-use products.";
  if (paymentMethod === "off_platform" && !paymentNote.trim()) errors.paymentNote = "Describe how this order was paid.";
  if (paymentNote.length > ORDER_NOTE_MAX_LENGTH) errors.paymentNote = `Keep the note under ${ORDER_NOTE_MAX_LENGTH} characters.`;
  const isValid = Object.keys(errors).length === 0;
  const show = (key: string) => (attempted ? errors[key] : undefined);

  function addProduct(p: ProductOption) {
    if (lines.length > 0 && p.currency !== currency) {
      toast.error(`All products in one order must be priced in ${currency}.`);
      return;
    }
    setLines((ls) => [...ls, { product: p, quantity: "1" }]);
  }

  function setQty(productId: string, quantity: string) {
    setLines((ls) => ls.map((l) => (l.product.id === productId ? { ...l, quantity } : l)));
  }

  async function submit() {
    setAttempted(true);
    if (!isValid) {
      if (errors.paymentNote) paymentNoteRef.current?.focus();
      toast.error("Please fix the highlighted fields.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/dashboard/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer: customer
            ? { mode: "existing", customerId: customer.id }
            : { mode: "new", name: newCustomer.name.trim(), email: newCustomer.email.trim() },
          items: lines.map((l) => ({ productId: l.product.id, quantity: Number(l.quantity) })),
          shippingAddress: address,
          applicatorCredentialRef: applicatorRef.trim(),
          paymentMethod,
          paymentNote: paymentMethod === "off_platform" ? paymentNote.trim() : "",
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      if (body.status === "payment_confirmed_oversold") {
        toast.warning("Order created, but stock ran out at confirmation — it's flagged as oversold for review.");
      } else if (body.paymentLinkPending) {
        toast.success("Order created as pending. Online payment links will be sent once Stripe payments are connected.");
      } else {
        toast.success("Order created and marked as paid.");
      }
      router.push(`/dashboard/orders/${body.orderId}`);
    } catch (err) {
      toast.error(errorMessage(err, "Could not create the order — check your connection and try again."));
      setSubmitting(false);
    }
  }

  const fieldError = (key: string) =>
    show(key) ? (
      <p className="text-xs text-destructive" role="alert">
        {show(key)}
      </p>
    ) : null;

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link
          href="/dashboard/orders"
          className={cn("inline-flex w-fit items-center gap-1 rounded-sm text-sm text-muted-foreground hover:text-foreground", FOCUS_RING)}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Orders
        </Link>
        <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">New manual order</h1>
        <p className="text-sm text-muted-foreground">For phone or in-person orders placed on a customer&apos;s behalf.</p>
      </div>

      <div className="grid min-w-0 gap-6 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-6 lg:col-span-2">
          <FormSection step={1} title="Customer">
            <CustomerPicker
              selected={customer}
              onSelect={(c) => {
                setCustomer(c);
                if (c) setCreatingCustomer(false);
              }}
              creating={creatingCustomer}
              onCreatingChange={setCreatingCustomer}
              newCustomer={newCustomer}
              onNewCustomerChange={setNewCustomer}
            />
            {fieldError("customer")}
            {fieldError("customerName")}
            {fieldError("customerEmail")}
          </FormSection>

          <FormSection step={2} title="Products">
            {lines.length > 0 && (
              <ul className="flex flex-col divide-y rounded-md border" aria-label="Order line items">
                {lines.map((l) => {
                  const qty = Number.parseInt(l.quantity, 10) || 0;
                  const exceeds = qty > l.product.stock;
                  return (
                    <li key={l.product.id} className="flex flex-col gap-2 px-3 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
                        {/* Full-width name row on phones (the controls wrap below it); inline on sm+.
                            Without this the name was squeezed to "A.." at 390px. */}
                        <div className="w-full min-w-0 sm:w-auto sm:flex-1">
                          <p className="truncate text-sm font-medium">{l.product.name}</p>
                          <p className="text-xs text-muted-foreground">{formatMoney(l.product.price, l.product.currency)} each</p>
                        </div>
                        <div className="flex items-center gap-1">
                          <Button
                            size="icon-sm"
                            variant="outline"
                            aria-label={`Decrease quantity of ${l.product.name}`}
                            onClick={() => setQty(l.product.id, String(Math.max(1, qty - 1)))}
                            className={FOCUS_RING}
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </Button>
                          <Label htmlFor={`qty-${l.product.id}`} className="sr-only">
                            Quantity of {l.product.name}
                          </Label>
                          <Input
                            id={`qty-${l.product.id}`}
                            type="number"
                            inputMode="numeric"
                            min={1}
                            step={1}
                            value={l.quantity}
                            onChange={(e) => setQty(l.product.id, e.target.value)}
                            aria-invalid={exceeds || undefined}
                            className={cn("w-20 text-center font-mono", FOCUS_RING)}
                          />
                          <Button
                            size="icon-sm"
                            variant="outline"
                            aria-label={`Increase quantity of ${l.product.name}`}
                            onClick={() => setQty(l.product.id, String(qty + 1))}
                            className={FOCUS_RING}
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                        <span className="ml-auto text-right font-mono text-sm sm:ml-0 sm:w-24">{formatMoney(l.product.price * qty, l.product.currency)}</span>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`Remove ${l.product.name}`}
                          onClick={() => setLines((ls) => ls.filter((x) => x.product.id !== l.product.id))}
                          className={FOCUS_RING}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                      {exceeds && (
                        <p className="flex items-center gap-1.5 text-xs text-warning" role="status">
                          <TriangleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          Only {l.product.stock} in stock. You can still place the order, but it will be flagged as
                          oversold when payment is confirmed.
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <ProductAdder onAdd={addProduct} excludeIds={lineIds} />
            {fieldError("items")}
          </FormSection>

          <FormSection step={3} title="Shipping address">
            <div className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  ["line1", "Address line 1", "sm:col-span-2"],
                  ["line2", "Address line 2 (optional)", "sm:col-span-2"],
                  ["city", "City", ""],
                  ["region", "State / region (optional)", ""],
                  ["postalCode", "Postal code (optional)", ""],
                  ["country", "Country", ""],
                  ["phone", "Phone (optional)", "sm:col-span-2"],
                ] as const
              ).map(([key, label, span]) => (
                <div key={key} className={cn("flex flex-col gap-1.5", span)}>
                  <Label htmlFor={`addr-${key}`}>{label}</Label>
                  <Input
                    id={`addr-${key}`}
                    value={address[key]}
                    onChange={(e) => setAddress((a) => ({ ...a, [key]: e.target.value }))}
                    aria-invalid={show(key) ? true : undefined}
                    className={FOCUS_RING}
                  />
                  {fieldError(key)}
                </div>
              ))}
            </div>
            {needsApplicator && (
              <div className="flex flex-col gap-1.5 border-t pt-4">
                <Label htmlFor="applicator-ref">Applicator license reference</Label>
                <p className="text-xs text-muted-foreground">Required because this order includes a restricted-use product.</p>
                <Input
                  id="applicator-ref"
                  value={applicatorRef}
                  onChange={(e) => setApplicatorRef(e.target.value)}
                  aria-invalid={show("applicator") ? true : undefined}
                  className={cn("font-mono", FOCUS_RING)}
                />
                {fieldError("applicator")}
              </div>
            )}
          </FormSection>

          <FormSection step={4} title="Payment">
            <fieldset className="flex flex-col gap-2">
              <legend className="sr-only">Payment method</legend>
              {(
                [
                  ["payment_link", "Send payment link", "The order stays pending until the customer pays online."],
                  ["off_platform", "Mark as paid (off-platform)", "Cash, bank transfer or another arrangement outside the store."],
                ] as const
              ).map(([value, label, hint]) => (
                <label
                  key={value}
                  className={cn(
                    "flex cursor-pointer items-start gap-3 rounded-md border p-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2",
                    paymentMethod === value ? "border-primary bg-primary/5" : "hover:bg-muted/40"
                  )}
                >
                  <input
                    type="radio"
                    name="payment-method"
                    value={value}
                    checked={paymentMethod === value}
                    onChange={() => setPaymentMethod(value)}
                    className="mt-1 accent-primary"
                  />
                  <span className="flex flex-col">
                    <span className="text-sm font-medium">{label}</span>
                    <span className="text-xs text-muted-foreground">{hint}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            {paymentMethod === "payment_link" && (
              <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
                Online payment links aren&apos;t available yet — they&apos;ll be sent automatically once Stripe payments are
                connected for your store. The order will be created as <strong>pending</strong>.
              </p>
            )}
            {paymentMethod === "off_platform" && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="payment-note">
                  Payment note <span className="text-destructive">*</span>
                </Label>
                <Textarea
                  id="payment-note"
                  ref={paymentNoteRef}
                  rows={3}
                  placeholder="Describe how this was paid, e.g. bank transfer reference"
                  value={paymentNote}
                  onChange={(e) => setPaymentNote(e.target.value)}
                  aria-invalid={show("paymentNote") ? true : undefined}
                  aria-required="true"
                  className={FOCUS_RING}
                />
                <div className="flex items-center justify-between">
                  {fieldError("paymentNote") ?? <span />}
                  {paymentNote.length >= ORDER_NOTE_MAX_LENGTH - ORDER_NOTE_COUNTER_THRESHOLD && (
                    <span className={cn("text-xs tabular-nums", paymentNote.length > ORDER_NOTE_MAX_LENGTH ? "text-destructive" : "text-muted-foreground")}>
                      {paymentNote.length}/{ORDER_NOTE_MAX_LENGTH}
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">Saved as the order&apos;s first internal note.</p>
              </div>
            )}
          </FormSection>
        </div>

        <aside className="lg:col-span-1">
          <div className="flex flex-col gap-4 rounded-lg border bg-card p-4 lg:sticky lg:top-6">
            <h2 className="text-base font-semibold">Summary</h2>
            <dl className="flex flex-col gap-1.5 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Items</dt>
                <dd className="font-mono">{lines.reduce((s, l) => s + (Number.parseInt(l.quantity, 10) || 0), 0)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Subtotal</dt>
                <dd className="font-mono">{formatMoney(subtotal, currency)}</dd>
              </div>
              <div className="flex justify-between text-xs text-muted-foreground">
                <dt>Tax</dt>
                <dd>Not applied to manual orders</dd>
              </div>
              <div className="mt-1 flex justify-between border-t pt-2 font-semibold">
                <dt>Total</dt>
                <dd className="font-mono">{formatMoney(subtotal, currency)}</dd>
              </div>
            </dl>
            <Button onClick={() => void submit()} disabled={submitting} className={cn("w-full", FOCUS_RING)}>
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Creating order…
                </>
              ) : paymentMethod === "off_platform" ? (
                "Create paid order"
              ) : (
                "Create pending order"
              )}
            </Button>
          </div>
        </aside>
      </div>
    </div>
  );
}
