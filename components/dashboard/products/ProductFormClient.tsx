"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "@/lib/toast";
import { Loader2, ImagePlus, ImageOff, X, FileText, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card } from "@/components/ui/card";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { UnsavedChangesGuard } from "@/components/shared/UnsavedChangesGuard";
import { FormSectionCard, StickySaveBar } from "@/components/dashboard/forms/FormCards";
import { useFormErrors } from "@/components/dashboard/forms/useFormErrors";
import { Field, FieldError, FieldHint, useFocusFirstInvalid } from "@/components/dashboard/ui/Field";
import { CurrencyInput } from "@/components/dashboard/ui/CurrencyInput";
import { Stepper } from "@/components/dashboard/ui/Stepper";
import { Combobox } from "@/components/dashboard/ui/Combobox";
import { SwitchField, CheckboxField } from "@/components/dashboard/ui/ChoiceFields";
import { NativeSelect } from "@/components/shared/NativeSelect";
import { formatMinor, fromMinor, toMinor } from "@/lib/orders/money";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { ReviewsModerationTab } from "./ReviewsModerationTab";
import { RevealGroup, RevealItem, FOCUS_RING } from "./catalog-ui";
import { ProductFormSkeleton } from "./ProductFormSkeleton";

const PRODUCT_FIELD_MAP = { invalid_sku_format: "sku", sku_conflict: "sku", duplicate_sku: "sku" };

