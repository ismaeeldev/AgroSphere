"use client";

import { useId, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Calculator, Check, Loader2, ShoppingCart, X } from "lucide-react";
import { toast } from "sonner";
import { Container } from "@/components/shared/Container";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cartToasts, TOAST_DURATION } from "@/lib/toasts";
import { cn } from "@/lib/utils";
import {
  computeRequiredQuantity,
  DOSAGE_UNIT_LABELS,
  DOSAGE_UNIT_SYMBOLS,
  SEVERITY_HINTS,
  SEVERITY_LABELS,
  SEVERITY_LEVELS,
  type SeverityLevel,
} from "@/lib/dosage/shared";
import { formatNumber, MAX_AREA_ACRES, MIN_AREA_ACRES } from "@/lib/dosage/area-param";
import type { CalculatorData } from "@/lib/dosage/storefront";
import { addDoseProductToCartAction } from "./actions";

const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

function FieldError({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="text-xs text-destructive">
      {children}
    </p>
  );
}

export function PrecisionDoseClient({ data, prefillArea }: { data: CalculatorData; prefillArea: number | null }) {
  const router = useRouter();
  const uid = useId();
  const [cropId, setCropId] = useState<string | null>(null);
  const [productId, setProductId] = useState<string | null>(null);
  const [areaText, setAreaText] = useState(prefillArea !== null ? String(prefillArea) : "");
  const [prefilled, setPrefilled] = useState(prefillArea !== null);
  const [severity, setSeverity] = useState<SeverityLevel | null>(null);
  const [pending, startTransition] = useTransition();
  const [justAdded, setJustAdded] = useState(false);

  const { crops, products, severity: multipliers } = data;
  const anyLoadError = crops === null || products === null || multipliers === null;
  const notSetUp = !anyLoadError && (crops.length === 0 || products.length === 0);

  const cropItems = useMemo(() => (crops ?? []).map((c) => ({ value: c.id, label: `${c.icon} ${c.name}` })), [crops]);
  const productItems = useMemo(() => (products ?? []).map((p) => ({ value: p.productId, label: p.productName })), [products]);
  const severityItems = SEVERITY_LEVELS.map((l) => ({ value: l, label: SEVERITY_LABELS[l] }));

  const areaNum = areaText.trim() === "" ? null : Number(areaText);
  const areaValid = areaNum !== null && Number.isFinite(areaNum) && areaNum >= MIN_AREA_ACRES && areaNum <= MAX_AREA_ACRES;
  const areaError =
    areaNum === null
      ? null
      : !Number.isFinite(areaNum) || areaNum < MIN_AREA_ACRES
        ? `Enter an area of at least ${MIN_AREA_ACRES} acres.`
        : areaNum > MAX_AREA_ACRES
          ? "That area is too large."
          : null;

  const crop = crops?.find((c) => c.id === cropId) ?? null;
  const config = products?.find((p) => p.productId === productId) ?? null;

  const result = useMemo(() => {
    if (!crop || !config || !areaValid || !severity || !multipliers || areaNum === null) return null;
    const sevMult = multipliers[severity];
    const qty = computeRequiredQuantity({
      baseDose: config.baseDoseValue,
      areaInAcres: areaNum,
      cropMultiplier: crop.multiplier,
      severityMultiplier: sevMult,
    });
    if (!Number.isFinite(qty) || qty < 0) return null;
    return { qty, sevMult };
  }, [crop, config, areaValid, areaNum, severity, multipliers]);

  function clearPrefill() {
    setAreaText("");
    setPrefilled(false);
  }

  function onAddToCart() {
    if (!config || pending) return;
    startTransition(async () => {
      try {
        const res = await addDoseProductToCartAction(config.productId);
        if (!res.ok) {
          toast.error(res.message, { duration: TOAST_DURATION.error });
          // Stale list (config removed / product archived / out of stock): reload the real one.
          if (res.error === "not_configured" || res.error === "not_available") {
            setProductId(null);
            router.refresh();
          }
          return;
        }
        if (res.capped) {
          toast.info(`${res.item.name}: Max available: ${res.maxAvailable} - your cart has the maximum.`, { duration: TOAST_DURATION.info });
        } else if (res.quantity > 1) {
          toast.info(cartToasts.increaseQuantity.success(res.item.name), { duration: TOAST_DURATION.info });
        } else {
          toast.success(cartToasts.add.success(res.item.name), { duration: TOAST_DURATION.success });
        }
        router.refresh();
        setJustAdded(true);
        setTimeout(() => setJustAdded(false), 2000);
      } catch {
        toast.error("Couldn't add to cart - check your connection and try again.", { duration: TOAST_DURATION.error });
      }
    });
  }

  return (
    <div className="pt-28 pb-20">
      <Container>
        <div className="mx-auto max-w-3xl">
          <div className="page-rise mb-8">
            <h1 className="text-3xl font-bold tracking-tight text-foreground md:text-4xl">Precision Dose Calculator</h1>
            <p className="mt-2 text-muted-foreground">
              Pick your crop and product, enter the area and how severe the problem is, and get a dose worked out from this store&apos;s own guidance.
            </p>
          </div>

          {notSetUp ? (
            <Card className="items-center gap-3 px-6 py-12 text-center">
              <Calculator className="size-8 text-muted-foreground" aria-hidden="true" />
              <h2 className="text-lg font-semibold">This tool isn&apos;t set up yet - check back soon</h2>
              <p className="max-w-md text-sm text-muted-foreground">
                This store hasn&apos;t finished adding dose guidance for its products. In the meantime you can browse what they offer.
              </p>
              <Link
                href="/products"
                className={cn("mt-2 rounded-lg text-sm font-medium text-primary underline-offset-4 hover:underline outline-none", FOCUS_RING)}
              >
                Browse products
              </Link>
            </Card>
          ) : (
            <>
              <div className="flex flex-col gap-4 md:grid md:grid-cols-2 md:items-start">
                {/* 1 Crop */}
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`${uid}-crop`}>1. Crop</Label>
                  <Select value={cropId} onValueChange={(v) => setCropId(v as string)} items={cropItems} disabled={crops === null}>
                    <SelectTrigger id={`${uid}-crop`} className={cn("data-[size=default]:h-11 w-full", FOCUS_RING)}>
                      <SelectValue placeholder="Select a crop" />
                    </SelectTrigger>
                    <SelectContent>
                      {cropItems.map((c) => (
                        <SelectItem key={c.value} value={c.value}>
                          {c.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {crops === null && <FieldError>Couldn&apos;t load crop options - refresh to try again</FieldError>}
                </div>

                {/* 2 Medicine */}
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`${uid}-product`}>2. Medicine / product</Label>
                  <Select value={productId} onValueChange={(v) => setProductId(v as string)} items={productItems} disabled={products === null}>
                    <SelectTrigger id={`${uid}-product`} className={cn("data-[size=default]:h-11 w-full", FOCUS_RING)}>
                      <SelectValue placeholder="Select a product" />
                    </SelectTrigger>
                    <SelectContent>
                      {productItems.map((p) => (
                        <SelectItem key={p.value} value={p.value}>
                          {p.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {products === null && <FieldError>Couldn&apos;t load products - refresh to try again</FieldError>}
                </div>

                {/* 3 Area */}
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`${uid}-area`}>3. Area</Label>
                  <div className="relative">
                    <Input
                      id={`${uid}-area`}
                      type="number"
                      inputMode="decimal"
                      min="0.1"
                      step="0.1"
                      value={areaText}
                      onChange={(e) => {
                        setAreaText(e.target.value);
                        setPrefilled(false);
                      }}
                      placeholder="e.g. 2"
                      aria-invalid={areaError ? true : undefined}
                      aria-describedby={areaError ? `${uid}-area-err` : undefined}
                      className={cn("h-11 pr-16", FOCUS_RING, areaError && "border-destructive")}
                    />
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">acres</span>
                  </div>
                  {prefilled && (
                    <div className="flex items-center justify-between gap-2 rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground" role="status">
                      <span>Pre-filled from your saved field</span>
                      <button
                        type="button"
                        onClick={clearPrefill}
                        className={cn("inline-flex min-h-11 items-center gap-1 rounded px-2 -my-2 -mr-2 font-medium md:min-h-8 md:my-0 text-foreground underline-offset-4 hover:underline outline-none", FOCUS_RING)}
                      >
                        <X className="size-3" aria-hidden="true" />
                        Clear
                      </button>
                    </div>
                  )}
                  {areaError && (
                    <p id={`${uid}-area-err`} role="alert" className="text-xs text-destructive">
                      {areaError}
                    </p>
                  )}
                </div>

                {/* 4 Severity */}
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`${uid}-severity`}>4. Severity</Label>
                  <Select value={severity} onValueChange={(v) => setSeverity(v as SeverityLevel)} items={severityItems} disabled={multipliers === null}>
                    <SelectTrigger id={`${uid}-severity`} className={cn("data-[size=default]:h-11 w-full", FOCUS_RING)}>
                      <SelectValue placeholder="Select severity" />
                    </SelectTrigger>
                    <SelectContent>
                      {SEVERITY_LEVELS.map((l) => (
                        <SelectItem key={l} value={l}>
                          {SEVERITY_LABELS[l]} - {SEVERITY_HINTS[l]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {multipliers === null && <FieldError>Couldn&apos;t load severity levels - refresh to try again</FieldError>}
                </div>
              </div>

              {/* Result - always full width beneath the form */}
              <div className="mt-8" aria-live="polite">
                {result && config && crop && severity && areaNum !== null ? (
                  <Card className="min-h-[17rem] gap-0 rounded-xl border bg-card p-6" data-testid="dose-result">
                    <p className="text-sm text-muted-foreground">Recommended dose for {config.productName}</p>
                    <p className="mt-1 text-3xl font-bold text-foreground" data-testid="dose-quantity">
                      {formatNumber(result.qty)} {DOSAGE_UNIT_LABELS[config.baseDoseUnit]}
                    </p>
                    <p className="mt-2 text-sm text-muted-foreground" data-testid="dose-breakdown">
                      {formatNumber(config.baseDoseValue, 3)} {DOSAGE_UNIT_SYMBOLS[config.baseDoseUnit]} base × {formatNumber(areaNum, 3)} acres ×{" "}
                      {formatNumber(crop.multiplier)} ({crop.name}) × {formatNumber(result.sevMult)} ({SEVERITY_LABELS[severity]})
                    </p>
                    <button
                      type="button"
                      onClick={onAddToCart}
                      disabled={pending}
                      aria-busy={pending}
                      className={cn(
                        "mt-5 inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-primary px-6 text-base font-semibold text-primary-foreground outline-none transition-colors hover:bg-primary/90 active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100 disabled:cursor-not-allowed disabled:opacity-80 sm:w-auto sm:self-start",
                        FOCUS_RING
                      )}
                    >
                      {pending ? (
                        <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                      ) : justAdded ? (
                        <Check className="size-4" aria-hidden="true" />
                      ) : (
                        <ShoppingCart className="size-4" aria-hidden="true" />
                      )}
                      {justAdded ? "Added to cart" : "Add to Cart"}
                    </button>
                    <p className="mt-4 text-sm text-muted-foreground">
                      You&apos;ll need approximately {formatNumber(result.qty)} {DOSAGE_UNIT_LABELS[config.baseDoseUnit]} of this product - check the package size on the product page to determine how many units to purchase.
                    </p>
                  </Card>
                ) : (
                  <Card className="min-h-[17rem] items-center justify-center gap-2 rounded-xl border border-dashed bg-card p-6 text-center text-sm text-muted-foreground" data-testid="dose-placeholder">
                    <Calculator className="size-6" aria-hidden="true" />
                    Your dose will appear here once you&apos;ve chosen a crop, a product, an area and a severity.
                  </Card>
                )}
              </div>
            </>
          )}
        </div>
      </Container>
    </div>
  );
}
