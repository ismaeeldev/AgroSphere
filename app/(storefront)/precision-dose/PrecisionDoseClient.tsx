"use client";

import { PageBanner } from "@/components/storefront/layout/PageBanner";

import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertTriangle, Beaker, CalendarClock, Calculator, Check, ChevronDown, Copy, Droplets, Flame, Loader2, MessageCircle, Minus, Package, Plus, Printer,
  Repeat, Share2, ShieldAlert, ShieldCheck, ShoppingCart, Sprout, Timer, WifiOff, ChevronUp, X,
  Coffee, Flower2, Wheat, Apple,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { actionSuccess } from "@/lib/storefront/action-toast";
import { Container } from "@/components/shared/Container";
import { CATEGORY_ICON_MAP, getCategoryIconComponent } from "@/components/dashboard/categories/category-icon-map";
import { SafeImg } from "@/components/storefront/sections/SafeImg";
import { useStoreBrand } from "@/components/storefront/layout/BrandContext";
import { cartToasts, TOAST_DURATION } from "@/lib/toasts";
import { cn } from "@/lib/utils";
import { findMixConflicts, MAX_MIX_PRODUCTS, MIX_DISCLAIMER } from "@/lib/dosage/mix";
import { cropOnLabel } from "@/lib/dosage/crop-fit";
import { TARGET_KIND_LABELS, SEVERITY_HINTS, SEVERITY_LABELS, SEVERITY_LEVELS, DOSAGE_UNIT_SYMBOLS, type DosageConfigDTO, type SeverityLevel } from "@/lib/dosage/shared";
import { AREA_UNITS, AREA_UNIT_LABELS, TANK_SIZES_LITERS, DEFAULT_TANK_LITERS, MAX_PACKS, checkArea, convertAreaText, isValidTankLiters, parseSavedInputs, type AreaUnit, type SavedInputs } from "@/lib/dosage/calc";
import { METHOD_LABELS, computeDosePlan, isGuidanceVerified, type DoseMethod, type DosePlan } from "@/lib/dosage/plan";
import { qtyText, parseDecimal, type UnitSystem } from "@/lib/dosage/exact";
import { safetySummaryLines } from "@/lib/dosage/summary-safety";
import type { CalculatorData } from "@/lib/dosage/storefront";
import { addRecommendedDoseToCartAction } from "./actions";