function FormSection({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <FormSectionCard id={"product-section-" + title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")} title={title} description={description}>
      {children}
    </FormSectionCard>
  );
}

interface CategoryOption {
  id: string;
  name: string;
}

/** Form state. Price is an INTEGER in minor units (cents) end to end; it only becomes a major-unit number in the request body. */
export interface ProductFormValue {
  id?: string;
  name: string;
  description: string;
  categoryId: string;
  priceMinor: number | null;
  /** False while the price field holds text that cannot be an amount. */
  priceValid: boolean;
  currency: string;
  images: string[];
  stock: number;
  lowStockThreshold: string;
  sku: string;
  roleTag: string; // "" = none
  regulatoryClass: "general_use" | "restricted_use";
  approvedLabelUrl: string;
  requiresApplicatorCredential: boolean;
  stockExpiryDate: string;
  lotNumber: string;
  maxQtyPerOrder: string;
  maxQtyPer30Days: string;
  dangerousGoods: boolean;
  packLabel: string;
  packSize: string;
  targetCrops: string;
  packUnit: string;
  minQtyPerOrder: string;
  qtyStep: string;
  taxCode: string;
  costPrice: string;
  activeIngredient: string;
  formulation: string;
  registrationNumber: string;
  registrationCountry: string;
  isActive: boolean;
}

const EMPTY_VALUE: ProductFormValue = {
  name: "",
  description: "",
  categoryId: "",
  priceMinor: null,
  priceValid: true,
  currency: "USD",
  images: [],
  stock: 0,
  lowStockThreshold: "",
  sku: "",
  roleTag: "",
  regulatoryClass: "general_use",
  approvedLabelUrl: "",
  requiresApplicatorCredential: false,
  stockExpiryDate: "",
  lotNumber: "",
  maxQtyPerOrder: "",
  maxQtyPer30Days: "",
  dangerousGoods: false,
  packLabel: "",
  packSize: "",
  targetCrops: "",
  packUnit: "",
  minQtyPerOrder: "",
  qtyStep: "",
  taxCode: "",
  costPrice: "",
  activeIngredient: "",
  formulation: "",
  registrationNumber: "",
  registrationCountry: "",
  isActive: true,
};

const ROLE_TAG_ITEMS = [
  { value: "", label: "None" },
  { value: "pest", label: "Pest" },
  { value: "fungal", label: "Fungal" },
  { value: "growth", label: "Growth" },
  { value: "weed", label: "Weed" },
  { value: "unknown", label: "Unknown" },
];
const REGULATORY_ITEMS = [
  { value: "general_use", label: "General use" },
  { value: "restricted_use", label: "Restricted use" },
];

function countWords(s: string): number {
  return s.trim().split(/\s+/).filter(Boolean).length;
}

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/** A currency code Intl accepts; anything else (half-typed "US") falls back to USD for display only. */
function displayCurrency(code: string): string {
  if (!/^[A-Z]{3}$/.test(code)) return "USD";
  try {
    new Intl.NumberFormat("en-US", { style: "currency", currency: code });
    return code;
  } catch {
    return "USD";
  }
}

/** Image tile that degrades to a placeholder when the URL fails to load (blocked, deleted, 404). */
function ImageTile({ src, alt }: { src: string; alt: string }) {
  const [broken, setBroken] = useState(false);
  if (broken) {
    return (
      <div role="img" aria-label={`${alt} (image failed to load)`} className="flex h-full w-full items-center justify-center bg-muted text-muted-foreground">
        <ImageOff className="size-5" aria-hidden="true" />
      </div>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element -- remote Cloudinary origin
  return <img src={src} alt={alt} loading="lazy" onError={() => setBroken(true)} className="h-full w-full object-cover" />;
}

const MAX_IMAGES = 12;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

interface ProductFormClientProps {
  initial?: ProductFormValue;
  productId?: string; // present only in edit mode — enables the Reviews tab
  timezone?: string; // tenant IANA timezone, for review dates
}

// Module 6.4 — the shared create/edit form, used by both /dashboard/products/new and
// /dashboard/products/[id]/edit. 2-column layout on lg: (lg:grid-cols-3, fields in
// lg:col-span-2, a sticky image/preview card in lg:col-span-1), single column below lg.
// Built on the dashboard form kit (Field, CurrencyInput, Stepper, Combobox, SwitchField).
export function ProductFormClient({ initial, productId, timezone }: ProductFormClientProps) {
  const router = useRouter();
  const isEdit = !!productId;
  const [value, setValue] = useState<ProductFormValue>(initial ?? EMPTY_VALUE);
  // Unsaved-changes protection: baseline = the form as first shown (blank for create, as loaded for edit).
  const [baseline, setBaseline] = useState<string | null>(() => (isEdit && !initial ? null : JSON.stringify(value)));
  const [saved, setSaved] = useState(false);
  const productErrors = useFormErrors(PRODUCT_FIELD_MAP);
  const fieldErrors = productErrors.fields;
  const [loadingProduct, setLoadingProduct] = useState(isEdit && !initial);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [storageUsed, setStorageUsed] = useState<number | null>(null);
  const [storageCap, setStorageCap] = useState<number | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadingLabel, setUploadingLabel] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [largePriceMsg, setLargePriceMsg] = useState<string | null>(null); // F-1326
  const confirmLargeRef = useRef(false);
  // Edit mode only: why the product could not be shown (a deleted/foreign id is a 404, not a blank form).
  const [loadFailure, setLoadFailure] = useState<null | "notfound" | "error">(null);
  const [tab, setTab] = useState<"details" | "reviews">("details");
  const { formRef, requestFocus } = useFocusFirstInvalid<HTMLFormElement>();

  useEffect(() => {
    const timeout = setTimeout(async () => {
      try {
        const res = await fetch("/api/dashboard/products");
        const body = await res.json().catch(() => null);
        if (body?.categories) setCategories(body.categories);
      } catch {
        // category list failing to load is non-fatal for an edit in progress; the select will
        // just show no options and the existing categoryId stays selected-but-unlisted.
      } finally {
        setCategoriesLoading(false);
      }
      try {
        const res = await fetch("/api/dashboard/account/storage-usage");
        if (res.ok) {
          const body = await res.json();
          setStorageUsed(body.usedBytes ?? null);
          setStorageCap(body.capBytes ?? null);
        }
      } catch {
        // storage usage is a UX pre-check convenience only — the real gate is server-side on
        // the upload route itself, so a failure to fetch it here never blocks the form.
      }
      if (isEdit && !initial && productId) {
        try {
          const res = await fetch(`/api/dashboard/products/${productId}`);
          const body = await res.json().catch(() => null);
          if (res.ok && body?.product) {
            const p = body.product;
            const loaded: ProductFormValue = {
              id: p.id,
              name: p.name,
              description: p.description,
              categoryId: p.categoryId,
              priceMinor: toMinor(Number(p.price), p.currency),
              priceValid: true,
              currency: p.currency,
              images: p.images ?? [],
              stock: Number(p.stock) || 0,
              lowStockThreshold: p.lowStockThreshold === null || p.lowStockThreshold === undefined ? "" : String(p.lowStockThreshold),
              sku: p.sku ?? "",
              roleTag: p.roleTag ?? "",
              regulatoryClass: p.regulatoryClass,
              approvedLabelUrl: p.approvedLabelUrl ?? "",
              requiresApplicatorCredential: p.requiresApplicatorCredential ?? false,
              stockExpiryDate: p.stockExpiryDate ? String(p.stockExpiryDate).slice(0, 10) : "",
              lotNumber: p.lotNumber ?? "",
              maxQtyPerOrder: p.maxQtyPerOrder ? String(p.maxQtyPerOrder) : "",
              maxQtyPer30Days: p.maxQtyPer30Days ? String(p.maxQtyPer30Days) : "",
              dangerousGoods: p.dangerousGoods === true,
              packLabel: p.packLabel ?? "",
              packSize: p.packSize != null ? String(Number(p.packSize)) : "",
              targetCrops: Array.isArray(p.targetCrops) ? p.targetCrops.join(", ") : "",
              packUnit: p.packUnit ?? "",
              minQtyPerOrder: p.minQtyPerOrder ? String(p.minQtyPerOrder) : "",
              qtyStep: p.qtyStep ? String(p.qtyStep) : "",
              taxCode: p.taxCode ?? "",
              costPrice: p.costPrice == null ? "" : String(p.costPrice),
              activeIngredient: p.activeIngredient ?? "",
              formulation: p.formulation ?? "",
              registrationNumber: p.registrationNumber ?? "",
              registrationCountry: p.registrationCountry ?? "",
              isActive: p.isActive,
            };
            setValue(loaded);
            setBaseline(JSON.stringify(loaded));
          } else {
            setLoadFailure(res.status === 404 ? "notfound" : "error");
          }
        } catch {
          setLoadFailure("error");
        } finally {
          setLoadingProduct(false);
        }
      }
    }, 0);
    return () => clearTimeout(timeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId]);

  const dirty = baseline !== null && !saved && JSON.stringify(value) !== baseline;

  const descriptionWordCount = countWords(value.description);
  const isRestricted = value.regulatoryClass === "restricted_use";
  const activeDisabledByLabel = isRestricted && !value.approvedLabelUrl;
  const cur = displayCurrency(value.currency);

  async function handleImageSelect(file: File) {
    if (uploadingImage) return;
    // Fail fast in the browser (same rules the server enforces) instead of uploading a bad file first.
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      toast.error("Only PNG, JPEG or WEBP images are allowed.");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      toast.error(`That image is ${formatBytes(file.size)}. Images must be 5 MB or smaller.`);
      return;
    }
    if (value.images.length >= MAX_IMAGES) {
      toast.error(`A product can have at most ${MAX_IMAGES} images. Remove one to add another.`);
      return;
    }
    // Storage-quota pre-check, client-side, BEFORE the upload — a UX courtesy only; the upload route re-verifies it server-side.
    if (storageUsed !== null && storageCap !== null && storageUsed + file.size > storageCap) {
      toast.error(`Storage limit reached (${formatBytes(storageUsed)}/${formatBytes(storageCap)}) — upgrade your plan or remove unused images to continue.`);
      return;
    }
    setUploadingImage(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/dashboard/products/upload-image", { method: "POST", body: formData });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      setValue((v) => ({ ...v, images: [...v.images, body.url] }));
      setStorageUsed((u) => (u === null ? u : u + file.size));
      toast.success("Image added.");
    } catch (err) {
      toast.error(apiErrorMessage(err, "Image upload failed."));
    } finally {
      setUploadingImage(false);
    }
  }

  async function handleLabelSelect(file: File) {
    if (uploadingLabel) return;
    if (!["image/png", "image/jpeg", "image/webp", "application/pdf"].includes(file.type)) {
      toast.error("Only PDF, PNG, JPEG or WEBP files are allowed for the label.");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      toast.error(`That file is ${formatBytes(file.size)}. The label must be 5 MB or smaller.`);
      return;
    }
    if (storageUsed !== null && storageCap !== null && storageUsed + file.size > storageCap) {
      toast.error(`Storage limit reached (${formatBytes(storageUsed)}/${formatBytes(storageCap)}) — upgrade your plan or remove unused images to continue.`);
      return;
    }
    setUploadingLabel(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/dashboard/products/upload-label", { method: "POST", body: formData });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      setValue((v) => ({ ...v, approvedLabelUrl: body.url }));
      setStorageUsed((u) => (u === null ? u : u + file.size));
      toast.success("Label uploaded.");
    } catch (err) {
      toast.error(apiErrorMessage(err, "Label upload failed."));
    } finally {
      setUploadingLabel(false);
    }
  }

  function removeImage(url: string) {
    setValue((v) => ({ ...v, images: v.images.filter((i) => i !== url) }));
  }
  function makeCover(url: string) {
    setValue((v) => ({ ...v, images: [url, ...v.images.filter((i) => i !== url)] }));
    toast.success("Cover image changed.");
  }

  // Per-field client validation (shown inline once the person has tried to save; server field errors merge on top).
  const errors = useMemo(() => {
    const e: Partial<Record<"name" | "description" | "category" | "price" | "currency" | "images" | "lowStock" | "label", string>> = {};
    if (!value.name.trim()) e.name = "Enter a product name.";
    // Audit C-010: an edit that leaves a legacy short description untouched must still be saveable (the server applies the same exemption).
    let descriptionUnchanged = false;
    if (isEdit && baseline) {
      try {
        descriptionUnchanged = (JSON.parse(baseline) as { description?: string }).description === value.description;
      } catch {
        descriptionUnchanged = false;
      }
    }
    if (descriptionWordCount < 20 && !descriptionUnchanged) e.description = `Write at least 20 words (currently ${descriptionWordCount}).`;
    if (!value.categoryId) e.category = "Choose a category.";
    if (!value.priceValid) e.price = "Enter a valid amount.";
    else if (value.priceMinor === null || value.priceMinor <= 0) e.price = "Price must be greater than zero.";
    if (!/^[A-Z]{3}$/.test(value.currency)) e.currency = "Use a 3-letter currency code, for example USD.";
    if (value.images.length < 1) e.images = "Add at least one image.";
    if (value.lowStockThreshold !== "" && !/^\d{1,7}$/.test(value.lowStockThreshold)) e.lowStock = "Use a whole number of 0 or more, or leave it empty.";
    if (isRestricted && value.isActive && !value.approvedLabelUrl) e.label = "Upload an approved label document before activating a restricted-use product.";
    return e;
  }, [value, descriptionWordCount, isRestricted, isEdit, baseline]);
  const validationError = Object.values(errors)[0] ?? null;
  const show = (k: keyof typeof errors) => (attempted ? errors[k] : undefined);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return; // no double submit (Enter key + click, or a slow network)
    setAttempted(true);
    if (validationError) {
      toast.error(validationError);
      requestFocus(); // first aria-invalid control, after React commits the errors
      return;
    }
    setSubmitting(true);
    productErrors.clear();
    let navigating = false; // after a successful save keep the button busy until the page changes
    try {
      const payload = {
        name: value.name.trim(),
        description: value.description.trim(),
        categoryId: value.categoryId,
        price: fromMinor(value.priceMinor ?? 0, value.currency),
        currency: value.currency,
        images: value.images,
        stock: value.stock,
        lowStockThreshold: value.lowStockThreshold ? Number(value.lowStockThreshold) : null,
        sku: value.sku.trim() || null,
        roleTag: value.roleTag || null,
        regulatoryClass: value.regulatoryClass,
        approvedLabelUrl: value.approvedLabelUrl || null,
        requiresApplicatorCredential: value.requiresApplicatorCredential,
        stockExpiryDate: value.stockExpiryDate || null,
        lotNumber: value.lotNumber.trim() || null,
        maxQtyPerOrder: value.maxQtyPerOrder.trim() ? Number(value.maxQtyPerOrder) : null,
        maxQtyPer30Days: value.maxQtyPer30Days.trim() ? Number(value.maxQtyPer30Days) : null,
        dangerousGoods: value.dangerousGoods,
        packLabel: value.packLabel.trim() || null,
        packSize: value.packSize.trim() ? Number(value.packSize) : null,
        targetCrops: value.targetCrops.split(",").map((c) => c.trim()).filter(Boolean),
        packUnit: value.packUnit || null,
        minQtyPerOrder: value.minQtyPerOrder.trim() ? Number(value.minQtyPerOrder) : null,
        qtyStep: value.qtyStep.trim() ? Number(value.qtyStep) : null,
        taxCode: value.taxCode.trim() || null,
        costPrice: value.costPrice.trim() ? value.costPrice.trim() : null,
        activeIngredient: value.activeIngredient.trim() || null,
        formulation: value.formulation.trim() || null,
        registrationNumber: value.registrationNumber.trim() || null,
        registrationCountry: value.registrationCountry.trim() || null,
        isActive: value.isActive,
        ...(confirmLargeRef.current ? { confirmLargeChange: true } : {}),
      };
      const url = isEdit ? `/api/dashboard/products/${productId}` : "/api/dashboard/products";
      const method = isEdit ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok && body?.error === "large_price_change") {
        setLargePriceMsg(typeof body.message === "string" ? body.message : "This is a large price change. Confirm to save.");
        return;
      }
      if (!res.ok) {
        // Module 14.2: field-level validation errors render inline (SKU format, price...), never as a toast.
        const mapped = productErrors.apply(body, { toastFallback: false });
        if (Object.keys(mapped.fields).length > 0) {
          const inline = ["name", "description", "price", "stock", "sku"] as const;
          if (inline.some((k) => mapped.fields[k])) requestFocus();
          else toast.error(Object.values(mapped.fields)[0]); // a field with no input on this form (e.g. category): never swallow it
          return;
        }
        throw parseApiError(body);
      }
      setSaved(true); // saved: leaving is fine now
      toast.success(isEdit ? "Product updated." : "Product created.");
      if (isEdit && typeof body?.notice === "string") toast.info(body.notice);
      navigating = true;
      router.push("/dashboard/products");
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not save product."));
    } finally {
      if (!navigating) setSubmitting(false);
    }
  }

  if (loadFailure) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-16 text-center">
        <h1 className="text-xl font-semibold">{loadFailure === "notfound" ? "Product not found" : "We could not load this product"}</h1>
        <p className="text-sm text-muted-foreground">
          {loadFailure === "notfound"
            ? "It may have been deleted, or the link is wrong. Head back to your catalog to find it."
            : "Something went wrong while loading it. Check your connection and try again."}
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          {loadFailure === "error" && (
            <Button type="button" onClick={() => window.location.reload()} className="min-h-11">
              Try again
            </Button>
          )}
          <Button render={<Link href="/dashboard/products" />} nativeButton={false} variant={loadFailure === "error" ? "outline" : "default"} className="min-h-11">
            Back to products
          </Button>
        </div>
      </div>
    );
  }

  if (loadingProduct) {
    return <ProductFormSkeleton label="Loading product" />;
  }

  const catOptions = categories.map((c) => ({ value: c.id, label: c.name }));

  return (
    <RevealGroup className="flex flex-col gap-4">
      <UnsavedChangesGuard dirty={dirty} description="You have unsaved changes. Leave without saving?" />
      <RevealItem>
        <PageHeader
          className="pb-0"
          title={isEdit ? "Edit product" : "Add product"}
          description={isEdit ? <span className="block max-w-prose truncate" title={value.name}>{value.name}</span> : "Fill in the details below. A product needs a name, a 20-word description, a category, a price and at least one image."}
          breadcrumbs={[{ label: "Products", href: "/dashboard/products" }, { label: isEdit ? "Edit" : "New" }]}
          actions={
            <Button render={<Link href="/dashboard/products" />} nativeButton={false} variant="outline" className="min-h-11">
              Back to products
            </Button>
          }
        />
      </RevealItem>

      {isEdit && (
        <div role="tablist" aria-label="Product sections" className="flex gap-1 border-b">
          {(["details", "reviews"] as const).map((t) => (
            <button
              key={t}
              id={`product-tab-${t}`}
              type="button"
              role="tab"
              aria-selected={tab === t}
              aria-controls={`product-panel-${t}`}
              tabIndex={tab === t ? 0 : -1}
              onKeyDown={(e) => {
                if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" && e.key !== "Home" && e.key !== "End") return;
                e.preventDefault();
                const next = e.key === "Home" ? "details" : e.key === "End" ? "reviews" : tab === "details" ? "reviews" : "details";
                setTab(next);
                document.getElementById(`product-tab-${next}`)?.focus();
              }}
              onClick={() => setTab(t)}
              className={`min-h-11 px-4 text-sm font-medium capitalize transition-colors ${FOCUS_RING} ${tab === t ? "-mb-px border-b-2 border-primary text-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              {t}
            </button>
          ))}
        </div>
      )}

      <div role={isEdit ? "tabpanel" : undefined} id={`product-panel-${tab}`} aria-labelledby={isEdit ? `product-tab-${tab}` : undefined} className="min-w-0">
      {tab === "reviews" && productId ? (
        <ReviewsModerationTab productId={productId} timezone={timezone} />
      ) : (
        <RevealItem><form ref={formRef} onSubmit={handleSubmit} noValidate className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="flex min-w-0 flex-col gap-6 lg:col-span-2">
            <FormSection title="Basic information" description="What farmers see first on the storefront.">
              <Field label="Name" required error={fieldErrors.name ?? show("name")}>
                {(p) => (
                  <Input
                    {...p}
                    value={value.name}
                    maxLength={200}
                    onChange={(e) => { setValue((v) => ({ ...v, name: e.target.value })); productErrors.clearField("name"); }}
                    className="min-h-11 md:min-h-9"
                  />
                )}
              </Field>

              <Field
                label="Description"
                required
                error={fieldErrors.description ?? show("description")}
                hint={<span className="tabular-nums">{descriptionWordCount} of 20 words minimum</span>}
              >
                {(p) => (
                  <Textarea
                    {...p}
                    value={value.description}
                    onChange={(e) => { setValue((v) => ({ ...v, description: e.target.value })); productErrors.clearField("description"); }}
                    rows={5}
                    placeholder="Minimum 20 words."
                  />
                )}
              </Field>

              <Field label="Category" required error={show("category")}>
                {(p) => (
                  <Combobox
                    {...p}
                    value={value.categoryId || null}
                    onValueChange={(v) => setValue((val) => ({ ...val, categoryId: v ?? "" }))}
                    options={catOptions}
                    loading={categoriesLoading}
                    placeholder={categoriesLoading ? "Loading categories…" : categories.length === 0 ? "No categories yet" : "Search or choose a category"}
                    emptyText="No matching category"
                    listLabel="Categories"
                  />
                )}
              </Field>
            </FormSection>

            <FormSection title="Pricing & inventory" description="Price per unit, in the currency below. Typed amounts are stored exactly, to the cent.">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Price" required error={fieldErrors.price ?? show("price")}>
                  {(p) => (
                    <CurrencyInput
                      {...p}
                      currency={cur}
                      value={value.priceMinor}
                      onValueChange={(minor, valid) => { setValue((v) => ({ ...v, priceMinor: minor, priceValid: valid })); productErrors.clearField("price"); confirmLargeRef.current = false; setLargePriceMsg(null); }}
                    />
                  )}
                </Field>
                {largePriceMsg && (
                  <div role="alert" className="sm:col-span-2 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm" data-testid="large-price-confirm">
                    <p>{largePriceMsg}</p>
                    <Button type="button" size="sm" className="mt-2" disabled={submitting} onClick={() => { confirmLargeRef.current = true; setLargePriceMsg(null); void handleSubmit({ preventDefault() {} } as React.FormEvent); }}>
                      Yes, save this price
                    </Button>
                  </div>
                )}
                <Field label="Currency" hint="3-letter code, for example USD." error={show("currency")}>
                  {(p) => (
                    <Input
                      {...p}
                      value={value.currency}
                      onChange={(e) => setValue((v) => ({ ...v, currency: e.target.value.toUpperCase().replace(/[^A-Z]/g, "") }))}
                      maxLength={3}
                      autoCapitalize="characters"
                      className="min-h-11 uppercase md:min-h-9"
                    />
                  )}
                </Field>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {isEdit ? (
                  // The PATCH route deliberately never writes stock (owned by Update stock on the list / the order flow), so an
                  // editable field here would silently discard what was typed. Read-only figure + pointer instead.
                  <div className="min-w-0 space-y-1.5">
                    <span className="text-sm font-medium leading-none">Stock</span>
                    <p className="mt-1.5 flex min-h-11 items-center rounded-lg border bg-muted/50 px-3 text-sm font-medium tabular-nums md:min-h-9" aria-live="polite">{value.stock.toLocaleString("en-US")} units</p>
                    <FieldHint>Change stock with Update stock on the products list.</FieldHint>
                  </div>
                ) : (
                  <Field label="Starting stock" hint="Units on hand when the product is created.">
                    {(p) => <Stepper {...p} label="stock" value={value.stock} min={0} max={9999999} onValueChange={(n) => setValue((v) => ({ ...v, stock: n }))} unit="units" />}
                  </Field>
                )}
                <Field label="Low-stock threshold" optional hint="Empty uses your store default." error={show("lowStock")}>
                  {(p) => (
                    <Input
                      {...p}
                      inputMode="numeric"
                      value={value.lowStockThreshold}
                      onChange={(e) => setValue((v) => ({ ...v, lowStockThreshold: e.target.value.replace(/[^\d]/g, "").slice(0, 7) }))}
                      placeholder="Store default"
                      className="min-h-11 tabular-nums md:min-h-9"
                    />
                  )}
                </Field>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="SKU" optional error={fieldErrors.sku}>
                {(p) => <Input {...p} value={value.sku} maxLength={64} onChange={(e) => { setValue((v) => ({ ...v, sku: e.target.value })); productErrors.clearField("sku"); }} className="min-h-11 md:min-h-9" />}
              </Field>
              <Field label="Best-before date of this stock" optional hint="After this date the product can no longer be bought. Leave empty if it does not expire." error={fieldErrors.stockExpiryDate}>
                {(p) => <Input {...p} type="date" value={value.stockExpiryDate} onChange={(e) => { setValue((v) => ({ ...v, stockExpiryDate: e.target.value })); productErrors.clearField("stockExpiryDate"); }} className="min-h-11 md:min-h-9" />}
              </Field>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Stripe tax code" optional hint="Only if your accountant gives you one for this kind of product (looks like txcd_99999999). Empty uses the default." error={fieldErrors.taxCode}>
                {(p) => <Input {...p} value={value.taxCode} maxLength={13} onChange={(e) => { setValue((v) => ({ ...v, taxCode: e.target.value.trim() })); productErrors.clearField("taxCode"); }} className="min-h-11 font-mono md:min-h-9" />}
              </Field>

              <Field label="Cost price per unit" optional hint="What you pay for one unit. Never shown to customers; used for the margin report on the Finance page." error={fieldErrors.costPrice}>
                {(p) => <Input {...p} inputMode="decimal" value={value.costPrice} maxLength={12} onChange={(e) => { setValue((v) => ({ ...v, costPrice: e.target.value.replace(/[^\d.]/g, "") })); productErrors.clearField("costPrice"); }} className="min-h-11 tabular-nums md:min-h-9" />}
              </Field>
              </div>

              <CheckboxField label="Dangerous goods (hazardous to carry)" checked={value.dangerousGoods} onCheckedChange={(checked) => setValue((v) => ({ ...v, dangerousGoods: checked }))} />

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="What one unit is" optional hint="For example 1 litre bottle or 50 kg bag. Shown on the product page so buyers can compare prices." error={fieldErrors.packLabel}>
                {(p) => <Input {...p} value={value.packLabel} maxLength={60} onChange={(e) => setValue((v) => ({ ...v, packLabel: e.target.value }))} className="min-h-11 md:min-h-9" />}
              </Field>

              <Field label="Crops on the label" optional hint="Comma separated, for example Rice, Maize, Tomato. Shown on the product page so buyers see what it is approved for." error={fieldErrors.targetCrops}>
                {(p) => <Input {...p} value={value.targetCrops} maxLength={600} onChange={(e) => setValue((v) => ({ ...v, targetCrops: e.target.value }))} className="min-h-11 md:min-h-9" />}
              </Field>
              </div>

              <Field label="Pack size" optional hint="The numeric size of one unit, for example 5 and l. The product page then shows the price per litre or per kg so buyers can compare pack sizes." error={fieldErrors.packSize}>
                {(p) => (
                  <div className="flex gap-2">
                    <Input {...p} inputMode="decimal" value={value.packSize} maxLength={12} onChange={(e) => setValue((v) => ({ ...v, packSize: e.target.value }))} className="min-h-11 md:min-h-9" />
                    <NativeSelect aria-label="Pack size unit" wrapperClassName="w-28" value={value.packUnit} onChange={(e) => setValue((v) => ({ ...v, packUnit: e.target.value }))}>
                      <option value="">Unit</option>
                      <option value="ml">ml</option>
                      <option value="l">l</option>
                      <option value="g">g</option>
                      <option value="kg">kg</option>
                    </NativeSelect>
                  </div>
                )}
              </Field>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Minimum quantity per order" optional hint="Customers cannot order fewer than this. Leave empty for no minimum." error={fieldErrors.minQtyPerOrder}>
                {(p) => <Input {...p} inputMode="numeric" value={value.minQtyPerOrder} maxLength={3} onChange={(e) => { setValue((v) => ({ ...v, minQtyPerOrder: e.target.value.replace(/\D/g, "") })); productErrors.clearField("minQtyPerOrder"); }} className="min-h-11 md:min-h-9" />}
              </Field>

              <Field label="Sold in packs of" optional hint="The quantity must be a multiple of this (for example cartons of 12). Leave empty for any quantity." error={fieldErrors.qtyStep}>
                {(p) => <Input {...p} inputMode="numeric" value={value.qtyStep} maxLength={3} onChange={(e) => { setValue((v) => ({ ...v, qtyStep: e.target.value.replace(/\D/g, "") })); productErrors.clearField("qtyStep"); }} className="min-h-11 md:min-h-9" />}
              </Field>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Maximum quantity per order" optional hint="Limits how many units one order can contain. Useful for restricted-use products. Leave empty for no limit." error={fieldErrors.maxQtyPerOrder}>
                {(p) => <Input {...p} inputMode="numeric" value={value.maxQtyPerOrder} maxLength={3} onChange={(e) => { setValue((v) => ({ ...v, maxQtyPerOrder: e.target.value.replace(/\D/g, "") })); productErrors.clearField("maxQtyPerOrder"); }} className="min-h-11 md:min-h-9" />}
              </Field>

              <Field label="Maximum quantity per customer in 30 days" optional hint="Rolling limit per customer (and per licence reference) across all their orders in the last 30 days. Leave empty for no limit." error={fieldErrors.maxQtyPer30Days}>
                {(p) => <Input {...p} inputMode="numeric" value={value.maxQtyPer30Days} maxLength={5} onChange={(e) => { setValue((v) => ({ ...v, maxQtyPer30Days: e.target.value.replace(/\D/g, "") })); productErrors.clearField("maxQtyPer30Days"); }} className="min-h-11 md:min-h-9" />}
              </Field>
              </div>

              <Field label="Lot / batch number" optional hint="Printed on the pack. Lets you trace a recall." error={fieldErrors.lotNumber}>
                {(p) => <Input {...p} value={value.lotNumber} maxLength={60} onChange={(e) => { setValue((v) => ({ ...v, lotNumber: e.target.value })); productErrors.clearField("lotNumber"); }} className="min-h-11 md:min-h-9" />}
              </Field>
            </FormSection>

            <FormSection title="Regulatory details" description="Shown on the product page. A new restricted-use product needs the registration number and country.">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Active ingredient" optional error={fieldErrors.activeIngredient}>
                {(p) => <Input {...p} value={value.activeIngredient} maxLength={120} onChange={(e) => setValue((v) => ({ ...v, activeIngredient: e.target.value }))} className="min-h-11 md:min-h-9" />}
              </Field>
              <Field label="Formulation" optional hint="For example EC, WP, SC, granules." error={fieldErrors.formulation}>
                {(p) => <Input {...p} value={value.formulation} maxLength={60} onChange={(e) => setValue((v) => ({ ...v, formulation: e.target.value }))} className="min-h-11 md:min-h-9" />}
              </Field>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Registration number" optional={value.regulatoryClass !== "restricted_use"} error={fieldErrors.registrationNumber}>
                {(p) => <Input {...p} value={value.registrationNumber} maxLength={80} onChange={(e) => setValue((v) => ({ ...v, registrationNumber: e.target.value }))} className="min-h-11 md:min-h-9" />}
              </Field>
              <Field label="Registered in (country)" optional={value.regulatoryClass !== "restricted_use"} error={fieldErrors.registrationCountry}>
                {(p) => <Input {...p} value={value.registrationCountry} maxLength={60} onChange={(e) => setValue((v) => ({ ...v, registrationCountry: e.target.value }))} className="min-h-11 md:min-h-9" />}
              </Field>
              </div>
            </FormSection>

            <FormSection title="Classification" description="Used by the dosage calculator, image diagnosis and checkout rules.">
              <Field label="Role tag" optional hint="Suggested, not enforced.">
                {(p) => (
                  <NativeSelect {...p} wrapperClassName="w-full" value={value.roleTag} onChange={(e) => setValue((v) => ({ ...v, roleTag: e.target.value }))}>
                    {ROLE_TAG_ITEMS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </NativeSelect>
                )}
              </Field>

              <Field label="Regulatory class">
                {(p) => (
                  <NativeSelect
                    {...p}
                    wrapperClassName="w-full"
                    value={value.regulatoryClass}
                    onChange={(e) => {
                      const v = e.target.value as "general_use" | "restricted_use";
                      setValue((val) => ({
                        ...val,
                        regulatoryClass: v,
                        // Clearing restricted-only fields when switching back to general_use.
                        ...(v === "general_use" ? { approvedLabelUrl: "", requiresApplicatorCredential: false } : {}),
                        // Restricted with no label: Active becomes disabled, so it must also be UNCHECKED or the form could never be saved as a draft.
                        ...(v === "restricted_use" && !val.approvedLabelUrl ? { isActive: false } : {}),
                      }));
                    }}
                  >
                    {REGULATORY_ITEMS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </NativeSelect>
                )}
              </Field>

              {/* Restricted-use fields: rendered ONLY when regulatoryClass = restricted_use. */}
              {isRestricted && (
                <div className="flex flex-col gap-4 rounded-lg border border-warning/30 bg-warning/5 p-4">
                  <div className="flex flex-col gap-1.5">
                    <span className="text-sm font-medium leading-none">Approved label document</span>
                    {value.approvedLabelUrl ? (
                      <div className="flex items-center gap-2 rounded-lg border bg-background px-3 py-2 text-sm">
                        <FileText className="h-4 w-4 shrink-0 text-success-ink" aria-hidden="true" />
                        <a href={value.approvedLabelUrl} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate rounded underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none">
                          View uploaded label<span className="sr-only"> (opens in a new tab)</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => setValue((v) => ({ ...v, approvedLabelUrl: "", isActive: false }))}
                          aria-label="Remove label document"
                          className="flex size-11 shrink-0 items-center justify-center rounded-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none sm:size-8"
                        >
                          <X className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    ) : (
                      <label className="flex min-h-20 w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed px-3 text-center text-sm text-muted-foreground hover:bg-muted focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2">
                        {uploadingLabel ? (
                          <>
                            <Loader2 className="h-5 w-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                            <span className="sr-only">Uploading label</span>
                          </>
                        ) : (
                          <>
                            <FileText className="h-5 w-5" aria-hidden="true" />
                            <span>Upload approved label (PDF or image, up to 5 MB)</span>
                          </>
                        )}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,application/pdf"
                          className="sr-only"
                          disabled={uploadingLabel}
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = "";
                            if (file) void handleLabelSelect(file);
                          }}
                        />
                      </label>
                    )}
                    <FieldHint>Required for restricted-use products.</FieldHint>
                  </div>
                  <CheckboxField
                    label="Requires applicator credential at checkout"
                    checked={value.requiresApplicatorCredential}
                    onCheckedChange={(checked) => setValue((v) => ({ ...v, requiresApplicatorCredential: checked }))}
                  />
                </div>
              )}
            </FormSection>

            <FormSection title="Visibility">
              <SwitchField
                label="Active (visible on storefront)"
                hint={activeDisabledByLabel ? "Upload an approved label document before activating a restricted-use product." : "Inactive products stay in your catalog but are hidden from customers."}
                checked={value.isActive}
                disabled={activeDisabledByLabel}
                onCheckedChange={(checked) => setValue((v) => ({ ...v, isActive: checked }))}
              />
            </FormSection>

            <StickySaveBar
              dirty={dirty || !isEdit}
              saving={submitting}
              error={attempted && validationError ? validationError : null}
              saveLabel={isEdit ? "Save changes" : "Create product"}
            />
          </div>

          <div className="lg:col-span-1">
            <Card className="flex flex-col gap-3 rounded-xl border-border/80 p-5 shadow-xs lg:sticky lg:top-4 bg-card/90">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold">Images</h2>
                <span className="text-xs text-muted-foreground">{value.images.length} / {MAX_IMAGES}</span>
              </div>
              {storageUsed !== null && storageCap !== null && (
                <p className="text-xs text-muted-foreground">
                  Storage used: {formatBytes(storageUsed)} / {formatBytes(storageCap)}
                </p>
              )}
              <ul className="grid grid-cols-2 gap-2.5" aria-busy={uploadingImage} aria-label="Product images">
                {value.images.map((img, idx) => (
                  <li key={img} className="group relative aspect-square overflow-hidden rounded-xl bg-muted/60 ring-1 ring-border/80 transition-all hover:ring-border">
                    <ImageTile src={img} alt={`${value.name || "Product"} (${idx + 1} of ${value.images.length})`} />
                    {idx === 0 && <span className="absolute bottom-1.5 left-1.5 rounded-md bg-background/90 px-2 py-0.5 text-xs font-semibold backdrop-blur-xs shadow-xs">Cover</span>}
                    <button
                      type="button"
                      onClick={() => removeImage(img)}
                      aria-label={`Remove image ${idx + 1}`}
                      className="absolute right-1.5 top-1.5 flex size-11 items-center justify-center rounded-full bg-background/90 text-muted-foreground shadow-xs transition-colors hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none sm:size-7 backdrop-blur-xs"
                    >
                      <X className="size-3.5" aria-hidden="true" />
                    </button>
                    {idx > 0 && (
                      <button
                        type="button"
                        onClick={() => makeCover(img)}
                        aria-label={`Make image ${idx + 1} the cover`}
                        className="absolute bottom-1.5 left-1.5 flex min-h-11 items-center gap-1 rounded-md bg-background/90 px-2 py-0.5 text-xs font-medium shadow-xs transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none sm:min-h-6 backdrop-blur-xs"
                      >
                        <Star className="size-3" aria-hidden="true" /> Cover
                      </button>
                    )}
                  </li>
                ))}
                {value.images.length < MAX_IMAGES && (
                  <li className="aspect-square">
                    <label className="flex h-full w-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-input/80 bg-muted/20 text-xs text-muted-foreground transition-all duration-150 hover:border-primary/60 hover:bg-primary/5 hover:text-primary-ink focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 motion-reduce:transition-none">
                      {uploadingImage ? (
                        <>
                          <Loader2 className="size-5 animate-spin text-primary-ink motion-reduce:animate-none" aria-hidden="true" />
                          <span className="sr-only">Uploading image</span>
                        </>
                      ) : (
                        <>
                          <div className="flex size-9 items-center justify-center rounded-lg bg-background/80 shadow-2xs">
                            <ImagePlus className="size-4" aria-hidden="true" />
                          </div>
                          <span className="font-medium">Add images</span>
                        </>
                      )}
                      <input
                        id="product-image-add"
                        type="file"
                        multiple
                        accept="image/png,image/jpeg,image/webp"
                        className="sr-only"
                        aria-invalid={show("images") ? true : undefined}
                        aria-describedby={show("images") ? "product-images-err" : undefined}
                        disabled={uploadingImage}
                        onChange={async (e) => {
                          const files = Array.from(e.target.files ?? []);
                          e.target.value = ""; // lets the same file be chosen again after removing it
                          for (const f of files) await handleImageSelect(f);
                        }}
                      />
                    </label>
                  </li>
                )}
              </ul>
              {value.images.length === 0 && !show("images") && <FieldHint>PNG, JPEG or WEBP, up to 5 MB each. The first is the cover.</FieldHint>}
              <FieldError id="product-images-err">{show("images")}</FieldError>

              <div className="mt-2 border-t border-border/70 pt-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Storefront preview</h3>
                <div className="mt-2 flex flex-col gap-1.5 rounded-xl border border-border/80 bg-background/80 p-3 shadow-2xs">
                  <div className="aspect-square w-full overflow-hidden rounded-lg bg-muted/50 ring-1 ring-border/50">
                    {value.images[0] ? <ImageTile src={value.images[0]} alt="" /> : <div className="flex h-full w-full items-center justify-center text-muted-foreground"><ImageOff className="size-6" aria-hidden="true" /></div>}
                  </div>
                  <p className="mt-2 truncate text-sm font-semibold text-foreground" title={value.name}>{value.name.trim() || "Product name"}</p>
                  <p className="text-sm font-medium text-muted-foreground tabular-nums">
                    {value.priceMinor !== null && value.priceValid ? formatMinor(value.priceMinor, cur) : "Price not set"}
                  </p>
                </div>
              </div>
            </Card>
          </div>
        </form></RevealItem>
      )}
      </div>
    </RevealGroup>
  );
}