/** A crop's own picture first (by name), then the store's chosen icon, then a sprout: coffee, cotton and maize no longer all look alike. */
const CROP_NAME_ICONS: [RegExp, typeof Sprout][] = [[/coffee|cocoa/i, Coffee], [/cotton|flower/i, Flower2], [/maize|corn|wheat|rice|sorghum|barley|millet/i, Wheat], [/tomato|apple|pepper|fruit/i, Apple]];
const CROP_ICON_NAMES = new Set(Object.keys(CATEGORY_ICON_MAP));
const subscribeNever = () => () => {};
const subscribeOnline = (cb: () => void) => {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
};
const STORAGE_KEY = "agro.dose.v2";
const subscribeDesktop = (cb: () => void) => {
  const mq = window.matchMedia("(min-width: 1024px)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};
const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const PRESS = "transition-[transform,box-shadow,background-color,border-color] duration-200 active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100";
const CHOICE = (on: boolean) => (on ? "border-primary-ink bg-primary/15" : "border-border bg-background hover:border-primary/50");

const SEVERITY_META: Record<SeverityLevel, { Icon: typeof Sprout; chip: string }> = {
  low: { Icon: Sprout, chip: "bg-primary/10 text-primary-ink" },
  moderate: { Icon: AlertTriangle, chip: "bg-warning/25 text-foreground" },
  severe: { Icon: Flame, chip: "bg-destructive/10 text-destructive" },
};

/** True while the product has a stage / target list the farmer has not answered yet (step 3 then stays open). */
function picksPending(c: DosageConfigDTO | null, stage: string | null, target: string | null): boolean {
  return !!c && ((c.stageMultipliers.length > 0 && !stage) || (c.targetMultipliers.length > 0 && !target));
}
const restrictedOf = (c: DosageConfigDTO) => !!c.restrictedUse || !!c.regulatoryRestricted;

function FieldError({ children }: { children: React.ReactNode }) {
  return <p role="alert" className="text-sm text-destructive">{children}</p>;
}

// A failed load is retried in place (router.refresh re-runs the server read) instead of asking the visitor to reload the whole page.
function LoadRetry({ what }: { what: string }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm">
      <span className="text-destructive">Couldn&apos;t load {what}.</span>
      <button type="button" disabled={busy} onClick={() => start(() => router.refresh())} className="inline-flex min-h-11 items-center gap-2 rounded-lg border bg-background px-4 font-semibold transition-[transform,background-color] duration-200 hover:bg-muted active:scale-95 disabled:opacity-70 motion-reduce:transition-none">
        {busy && <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
        {busy ? "Trying again..." : "Try again"}
      </button>
    </div>
  );
}

function formatMoneyMinor(minor: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(minor / 100);
  } catch {
    return `${currency} ${(minor / 100).toFixed(2)}`;
  }
}

function StepCard({ n, title, icon, open, done, summary, onToggle, children, id }: {
  n: number; title: string; icon: React.ReactNode; open: boolean; done: boolean; summary?: React.ReactNode; onToggle: () => void; children: React.ReactNode; id: string;
}) {
  return (
    <li className={cn("rounded-2xl border bg-card shadow-sm transition-shadow duration-300 motion-reduce:transition-none", open && "shadow-md ring-1 ring-primary/25")}>
      <h2 className="m-0">
        <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={`${id}-body`} className={cn("flex min-h-16 w-full items-center gap-3 rounded-2xl px-4 py-3 text-left sm:px-5", FOCUS)}>
          <span aria-hidden="true" className={cn("flex size-10 shrink-0 items-center justify-center rounded-full text-base font-bold transition-colors duration-300 motion-reduce:transition-none", done ? "bg-primary text-primary-foreground" : open ? "bg-primary/15 text-primary-ink" : "bg-muted text-muted-foreground")}>
            {done ? <Check className="size-5" /> : n}
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="flex items-center gap-2 text-lg font-semibold leading-tight">
              <span className="text-primary-ink" aria-hidden="true">{icon}</span>
              <span className="sr-only">Step {n}: </span>
              {title}
            </span>
            {!open && done && summary ? <span className="mt-0.5 truncate text-sm text-muted-foreground">{summary}</span> : null}
          </span>
          <ChevronDown className={cn("size-5 shrink-0 text-muted-foreground transition-transform duration-300 motion-reduce:transition-none", open && "rotate-180")} aria-hidden="true" />
        </button>
      </h2>
      {/* Height + fade animate (grid 0fr to 1fr) instead of popping, so opening/closing a step and the auto-advance never make the page jump. inert keeps the closed body out of tab order and the accessibility tree. */}
      <div id={`${id}-body`} role="group" aria-label={title} inert={!open || undefined} className={cn("grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none print:!grid-rows-[1fr] print:!opacity-100", open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")}>
        <div className="min-h-0 overflow-hidden">
          <div className="px-4 pb-5 pt-1 sm:px-5">{children}</div>
        </div>
      </div>
    </li>
  );
}

/** Spray-tank figure: one tank per full load, the last one filled to its real share. Decorative (the numbers are in the text). */
function TankFigure({ tanks, lastFraction }: { tanks: number; lastFraction: number }) {
  const shown = Math.min(tanks, 6);
  return (
    <svg viewBox={`0 0 ${shown * 44} 56`} className="h-14 w-auto max-w-full" role="img" aria-label={`${tanks} spray tank${tanks === 1 ? "" : "s"}`}>
      {Array.from({ length: shown }, (_, i) => {
        const last = i === shown - 1 && shown === tanks;
        const f = last ? Math.max(0.08, Math.min(1, lastFraction)) : 1;
        return (
          <g key={i} transform={`translate(${i * 44 + 4}, 4)`}>
            <rect x="0" y="6" width="32" height="44" rx="7" className="fill-muted stroke-border" />
            <rect x="2" y={6 + 42 * (1 - f) + 1} width="28" height={42 * f} rx="5" className="fill-primary/60" />
            <rect x="10" y="0" width="12" height="8" rx="2" className="fill-border" />
          </g>
        );
      })}
      
    </svg>
  );
}

export function PrecisionDoseClient({ data, initial, banner }: { data: CalculatorData; initial?: SavedInputs; /** 17.10: server-rendered page header (tenant copy + edit attributes); the built-in banner when absent. */ banner?: React.ReactNode }) {
  const router = useRouter();
  const uid = useId();
  const { name: storeName } = useStoreBrand();
  const { crops, products, severity: multipliers } = data;
  const anyLoadError = crops === null || products === null || multipliers === null;
  const notSetUp = !anyLoadError && (crops.length === 0 || products.length === 0);

  // Inputs from the URL (deep link from a product page / the AI assistant) are validated against what this store really offers.
  const seed = useMemo(() => {
    const s = initial ?? {};
    return {
      cropId: s.cropId && crops?.some((c) => c.id === s.cropId) ? s.cropId : null,
      productId: s.productId && products?.some((p) => p.productId === s.productId) ? s.productId : null,
      severity: s.severity ?? null,
      area: s.area ?? "",
      unit: s.unit ?? ("acre" as AreaUnit),
      tank: s.tank ?? DEFAULT_TANK_LITERS,
      method: s.method ?? ("foliar" as DoseMethod),
      system: s.system ?? ("metric" as UnitSystem),
      stage: s.stage ?? null,
      target: s.target ?? null,
      seedKg: s.seedKg ?? "",
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the seed is read once, on first render
  }, []);

  const [cropId, setCropId] = useState<string | null>(seed.cropId);
  const [productId, setProductId] = useState<string | null>(seed.productId);
  const [severity, setSeverity] = useState<SeverityLevel | null>(seed.severity);
  const [areaText, setAreaText] = useState(seed.area);
  const [unit, setUnit] = useState<AreaUnit>(seed.unit);
  const [tank, setTank] = useState<number>(seed.tank);
  const [tankOtherText, setTankOtherText] = useState("");
  const [method, setMethod] = useState<DoseMethod>(seed.method);
  const [system, setSystem] = useState<UnitSystem>(seed.system);
  const [waterText, setWaterText] = useState("");
  const [stageName, setStageName] = useState<string | null>(seed.stage);
  const [targetName, setTargetName] = useState<string | null>(seed.target);
  const [seedKg, setSeedKg] = useState(seed.seedKg);
  const [mixIds, setMixIds] = useState<string[]>([]);
  const [sheetOpen, setSheetOpen] = useState(false);
  const asideRef = useRef<HTMLElement>(null);
  const workingRef = useRef<HTMLDetailsElement>(null);
  const peekRef = useRef<HTMLButtonElement>(null);
  const isDesktop = useSyncExternalStore(subscribeDesktop, () => window.matchMedia("(min-width: 1024px)").matches, () => true);
  const [licenceAck, setLicenceAck] = useState(false);
  const [ownUnits, setOwnUnits] = useState<{ key: string; value: number } | null>(null);
  const [productQuery, setProductQuery] = useState("");
  const [pending, startTransition] = useTransition();
  const [justAdded, setJustAdded] = useState(false);
  const [areaTouched, setAreaTouched] = useState(false);
  // After 4 s of waiting on Add to cart, say so instead of leaving a silent spinner (slow connection / busy server).
  const [slowAdd, setSlowAdd] = useState(false);
  useEffect(() => {
    if (!pending) { setSlowAdd(false); return; } // eslint-disable-line react-hooks/set-state-in-effect
    const t = setTimeout(() => setSlowAdd(true), 4000);
    return () => clearTimeout(t);
  }, [pending]);
  const addingRef = useRef(false);
  const addedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const advanceTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => { clearTimeout(addedTimer.current); clearTimeout(advanceTimer.current); }, []);

  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
  const crop = crops?.find((c) => c.id === cropId) ?? null;
  const config: DosageConfigDTO | null = products?.find((p) => p.productId === productId) ?? null;
  const area = areaText.trim() === "" ? null : checkArea(areaText, unit);
  const areaError = areaTouched && area && !area.ok ? area.message : null;
  const methodOk = !!config && config.methods.includes(method);
  const effectiveMethod: DoseMethod = config && !methodOk ? ((config.methods[0] as DoseMethod) ?? "foliar") : method;

  const isSeed = effectiveMethod === "seed";
  const seedKgNum = parseDecimal(seedKg);
  const seedValid = !!seedKgNum && seedKgNum.n > 0n;
  const stagePick = config?.stageMultipliers.some((e) => e.name === stageName) ? stageName : null;
  const targetPick = config?.targetMultipliers.some((e) => e.name === targetName) ? targetName : null;
  const done = { 1: !!crop, 2: !!config, 3: !!severity, 4: isSeed ? seedValid : !!area && area.ok };
  const firstOpen = (): 1 | 2 | 3 | 4 => (!done[1] ? 1 : !done[2] ? 2 : !done[3] ? 3 : 4);
  const [open, setOpen] = useState<number>(firstOpen());
  const completed = [done[1], done[2], done[3], done[4]].filter(Boolean).length;

  // Restore the last inputs (only the parts the URL did not set) once, after hydration.
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    try {
      const saved = parseSavedInputs(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null"));
      if (!seed.cropId && saved.cropId && crops?.some((c) => c.id === saved.cropId)) setCropId(saved.cropId); // eslint-disable-line react-hooks/set-state-in-effect
      if (!seed.productId && saved.productId && products?.some((p) => p.productId === saved.productId)) setProductId(saved.productId);
      if (!seed.severity && saved.severity) setSeverity(saved.severity);
      if (!seed.area && saved.area) {
        setAreaText(saved.area);
        if (saved.unit) setUnit(saved.unit);
      }
      if (saved.tank) setTank(saved.tank);
      if (saved.method && !initial?.method) setMethod(saved.method);
      if (saved.system && !initial?.system) setSystem(saved.system);
    } catch {
      /* storage blocked or corrupt: start empty */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const restoredOpen = useRef(false);
  useEffect(() => {
    if (restoredOpen.current) return;
    restoredOpen.current = true;
    setOpen(firstOpen());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cropId, productId, severity]);
  useEffect(() => {
    if (!restored.current) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ cropId, productId, severity, area: areaText, unit, tank, method, system }));
    } catch {
      /* private mode: not saving is fine */
    }
  }, [cropId, productId, severity, areaText, unit, tank, method, system]);

  const water = waterText.trim() === "" ? null : Number(waterText.replace(",", "."));
  const result = !crop || !config || !severity || !multipliers || !done[4]
    ? null
    : computeDosePlan({
        config, cropMultiplier: crop.multiplier, severityMultiplier: multipliers[severity], areaText, areaUnit: unit, method: effectiveMethod, tankLiters: tank,
        stageName: stagePick, targetName: targetPick, seedKgText: seedKg,
        waterLitersPerAcre: water !== null && Number.isFinite(water) ? water : null, system, price: config.price ?? null, stock: config.stock ?? null,
      });
  const plan: DosePlan | null = result && result.ok ? result : null;
  const refusal = result && !result.ok ? result : null;

  // Tank mix: other VERIFIED foliar products without stage/target lists, sprayed in the same tank at the same water volume.
  const mixCandidates = (products ?? []).filter((p) => p.productId !== productId && isGuidanceVerified(p) && p.methods.includes("foliar") && p.stageMultipliers.length === 0 && p.targetMultipliers.length === 0);
  const mixConfigs = mixIds.map((id) => mixCandidates.find((p) => p.productId === id)).filter((p): p is DosageConfigDTO => !!p);
  const mixPlans: { config: DosageConfigDTO; plan: DosePlan | null; message?: string }[] = plan && plan.tank && plan.method === "foliar" && crop && severity && multipliers
    ? mixConfigs.map((c) => {
        const r = computeDosePlan({ config: c, cropMultiplier: crop.multiplier, severityMultiplier: multipliers[severity], areaText, areaUnit: unit, method: "foliar", tankLiters: tank, waterLitersPerAcre: plan.tank!.waterPerAcreValue, system, price: c.price ?? null, stock: c.stock ?? null });
        return r.ok ? { config: c, plan: r } : { config: c, plan: null, message: r.message };
      })
    : [];
  const mixConflicts = config && mixPlans.length > 0 ? findMixConflicts([config, ...mixPlans.map((m) => m.config)].map((c) => ({ productId: c.productId, name: c.productName, incompatibleProductIds: c.incompatibleProductIds }))) : [];
  const recommendedPacks = plan?.packs ?? 1;
  // The farmer's own pack count is tied to the inputs it was chosen for: any change of inputs makes it stale and the recommendation applies again.
  const inputKey = `${cropId}|${productId}|${severity}|${areaText}|${unit}|${effectiveMethod}`;
  const units = ownUnits && ownUnits.key === inputKey ? ownUnits.value : null;
  const packs = units ?? Math.min(recommendedPacks, MAX_PACKS);
  const setUnits = (v: number) => setOwnUnits({ key: inputKey, value: v });
  const restricted = !!config?.restrictedUse || !!config?.regulatoryRestricted;
  const mixOk = mixPlans.every((m) => !!m.plan && m.plan.packs !== null && !m.plan.overPackLimit && !restrictedOf(m.config)) && mixConflicts.length === 0;
  const canAdd = !!plan && plan.packs !== null && !plan.overPackLimit && (!restricted || licenceAck) && mixOk;

  function advance(from: number) {
    clearTimeout(advanceTimer.current);
    advanceTimer.current = setTimeout(() => setOpen(from + 1), 220);
  }

  // A printed plan always carries the full working, whatever was collapsed on screen.
  useEffect(() => {
    const before = () => { if (workingRef.current) workingRef.current.open = true; };
    window.addEventListener("beforeprint", before);
    return () => window.removeEventListener("beforeprint", before);
  }, []);

  // Phone bottom sheet (below lg the result panel is fixed to the bottom: a peek bar when closed, a modal sheet when open). Transform-only,
  // so opening it never shifts the page; focus is trapped inside while open and Esc / the backdrop close it.
  const sheetModal = sheetOpen && !isDesktop;
  useEffect(() => {
    if (!sheetModal) return;
    const root = document.documentElement;
    const prev = root.style.overflow;
    root.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSheetOpen(false);
        peekRef.current?.focus();
        return;
      }
      if (e.key !== "Tab") return;
      const nodes = Array.from(asideRef.current?.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input:not([disabled]), summary, [tabindex]:not([tabindex=\"-1\"])") ?? []).filter((n) => n.offsetParent !== null);
      if (nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    peekRef.current?.focus();
    return () => {
      root.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
    };
  }, [sheetModal]);

  // The origin is only known in the browser: render a relative link on the server, upgrade it after mount (hydration safe).
  const origin = useSyncExternalStore(subscribeNever, () => window.location.origin, () => "");
  const shareUrl = () => {
    if (!crop || !config || !severity || (isSeed ? seedKg.trim() === "" : areaText.trim() === "")) return "";
    const q = new URLSearchParams({ product: config.productId, crop: crop.id, severity, area: areaText.trim(), unit, method: effectiveMethod, system });
    if (effectiveMethod === "foliar") q.set("tank", String(tank));
    if (isSeed) { q.delete("area"); q.delete("unit"); q.set("seedkg", seedKg.trim()); }
    if (stagePick) q.set("stage", stagePick);
    if (targetPick) q.set("target", targetPick);
    return `${origin}/precision-dose?${q.toString()}`;
  };

  const summaryText = (() => {
    if (!plan || !crop || !config || !severity) return "";
    const lines = [
      `${storeName}: dose plan`,
      `${config.productName} for ${crop.name} (${SEVERITY_LABELS[severity].toLowerCase()} problem${plan.stage ? `, ${plan.stage}` : ""}${plan.target ? `, ${plan.target}` : ""}), ${isSeed ? `${seedKg.trim()} kg of seed` : `${areaText.trim()} ${AREA_UNIT_LABELS[unit].many}`}, ${METHOD_LABELS[plan.method].toLowerCase()}`,
      `Total: ${plan.headline} (${qtyText(plan.perAcre)} per acre)`,
    ];
    if (plan.packs) lines.push(`Packs to buy: ${plan.packs}`);
    if (plan.tank) lines.push(`Mix ${qtyText(plan.tank.perTank)} in each ${plan.tank.liters} L tank (${plan.tank.tanks} tanks)`);
    for (const m of mixPlans) if (m.plan) lines.push(`Also in the tank: ${m.config.productName}, ${qtyText(m.plan.tank!.perTank)} per tank, ${m.plan.packs ?? "?"} pack(s)`);
    if (plan.applications) lines.push(`Applications: ${plan.applications}${plan.intervalDays ? `, every ${plan.intervalDays} days` : ""}`);
    if (plan.preHarvestDays !== null) lines.push(`Last application ${plan.preHarvestDays} days before harvest`);
    lines.push(...safetySummaryLines(config));
    lines.push(`Guidance: ${config.guidanceSource ?? ""}${config.guidanceVersion ? ` ${config.guidanceVersion}` : ""}`.trim());
    lines.push("Always read the product label.");
    return lines.join("\n");
  })();

  async function onShare() {
    const text = `${summaryText}\n${shareUrl()}`;
    try {
      if (navigator.share) await navigator.share({ title: "Dose plan", text });
      else {
        await navigator.clipboard.writeText(text);
        toast.success("Dose plan copied.", { duration: TOAST_DURATION.success });
      }
    } catch (e) {
      if ((e as { name?: string }).name !== "AbortError") toast.error("Could not share. Try Copy or Print.", { duration: TOAST_DURATION.error });
    }
  }
  async function onCopy() {
    try {
      await navigator.clipboard.writeText(`${summaryText}\n${shareUrl()}`);
      toast.success("Dose plan copied.", { duration: TOAST_DURATION.success });
    } catch {
      toast.error("Could not copy. Try Print.", { duration: TOAST_DURATION.error });
    }
  }

  function onAddToCart() {
    if (!config || !crop || !severity || !canAdd || pending || addingRef.current) return;
    addingRef.current = true;
    startTransition(async () => {
      try {
        const res = await addRecommendedDoseToCartAction({
          productId: config.productId, cropId: crop.id, severity, areaText, areaUnit: unit, method: effectiveMethod, tankLiters: tank, stageName: stagePick ?? undefined, targetName: targetPick ?? undefined, seedKgText: isSeed ? seedKg : undefined,
          waterLitersPerAcre: water !== null && Number.isFinite(water) ? water : undefined, units: units ?? undefined,
        });
        if (!res.ok) {
          toast.error(res.message, { duration: TOAST_DURATION.error });
          if (res.error === "not_configured" || res.error === "not_available" || res.error === "unverified") {
            if (res.error !== "unverified") setProductId(null);
            router.refresh();
          }
          return;
        }
        // Tank mix: the other products are added by the same server-checked action (each recomputed from the store's own config).
        for (const m of mixPlans) {
          if (!m.plan) continue;
          const r2 = await addRecommendedDoseToCartAction({ productId: m.config.productId, cropId: crop.id, severity, areaText, areaUnit: unit, method: "foliar", tankLiters: tank, waterLitersPerAcre: plan?.tank?.waterPerAcreValue });
          if (!r2.ok) toast.error(`${m.config.productName}: ${r2.message}`, { duration: TOAST_DURATION.error });
        }
        if (res.capped) toast.info(`${res.item.name}: Max available: ${res.maxAvailable} - your cart has the maximum.`, { duration: TOAST_DURATION.info });
        else if (res.quantity > 1) actionSuccess(cartToasts.increaseQuantity.success(res.item.name), "cart");
        else toast.success(cartToasts.add.success(res.item.name), { duration: TOAST_DURATION.success });
        router.refresh();
        setJustAdded(true);
        clearTimeout(addedTimer.current);
        addedTimer.current = setTimeout(() => setJustAdded(false), 8000);
      } catch {
        toast.error("Couldn't add to cart - check your connection and try again.", { duration: TOAST_DURATION.error });
      } finally {
        addingRef.current = false;
      }
    });
  }

  const filteredProducts = (products ?? []).filter((p) => p.productName.toLowerCase().includes(productQuery.trim().toLowerCase()));
  // F-2752: once a crop is chosen, only products whose label lists that crop (or lists none) are offered; the server refuses the rest too.
  const cropProducts = crop ? filteredProducts.filter((p) => cropOnLabel(p.labelCrops, crop.name)) : filteredProducts;
  const unitLabel = (u: AreaUnit) => AREA_UNIT_LABELS[u].many;
  const areaStep = unit === "acre" || unit === "hectare" ? 0.5 : unit === "sqm" ? 100 : 1;
  const presets = unit === "marla" ? [5, 10, 20, 40] : unit === "kanal" ? [1, 2, 4, 8] : unit === "sqm" ? [100, 500, 1000, 4000] : [1, 2, 5, 10];
  const equivalent = area && area.ok ? AREA_UNITS.filter((u) => u !== unit).slice(0, 3).map((u) => `${convertAreaText(areaText, unit, u) ?? "0"} ${AREA_UNIT_LABELS[u].short}`).join(" · ") : null;
  const lowStock = config?.stock !== undefined && config.stock < packs ? config.stock : null;
  const needsChoice = refusal?.code === "selection_required";
  const hasResult = !!plan || (!!refusal && !needsChoice);
  const remaining = [!done[1] && "crop", !done[2] && "product", !done[3] && "how bad it is", !done[4] && "field size"].filter(Boolean) as string[];

  function changeUnit(next: AreaUnit) {
    // Keep the same physical field: 2 acres typed, then "hectare" tapped, becomes 0.81 hectares, not 2 hectares.
    if (area && area.ok) {
      const converted = convertAreaText(areaText, unit, next, 4);
      if (converted && converted !== "0") setAreaText(converted);
    }
    setUnit(next);
  }
  function bump(delta: number) {
    const cur = Number((areaText || "0").replace(",", "."));
    const next = Math.max(0, (Number.isFinite(cur) ? cur : 0) + delta);
    setAreaTouched(true);
    setAreaText(next === 0 ? "" : String(Number(next.toFixed(2))));
  }

  const btn = "inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl border bg-background px-2 text-sm font-semibold hover:bg-muted";

  return (
    <div className="pt-28 pb-28 print:pt-4">
      <div className="print:hidden">
        {banner ?? <PageBanner eyebrow="Dose calculator" title={<>Precision <span className="text-secondary">Dose</span> Calculator</>} intro="Pick your crop and product, enter the area and how severe the problem is, and get a dose worked out from this store's own guidance." />}
      </div>
      <Container>
        {notSetUp ? (
          <div className="mx-auto flex max-w-xl flex-col items-center gap-3 rounded-2xl border bg-card px-6 py-12 text-center shadow-sm">
            <span className="flex size-14 items-center justify-center rounded-full bg-primary/10 text-primary-ink"><Calculator className="size-7" aria-hidden="true" /></span>
            <h2 className="text-lg font-semibold">This tool isn&apos;t set up yet - check back soon</h2>
            <p className="max-w-md text-sm text-muted-foreground">This store hasn&apos;t finished adding dose guidance for its products. In the meantime you can browse what they offer.</p>
            <Link href="/products" className={cn("mt-2 inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-primary-ink underline-offset-4 hover:underline", FOCUS)}>Browse products</Link>
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_26rem] lg:items-start">
            <div className="min-w-0 print:hidden">
              {!online && (
                <p role="status" className="mb-4 flex items-center gap-2 rounded-xl border border-warning/50 bg-warning/20 p-3 text-sm">
                  <WifiOff className="size-4 shrink-0" aria-hidden="true" />You are offline. Your last answers are kept and the dose is still worked out here, but prices and stock may be out of date, and you cannot add to the cart.
                </p>
              )}
              <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2" role="status" aria-live="polite">
                <div className="flex basis-full gap-1.5 min-[420px]:basis-0 min-[420px]:flex-1" aria-hidden="true">
                  {[1, 2, 3, 4].map((i) => (
                    <span key={i} className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                      <span className={cn("block h-full w-full origin-left rounded-full bg-primary transition-transform duration-500 motion-reduce:transition-none", done[i as 1 | 2 | 3 | 4] ? "scale-x-100" : "scale-x-0")} />
                    </span>
                  ))}
                </div>
                <span className="inline-block min-w-[7.25rem] text-sm font-medium tabular-nums text-muted-foreground">{completed === 4 ? "All steps done" : `Step ${Math.min(completed + 1, 4)} of 4`}</span>
                <div role="radiogroup" aria-label="Units" className="flex rounded-lg bg-muted p-0.5">
                  {(["metric", "imperial"] as const).map((s) => (
                    <button key={s} type="button" role="radio" aria-checked={system === s} onClick={() => setSystem(s)} className={cn("min-h-11 rounded-md px-3 text-xs font-semibold capitalize", FOCUS, system === s ? "bg-card text-primary-ink shadow-sm" : "text-muted-foreground")}>{s}</button>
                  ))}
                </div>
              </div>

              <ol className="m-0 flex list-none flex-col gap-3 p-0">
                <StepCard id={`${uid}-s1`} n={1} title="What crop do you grow?" icon={<Sprout className="size-5" />} open={open === 1} done={done[1]} onToggle={() => setOpen(open === 1 ? 0 : 1)} summary={crop?.name}>
                  {crops === null ? (
                    <LoadRetry what="crop options" />
                  ) : (
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Crop">
                      {crops.map((c) => {
                        const Icon = CROP_NAME_ICONS.find(([re]) => re.test(c.name))?.[1] ?? (CROP_ICON_NAMES.has(c.icon) ? getCategoryIconComponent(c.icon) : Sprout);
                        const on = c.id === cropId;
                        return (
                          <button key={c.id} type="button" role="radio" aria-checked={on} onClick={() => { setCropId(c.id); if (open === 1) advance(1); }} className={cn("relative flex min-h-24 flex-col items-center justify-center gap-2 rounded-xl border-2 p-3 text-center", PRESS, FOCUS, CHOICE(on))}>
                            <Icon className="size-8 text-primary-ink" aria-hidden="true" />
                            <span className="text-base font-semibold leading-tight">{c.name}</span>
                            {on && <Check className="absolute right-2 top-2 size-5 rounded-full bg-primary p-0.5 text-primary-foreground" aria-hidden="true" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </StepCard>

                <StepCard id={`${uid}-s2`} n={2} title="Which product?" icon={<Beaker className="size-5" />} open={open === 2} done={done[2]} onToggle={() => setOpen(open === 2 ? 0 : 2)} summary={config?.productName}>
                  {products === null ? (
                    <LoadRetry what="products" />
                  ) : (
                    <>
                      {products.length > 6 && (
                        <>
                          <label htmlFor={`${uid}-pq`} className="sr-only">Search products</label>
                          <input id={`${uid}-pq`} type="search" value={productQuery} onChange={(e) => setProductQuery(e.target.value)} placeholder="Search products" className={cn("mb-3 h-12 w-full rounded-xl border bg-background px-4 text-base", FOCUS)} />
                        </>
                      )}
                      <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Product">
                        {cropProducts.map((p) => {
                          const on = p.productId === productId;
                          const verified = isGuidanceVerified(p);
                          return (
                            <button key={p.productId} type="button" role="radio" aria-checked={on} onClick={() => { setProductId(p.productId); if (open === 2) advance(2); }} className={cn("relative flex min-h-20 items-center gap-3 rounded-xl border-2 p-3 text-left", PRESS, FOCUS, CHOICE(on))}>
                              <span className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted">
                                {p.productImage ? <SafeImg src={p.productImage} alt="" loading="lazy" decoding="async" width={64} height={64} className="size-16 object-cover" fallback={<Package className="size-7 text-muted-foreground" aria-hidden="true" />} /> : <Package className="size-7 text-muted-foreground" aria-hidden="true" />}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block text-base font-semibold leading-tight">{p.productName}</span>
                                <span className="mt-1 block text-sm text-muted-foreground">{verified ? `Label guidance${p.guidanceVersion ? ` ${p.guidanceVersion}` : ""}` : "Dose guidance pending: ask the store"}</span>
                              </span>
                              {on && <Check className="size-5 shrink-0 rounded-full bg-primary p-0.5 text-primary-foreground" aria-hidden="true" />}
                            </button>
                          );
                        })}
                      </div>
                      {cropProducts.length === 0 && <p className="mt-2 text-sm text-muted-foreground">{crop ? `No product on this store is registered for ${crop.name}. Ask the store.` : "No product matches that search."}</p>}
                    </>
                  )}
                </StepCard>

                <StepCard id={`${uid}-s3`} n={3} title="How bad is the problem?" icon={<ShieldAlert className="size-5" />} open={open === 3} done={done[3]} onToggle={() => setOpen(open === 3 ? 0 : 3)} summary={severity ? SEVERITY_LABELS[severity] : undefined}>
                  {multipliers === null ? (
                    <LoadRetry what="severity levels" />
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Severity">
                      {SEVERITY_LEVELS.map((l) => {
                        const { Icon, chip } = SEVERITY_META[l];
                        const on = severity === l;
                        return (
                          <button key={l} type="button" role="radio" aria-checked={on} onClick={() => { setSeverity(l); if (open === 3 && !picksPending(config, stagePick, targetPick)) advance(3); }} className={cn("relative flex min-h-24 items-center gap-3 rounded-xl border-2 p-3 text-left sm:flex-col sm:items-start", PRESS, FOCUS, CHOICE(on))}>
                            <span className={cn("flex size-11 shrink-0 items-center justify-center rounded-full", chip)}><Icon className="size-6" aria-hidden="true" /></span>
                            <span>
                              <span className="block text-base font-semibold">{SEVERITY_LABELS[l]}</span>
                              <span className="mt-0.5 block text-sm text-muted-foreground">{SEVERITY_HINTS[l]}</span>
                            </span>
                            {on && <Check className="absolute right-2 top-2 size-5 rounded-full bg-primary p-0.5 text-primary-foreground" aria-hidden="true" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {config && !isSeed && config.stageMultipliers.length > 0 ? (
                    <div className="mt-5">
                      <p id={`${uid}-stage`} className="text-sm font-medium">Growth stage</p>
                      <div role="radiogroup" aria-labelledby={`${uid}-stage`} className="mt-1.5 flex flex-wrap gap-2">
                        {config.stageMultipliers.map((e) => (
                          <button key={e.name} type="button" role="radio" aria-checked={stagePick === e.name} onClick={() => { setStageName(e.name); if (open === 3 && severity && !picksPending(config, e.name, targetPick)) advance(3); }} className={cn("min-h-11 rounded-full border bg-background px-4 text-sm font-semibold", PRESS, FOCUS, stagePick === e.name && "border-primary-ink bg-primary/15")}>{e.name}</button>
                        ))}
                      </div>
                    </div>
                  ) : null}
                  {config && !isSeed && config.targetMultipliers.length > 0 ? (
                    <div className="mt-5">
                      <p id={`${uid}-target`} className="text-sm font-medium">What are you treating?</p>
                      <div role="radiogroup" aria-labelledby={`${uid}-target`} className="mt-1.5 flex flex-wrap gap-2">
                        {config.targetMultipliers.map((e) => (
                          <button key={e.name} type="button" role="radio" aria-checked={targetPick === e.name} onClick={() => { setTargetName(e.name); if (open === 3 && severity && !picksPending(config, stagePick, e.name)) advance(3); }} className={cn("min-h-11 rounded-full border bg-background px-4 text-sm font-semibold", PRESS, FOCUS, targetPick === e.name && "border-primary-ink bg-primary/15")}>{e.name}<span className="sr-only"> ({TARGET_KIND_LABELS[e.kind]})</span></button>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </StepCard>

                <StepCard id={`${uid}-s4`} n={4} title={isSeed ? "How much seed?" : "How big is your field?"} icon={<Sprout className="size-5" />} open={open === 4} done={done[4]} onToggle={() => setOpen(open === 4 ? 0 : 4)} summary={done[4] ? (isSeed ? `${seedKg} kg of seed` : `${areaText} ${unitLabel(unit)}`) : undefined}>
                  {isSeed ? (
                    <div>
                      <label htmlFor={`${uid}-seed`} className="block text-sm font-medium">Weight of seed to treat (kg)</label>
                      <input id={`${uid}-seed`} type="text" inputMode="decimal" autoComplete="off" value={seedKg} onChange={(e) => setSeedKg(e.target.value)} placeholder="e.g. 25" className={cn("mt-1.5 h-14 w-full rounded-xl border bg-background px-4 text-center text-2xl font-bold tabular-nums", FOCUS)} />
                      <p className="mt-2 min-h-5 text-sm text-muted-foreground">The label rate is per 100 kg of seed.</p>
                    </div>
                  ) : (
                  <>
                  <div role="radiogroup" aria-label="Area unit" className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1 min-[400px]:grid-cols-5">
                    {AREA_UNITS.map((u) => (
                      <button key={u} type="button" role="radio" aria-checked={unit === u} onClick={() => changeUnit(u)} className={cn("min-h-12 rounded-lg px-1 text-xs font-semibold sm:text-sm", FOCUS, "transition-colors duration-200 motion-reduce:transition-none", unit === u ? "bg-card text-primary-ink shadow-sm" : "text-muted-foreground hover:text-foreground")}>
                        {AREA_UNIT_LABELS[u].one}
                      </button>
                    ))}
                  </div>
                  <label htmlFor={`${uid}-area`} className="mt-4 block text-sm font-medium">Field size in {unitLabel(unit)}</label>
                  <div className="mt-1.5 flex items-center gap-2">
                    <button type="button" aria-label="Decrease area" onClick={() => bump(-areaStep)} className={cn("flex size-14 shrink-0 items-center justify-center rounded-xl border bg-background", PRESS, FOCUS)}><Minus className="size-5" aria-hidden="true" /></button>
                    <input id={`${uid}-area`} type="text" inputMode="decimal" autoComplete="off" value={areaText} onChange={(e) => { setAreaText(e.target.value); setAreaTouched(true); }} onBlur={() => setAreaTouched(true)}
                      placeholder="e.g. 2" aria-invalid={areaError ? true : undefined} aria-describedby={areaError ? `${uid}-area-err` : `${uid}-area-eq`}
                      className={cn("h-14 min-w-0 flex-1 rounded-xl border bg-background px-4 text-center text-2xl font-bold tabular-nums", FOCUS, areaError && "border-destructive")} />
                    <button type="button" aria-label="Increase area" onClick={() => bump(areaStep)} className={cn("flex size-14 shrink-0 items-center justify-center rounded-xl border bg-background", PRESS, FOCUS)}><Plus className="size-5" aria-hidden="true" /></button>
                  </div>
                  {areaError ? <p id={`${uid}-area-err`} role="alert" className="mt-2 min-h-10 text-sm sm:min-h-5 text-destructive">{areaError}</p> : <p id={`${uid}-area-eq`} className="mt-2 min-h-10 text-sm sm:min-h-5 tabular-nums text-muted-foreground">{equivalent ? `Same as ${equivalent}` : "Type a number, or tap a size below."}</p>}
                  <div className="mt-3 flex flex-wrap gap-2" aria-label="Quick sizes">
                    {presets.map((v) => (
                      <button key={v} type="button" onClick={() => { setAreaText(String(v)); setAreaTouched(true); }} className={cn("min-h-11 rounded-full border bg-background px-4 text-sm font-semibold", PRESS, FOCUS, areaText.trim() === String(v) && "border-primary-ink bg-primary/15")}>
                        {v} {AREA_UNIT_LABELS[unit][v === 1 ? "one" : "many"]}
                      </button>
                    ))}
                  </div>
                  </>
                  )}

                  {config && config.methods.length > 1 ? (
                    <div className="mt-5">
                      <p id={`${uid}-method`} className="text-sm font-medium">How will you apply it?</p>
                      <div role="radiogroup" aria-labelledby={`${uid}-method`} className="mt-1.5 flex flex-wrap gap-2">
                        {config.methods.map((m) => (
                          <button key={m} type="button" role="radio" aria-checked={effectiveMethod === m} onClick={() => setMethod(m as DoseMethod)} className={cn("min-h-11 rounded-full border bg-background px-4 text-sm font-semibold", PRESS, FOCUS, effectiveMethod === m && "border-primary-ink bg-primary/15")}>
                            {METHOD_LABELS[m as DoseMethod] ?? m}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}
                  {config?.waterLitersPerAcre && effectiveMethod === "foliar" ? (<>
                    <div className="mt-5 grid gap-4 sm:grid-cols-2">
                      <div>
                        <p id={`${uid}-tank`} className="text-sm font-medium">Your spray tank</p>
                        <div role="radiogroup" aria-labelledby={`${uid}-tank`} className="mt-1.5 flex flex-wrap gap-2">
                          {TANK_SIZES_LITERS.map((t) => (
                            <button key={t} type="button" role="radio" aria-checked={tank === t} onClick={() => setTank(t)} className={cn("min-h-11 rounded-full border bg-background px-4 text-sm font-semibold tabular-nums", PRESS, FOCUS, tank === t && "border-primary-ink bg-primary/15")}>{t} L</button>
                          ))}
                        </div>
                        {/* F-2755: the farmer's own tank size (any 5-1000 L, one decimal) when no preset matches. */}
                        <label htmlFor={`${uid}-tank-other`} className="mt-3 block text-sm text-muted-foreground">Other tank size (litres)</label>
                        <input id={`${uid}-tank-other`} type="text" inputMode="decimal" autoComplete="off" value={tankOtherText} onChange={(e) => {
                          const v = e.target.value;
                          setTankOtherText(v);
                          const n = Number(v.trim());
                          if (v.trim() !== "" && isValidTankLiters(n)) setTank(n);
                        }} placeholder="e.g. 14 or 22.5" className={cn("mt-1.5 h-11 w-full rounded-xl border bg-background px-4 text-base tabular-nums", FOCUS)} />
                      </div>
                      <div>
                        <label htmlFor={`${uid}-water`} className="text-sm font-medium">Spray water per acre (litres)</label>
                        <input id={`${uid}-water`} type="text" inputMode="decimal" autoComplete="off" value={waterText} onChange={(e) => setWaterText(e.target.value)} placeholder={`${config.waterLitersPerAcre} (store default)`} className={cn("mt-1.5 h-12 w-full rounded-xl border bg-background px-4 text-base tabular-nums", FOCUS)} />
                      </div>
                    </div>
                    {mixCandidates.length > 0 ? (
                      <div className="mt-5">
                        <p id={`${uid}-mix`} className="text-sm font-medium">Spray another product in the same tank</p>
                        <div role="group" aria-labelledby={`${uid}-mix`} className="mt-1.5 flex flex-wrap gap-2">
                          {mixCandidates.map((c) => {
                            const on = mixIds.includes(c.productId);
                            return (
                              <button key={c.productId} type="button" aria-pressed={on} disabled={!on && mixIds.length >= MAX_MIX_PRODUCTS - 1} onClick={() => setMixIds(on ? mixIds.filter((x) => x !== c.productId) : [...mixIds, c.productId])} className={cn("min-h-11 rounded-full border bg-background px-4 text-sm font-semibold disabled:opacity-50", PRESS, FOCUS, on && "border-primary-ink bg-primary/15")}>{on ? <Check className="mr-1 inline size-4" aria-hidden="true" /> : <Plus className="mr-1 inline size-4" aria-hidden="true" />}{c.productName}</button>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}
                  </>) : null}
                </StepCard>
              </ol>
            </div>

            {sheetModal ? <div role="presentation" aria-hidden="true" onClick={() => { setSheetOpen(false); peekRef.current?.focus(); }} className="fixed inset-0 z-[54] bg-black/50 lg:hidden print:hidden" /> : null}
            <aside
              ref={asideRef}
              aria-label="Your dose"
              {...(sheetModal ? { role: "dialog", "aria-modal": true } : {})}
              className={cn(
                "min-w-0 lg:sticky lg:top-28 lg:max-h-[calc(100svh-8rem)] lg:overflow-y-auto lg:rounded-3xl print:static",
                hasResult && "lg:h-[calc(100svh-8rem)]",
                hasResult && "max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-50 max-lg:max-h-[88svh] max-lg:overflow-y-auto max-lg:rounded-t-3xl max-lg:bg-card max-lg:shadow-[0_-12px_40px_-12px_rgba(0,0,0,0.35)] max-lg:transition-transform max-lg:duration-300 motion-reduce:transition-none print:!static print:!translate-y-0 print:!max-h-none print:!overflow-visible",
                hasResult && !sheetOpen && "max-lg:translate-y-[calc(100%-4.75rem)]",
                sheetModal && "max-lg:z-[55]"
              )}
            >
              {hasResult ? (
                <button ref={peekRef} type="button" aria-expanded={sheetOpen} aria-controls={`${uid}-sheet`} onClick={() => setSheetOpen((o) => !o)} className={cn("sticky top-0 z-10 flex h-[4.75rem] w-full items-center gap-3 rounded-t-3xl bg-primary-glass pl-5 pr-20 text-left text-white lg:hidden print:hidden", FOCUS)}>
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-semibold uppercase tracking-[0.12em]">{refusal ? "No dose to show" : "Your dose"}</span>
                    {sheetOpen ? null : <span className="block truncate text-xl font-extrabold tabular-nums">{plan ? plan.headline : "Tap for details"}</span>}
                  </span>
                  <span className="sr-only">{sheetOpen ? "Close details" : "Open details"}</span>
                  {sheetOpen ? <X className="size-6 shrink-0" aria-hidden="true" /> : <ChevronUp className="size-6 shrink-0" aria-hidden="true" />}
                </button>
              ) : null}
              {/* one short announcement instead of re-reading the whole panel on every keystroke */}
              <p className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-testid="dose-announce">{plan ? `Dose for ${config?.productName ?? "this product"}: ${plan.headline}${plan.packs ? `, ${plan.overPackLimit ? "more than " + MAX_PACKS : plan.packs} packs to buy` : ""}.` : refusal ? refusal.message : ""}</p>
              <div id={`${uid}-sheet`} {...(!isDesktop && !sheetOpen && hasResult ? { inert: true } : {})}>
                {needsChoice && refusal ? (
                  <section key="needs-choice" data-testid="dose-needs-choice" className="sf-fade-up flex flex-col gap-2 rounded-3xl border border-primary/30 bg-card p-6 shadow-sm">
                    <p className="flex items-center gap-2 text-lg font-semibold"><Sprout className="size-5 shrink-0 text-primary-ink" aria-hidden="true" />One more choice</p>
                    <p className="text-sm text-muted-foreground">{refusal.message}</p>
                    <button type="button" onClick={() => { setOpen(3); setSheetOpen(false); setTimeout(() => document.getElementById(`${uid}-s3-body`)?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" }), 120); }} className={cn("mt-2 inline-flex min-h-11 items-center gap-2 self-start rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground", PRESS, FOCUS)}>Choose it now<ChevronDown className="size-4 -rotate-90" aria-hidden="true" /></button>
                  </section>
                ) : refusal && config ? (
                  <section key="refused" data-testid="dose-refused" className="sf-fade-up rounded-3xl border border-warning/60 bg-card p-6 shadow-sm">
                    <p className="flex items-center gap-2 text-lg font-semibold"><ShieldAlert className="size-5 shrink-0 text-primary-ink" aria-hidden="true" />No dose to show</p>
                    <p className="mt-2 text-sm text-muted-foreground">{refusal.message}</p>
                    {refusal.code === "unverified" ? <Link href="/#contact" className={cn("mt-3 inline-flex min-h-11 items-center rounded-lg px-1 text-sm font-semibold text-primary-ink underline-offset-4 hover:underline", FOCUS)}>Contact the store</Link> : null}
                  </section>
                ) : plan && config && crop && severity ? (
                  <section key="result" data-testid="dose-result" className="sf-fade-up overflow-hidden rounded-3xl border border-primary/30 bg-card shadow-lg">
                    <p className="hidden px-5 pt-4 text-sm font-semibold print:block">{storeName}: dose plan, {new Date().toISOString().slice(0, 10)}</p>
                    <div className="bg-primary-glass px-5 py-5 text-white">
                      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-white">{METHOD_LABELS[plan.method]}: {config.productName}</p>
                      <p className="mt-2 flex h-[3.75rem] items-baseline gap-2 overflow-hidden whitespace-nowrap tabular-nums" data-testid="dose-quantity">
                        <span className="inline-block min-w-[4.5ch] text-right text-5xl font-extrabold tracking-tight sm:text-6xl">{plan.total.tiny ? `< ${plan.total.value}` : plan.total.value}</span>
                        <span className="text-2xl font-bold">{plan.total.unit}</span>
                      </p>
                      <p className="mt-1 line-clamp-2 h-10 text-sm text-white">for {isSeed ? `${seedKg.trim()} kg of seed` : `${areaText.trim()} ${unitLabel(unit)}`} of {crop.name} · {SEVERITY_LABELS[severity].toLowerCase()} problem{plan.stage ? ` · ${plan.stage}` : ""}{plan.target ? ` · ${plan.target}` : ""}</p>
                      {/* reserved two-line slot: the first note shows here without moving anything; every note is listed in full below */}
                      <p className="mt-2 line-clamp-2 min-h-10 text-sm font-medium text-white" aria-hidden="true" data-testid="dose-hero-note">{plan.warnings[0]?.message ?? (plan.tank ? `Mix ${qtyText(plan.tank.perTank)} in each ${plan.tank.liters} L tank, ${plan.tank.tanks} tank${plan.tank.tanks === 1 ? "" : "s"} for the field.` : `${qtyText(plan.perAcre)} ${plan.basis === "seed" ? "per 100 kg of seed" : "per acre"}.`)}</p>
                      <span className="sr-only">Total {plan.headline}</span>
                    </div>

                    <div className="flex flex-col gap-4 p-5">
                      {restricted ? (
                        <div className="-order-4 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm" data-testid="dose-licence">
                          <p className="font-semibold">Restricted-use product</p>
                          <p className="mt-0.5">This product may only be bought and applied by a licensed or trained applicator, as your local rules require.</p>
                          <label className="mt-2 flex min-h-11 items-start gap-2 font-medium"><input type="checkbox" className="mt-1 size-4" checked={licenceAck} onChange={(e) => setLicenceAck(e.target.checked)} />I am allowed to buy and use this product.</label>
                        </div>
                      ) : null}
                      {plan.warnings.map((w) => (
                        <p key={w.code} role="alert" className="order-last flex items-start gap-2 rounded-xl border border-warning/50 bg-warning/20 p-3 text-sm text-foreground"><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{w.message}</p>
                      ))}
                      <ul className="m-0 grid list-none gap-3 p-0" aria-label="Dose details">
                        <Fact icon={<Calculator className="size-5" />} label={plan.basis === "seed" ? "Per 100 kg of seed" : "Per acre"} value={qtyText(plan.perAcre)} />
                        {plan.tank ? (
                          <>
                            <Fact icon={<Droplets className="size-5" />} label={`Mix in each ${plan.tank.liters} L tank`} value={qtyText(plan.tank.perTank)} note={`${plan.tank.tanks} tank${plan.tank.tanks === 1 ? "" : "s"} for the field (${plan.tank.waterTotal} of water)`} />
                            <Fact icon={<Droplets className="size-5" />} label={plan.tank.lastTank ? `Last tank (${plan.tank.lastTank.water})` : "Last tank"} value={plan.tank.lastTank ? qtyText(plan.tank.lastTank.amount) : "Full tank"} />
                            <li className="flex items-center justify-center gap-3" aria-hidden="true"><TankFigure tanks={plan.tank.tanks} lastFraction={plan.tank.lastFraction} />{plan.tank.tanks > 6 ? <span className="text-sm font-semibold tabular-nums text-muted-foreground">x {plan.tank.tanks}</span> : null}</li>
                          </>
                        ) : null}
                        {plan.applications ? <Fact icon={<Repeat className="size-5" />} label="Applications" value={`${plan.applications}${plan.intervalDays ? `, every ${plan.intervalDays} days` : ""}`} note={plan.maxApplications ? `Label allows at most ${plan.maxApplications} per season` : undefined} /> : plan.intervalDays ? <Fact icon={<Timer className="size-5" />} label="Apply again after" value={`${plan.intervalDays} days`} /> : null}
                        {plan.preHarvestDays !== null ? <Fact icon={<CalendarClock className="size-5" />} label="Last application before harvest" value={`${plan.preHarvestDays} days`} /> : null}
                        {plan.reentryHours !== null ? <Fact icon={<Timer className="size-5" />} label="Keep out of the field for" value={`${plan.reentryHours} hours`} /> : null}
                      </ul>

                      {mixPlans.length > 0 ? (
                        <div className="rounded-xl border p-3 text-sm" data-testid="dose-mix">
                          <p className="font-semibold">Tank mix: one {plan.tank?.liters} L tank</p>
                          {mixConflicts.map((c) => <p key={c.message} role="alert" className="mt-2 flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-2"><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{c.message}</p>)}
                          <ul className="m-0 mt-2 flex list-none flex-col gap-1 p-0">
                            <li className="flex justify-between gap-2"><span>{config.productName}</span><span className="font-semibold tabular-nums">{plan.tank ? qtyText(plan.tank.perTank) : ""}</span></li>
                            {mixPlans.map((m) => (
                              <li key={m.config.productId} className="flex justify-between gap-2"><span>{m.config.productName}</span><span className="font-semibold tabular-nums">{m.plan?.tank ? `${qtyText(m.plan.tank.perTank)} · ${m.plan.packs ?? "?"} pack${m.plan.packs === 1 ? "" : "s"}` : m.message}</span></li>
                            ))}
                          </ul>
                          <p className="mt-2 text-xs text-muted-foreground">{MIX_DISCLAIMER}</p>
                        </div>
                      ) : null}

                      <details ref={workingRef} className="group rounded-xl bg-muted/60 p-3 text-sm" data-testid="dose-breakdown">
                        <summary className={cn("flex min-h-11 cursor-pointer items-center font-semibold", FOCUS)}>Show working</summary>
                        <ol className="m-0 mt-2 flex list-none flex-col gap-2 p-0">
                          {plan.working.map((l) => (
                            <li key={l.label}><span className="font-medium">{l.label}:</span> <span className="text-muted-foreground">{l.formula} = </span><span className="font-semibold tabular-nums">{l.result}</span></li>
                          ))}
                        </ol>
                        {config.description ? <p className="mt-2 text-foreground">{config.description}</p> : null}
                      </details>

                      <div className="flex gap-3 rounded-xl border border-primary/25 bg-primary/5 p-3 text-sm">
                        <ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary-ink" aria-hidden="true" />
                        <div className="flex flex-col gap-1.5">
                          <p className="font-semibold">Stay safe</p>
                          <p className="text-muted-foreground">{config.ppeNotes || "Wear gloves, a mask and long sleeves when you mix and spray. Keep children and animals away."}</p>
                          {config.mixingNotes ? <p className="text-muted-foreground"><span className="font-medium text-foreground">Mixing: </span>{config.mixingNotes}</p> : null}
                          {config.storageNotes ? <p className="text-muted-foreground"><span className="font-medium text-foreground">Storage and disposal: </span>{config.storageNotes}</p> : null}
                        </div>
                      </div>

                      <p className="hidden text-sm print:block" data-testid="dose-print-packs">{plan.packs ? `Packs to buy: ${plan.overPackLimit ? "more than " + MAX_PACKS : plan.packs}${plan.packSize ? ` (1 pack = ${qtyText(plan.packSize)})` : ""}${plan.leftover && plan.leftover.value !== "0" && !plan.overPackLimit ? `, ${qtyText(plan.leftover)} left over` : ""}` : "Pack size not set by the store."}</p>
                      <div className="-order-2 rounded-2xl border bg-background p-4 print:hidden">
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold">{plan.packs ? "Packs to buy" : "Units to buy"}</p>
                            {/* four fixed single-purpose lines: the block's height never depends on the numbers, so the button below never moves */}
                            <div className="h-[4.5rem] text-xs text-muted-foreground" data-testid="dose-pack-lines">
                              {plan.packs && plan.packSize ? (
                                <>
                                  <span className="block h-[1.125rem]">1 pack = {qtyText(plan.packSize)}</span>
                                  <span className="block h-[1.125rem]">Need {plan.overPackLimit ? `more than ${MAX_PACKS}` : plan.packs} for one application</span>
                                  <span className="block h-[1.125rem]">{plan.leftover && plan.leftover.value !== "0" && !plan.overPackLimit ? `${qtyText(plan.leftover)} left over` : " "}</span>
                                  <span className="block h-[1.125rem]">{plan.seasonPacks && plan.seasonPacks !== plan.packs ? `${plan.seasonPacks} for all ${plan.applications} applications` : " "}</span>
                                </>
                              ) : <span className="block">This product has no pack size set. Choose how many on its product page.</span>}
                            </div>
                          </div>
                          <div role="group" aria-label="Number of packs" className="inline-flex shrink-0 items-center rounded-xl border bg-card">
                            <button type="button" aria-label="Fewer packs" disabled={packs <= 1} onClick={() => setUnits(Math.max(1, packs - 1))} className={cn("inline-flex size-12 items-center justify-center rounded-l-xl disabled:opacity-40", FOCUS)}><Minus className="size-4" aria-hidden="true" /></button>
                            <span className="min-w-10 text-center text-lg font-bold tabular-nums" aria-live="polite">{packs}</span>
                            <button type="button" aria-label="More packs" disabled={packs >= MAX_PACKS} onClick={() => setUnits(Math.min(MAX_PACKS, packs + 1))} className={cn("inline-flex size-12 items-center justify-center rounded-r-xl disabled:opacity-40", FOCUS)}><Plus className="size-4" aria-hidden="true" /></button>
                          </div>
                        </div>
                        <p role="status" className="mt-2 h-5 text-sm text-warning-ink" data-testid="dose-stock-slot">{lowStock === null ? "" : lowStock > 0 ? `Only ${lowStock} in stock right now.` : "Out of stock right now."}</p>
                        {packs < recommendedPacks ? <p className="mt-2 text-sm text-warning-ink" data-testid="dose-fewer-packs">This is less than your field needs ({recommendedPacks} {recommendedPacks === 1 ? "pack" : "packs"}). Using less product than the plan means a weaker mix.</p> : null}
                        <button type="button" onClick={onAddToCart} disabled={pending || !canAdd || !online} aria-busy={pending}
                          className={cn("mt-3 inline-flex h-14 w-full items-center justify-start gap-2 rounded-xl bg-primary px-6 text-base font-bold text-primary-foreground shadow-md hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-70", PRESS, FOCUS)}>
                          {pending ? <Loader2 className="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : justAdded ? <Check className="size-5" aria-hidden="true" /> : <ShoppingCart className="size-5" aria-hidden="true" />}
                          {pending ? "Adding to cart..." : justAdded ? "Added to cart" : `Add ${packs} ${packs === 1 ? "pack" : "packs"}${mixPlans.length > 0 ? ` + ${mixPlans.length} more` : ""} to cart`}{!justAdded && plan.costMinor !== null && config.currency && units === null ? ` · ${formatMoneyMinor(plan.costMinor, config.currency)}` : ""}
                        </button>
                        {pending && slowAdd ? <p role="status" className="mt-2 animate-in fade-in-0 text-sm text-muted-foreground duration-300 motion-reduce:animate-none">Still adding to your cart. Your connection looks slow, so please keep this page open.</p> : null}
                        {restricted && !licenceAck ? <p className="mt-2 text-xs text-muted-foreground">Confirm the licence notice above to add this product.</p> : null}
                        {justAdded && <Link href="/cart" className={cn("mt-2 inline-flex min-h-11 items-center rounded text-sm font-semibold text-primary-ink underline-offset-4 hover:underline", FOCUS)}>View cart</Link>}
                      </div>

                      <div className="grid grid-cols-2 gap-2 print:hidden sm:grid-cols-4">
                        <a href={`https://wa.me/?text=${encodeURIComponent(`${summaryText}\n${shareUrl()}`)}`} target="_blank" rel="noopener noreferrer" className={cn(btn, PRESS, FOCUS)}><MessageCircle className="size-4" aria-hidden="true" />WhatsApp</a>
                        <button type="button" onClick={onShare} className={cn(btn, PRESS, FOCUS)}><Share2 className="size-4" aria-hidden="true" />Share</button>
                        <button type="button" onClick={onCopy} className={cn(btn, PRESS, FOCUS)}><Copy className="size-4" aria-hidden="true" />Copy</button>
                        <button type="button" onClick={() => window.print()} className={cn(btn, PRESS, FOCUS)}><Printer className="size-4" aria-hidden="true" />Print / PDF</button>
                      </div>

                      <p className="text-xs text-muted-foreground" data-testid="dose-disclaimer">
                        Guidance from {config.guidanceSource}{config.guidanceVersion ? `, ${config.guidanceVersion}` : ""}, checked by {storeName} on {config.guidanceVerifiedAt ? new Date(config.guidanceVerifiedAt).toISOString().slice(0, 10) : ""}. This is an estimate to help you plan, not a prescription. Always read the product label and follow it; the label overrides this tool. Dose unit: {DOSAGE_UNIT_SYMBOLS[config.baseDoseUnit]} per acre.
                      </p>
                    </div>
                  </section>
                ) : (
                  <section key="placeholder" data-testid="dose-placeholder" className="flex flex-col items-center justify-center gap-4 rounded-3xl border border-dashed bg-card p-6 text-center lg:min-h-[36rem]">
                    <span className="flex size-16 items-center justify-center rounded-full bg-primary/10 text-primary-ink"><Calculator className="size-8" aria-hidden="true" /></span>
                    <div>
                      <p className="text-lg font-semibold">Your dose will appear here</p>
                      <p className="mt-1 text-sm text-muted-foreground">{remaining.length > 0 ? `Still to choose: ${remaining.join(", ")}.` : "Check the field size to see your dose."} You can change any answer later.</p>
                    </div>
                    <ul className="m-0 flex list-none flex-col gap-2 p-0 text-left text-sm">
                      {(["Crop", "Product", "How bad", "Field size"] as const).map((label, i) => (
                        <li key={label} className="flex items-center gap-2">
                          <span className={cn("flex size-6 items-center justify-center rounded-full text-xs font-bold", done[(i + 1) as 1 | 2 | 3 | 4] ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")} aria-hidden="true">{done[(i + 1) as 1 | 2 | 3 | 4] ? <Check className="size-3.5" /> : i + 1}</span>
                          <span className={done[(i + 1) as 1 | 2 | 3 | 4] ? "text-foreground" : "text-muted-foreground"}>{label}<span className="sr-only">{done[(i + 1) as 1 | 2 | 3 | 4] ? " done" : " still to do"}</span></span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </div>
            </aside>
          </div>
        )}
      </Container>

    </div>
  );
}

function Fact({ icon, label, value, note }: { icon: React.ReactNode; label: string; value: string; note?: string }) {
  // fixed height + single-line truncation: a longer number or note can never change the row height (no layout shift while typing)
  return (
    <li className="flex h-[4.25rem] items-center gap-3 overflow-hidden rounded-xl border bg-background p-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary-ink" aria-hidden="true">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm text-muted-foreground">{label}</span>
        <span className="block h-4 truncate text-xs text-muted-foreground">{note ?? " "}</span>
      </span>
      <span className="shrink-0 whitespace-nowrap text-right text-lg font-bold tabular-nums">{value}</span>
    </li>
  );
}
