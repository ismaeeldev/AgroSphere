"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { Loader2, ImagePlus, X, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Card } from "@/components/ui/card";
import { parseApiError } from "@/lib/api-error";
import { ReviewsModerationTab } from "./ReviewsModerationTab";

interface CategoryOption {
  id: string;
  name: string;
}

export interface ProductFormValue {
  id?: string;
  name: string;
  description: string;
  categoryId: string;
  price: string;
  currency: string;
  images: string[];
  stock: string;
  lowStockThreshold: string;
  sku: string;
  roleTag: string; // "" = none
  regulatoryClass: "general_use" | "restricted_use";
  approvedLabelUrl: string;
  requiresApplicatorCredential: boolean;
  isActive: boolean;
}

const EMPTY_VALUE: ProductFormValue = {
  name: "",
  description: "",
  categoryId: "",
  price: "",
  currency: "USD",
  images: [],
  stock: "",
  lowStockThreshold: "",
  sku: "",
  roleTag: "",
  regulatoryClass: "general_use",
  approvedLabelUrl: "",
  requiresApplicatorCredential: false,
  isActive: true,
};

// `items` on each Select: without it Base UI's closed trigger renders the raw VALUE
// ("restricted_use", "__none__", a category cuid) instead of the option's label.
const ROLE_TAG_ITEMS = [
  { value: "__none__", label: "None" },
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

interface ProductFormClientProps {
  initial?: ProductFormValue;
  productId?: string; // present only in edit mode — enables the Reviews tab
}

// Module 6.4 — the shared create/edit form, used by both /dashboard/products/new and
// /dashboard/products/[id]/edit. 2-column layout on lg: (lg:grid-cols-3, fields in
// lg:col-span-2, a sticky image/preview card in lg:col-span-1), single column below lg.
export function ProductFormClient({ initial, productId }: ProductFormClientProps) {
  const router = useRouter();
  const isEdit = !!productId;
  const [value, setValue] = useState<ProductFormValue>(initial ?? EMPTY_VALUE);
  const [loadingProduct, setLoadingProduct] = useState(isEdit && !initial);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [storageUsed, setStorageUsed] = useState<number | null>(null);
  const [storageCap, setStorageCap] = useState<number | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadingLabel, setUploadingLabel] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [tab, setTab] = useState<"details" | "reviews">("details");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const labelInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const timeout = setTimeout(async () => {
      try {
        const res = await fetch("/api/dashboard/products");
        const body = await res.json().catch(() => null);
        if (body?.categories) setCategories(body.categories);
      } catch {
        // category list failing to load is non-fatal for an edit in progress; the select will
        // just show no options and the existing categoryId stays selected-but-unlisted.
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
            setValue({
              id: p.id,
              name: p.name,
              description: p.description,
              categoryId: p.categoryId,
              price: String(p.price),
              currency: p.currency,
              images: p.images ?? [],
              stock: String(p.stock),
              lowStockThreshold: p.lowStockThreshold === null || p.lowStockThreshold === undefined ? "" : String(p.lowStockThreshold),
              sku: p.sku ?? "",
              roleTag: p.roleTag ?? "",
              regulatoryClass: p.regulatoryClass,
              approvedLabelUrl: p.approvedLabelUrl ?? "",
              requiresApplicatorCredential: p.requiresApplicatorCredential ?? false,
              isActive: p.isActive,
            });
          } else {
            toast.error("Could not load this product.");
          }
        } catch {
          toast.error("Could not load this product.");
        } finally {
          setLoadingProduct(false);
        }
      }
    }, 0);
    return () => clearTimeout(timeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId]);

  const descriptionWordCount = countWords(value.description);
  const isRestricted = value.regulatoryClass === "restricted_use";
  const activeDisabledByLabel = isRestricted && !value.approvedLabelUrl;

  function formatBytes(bytes: number) {
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  async function handleImageSelect(file: File) {
    // Storage-quota pre-check, client-side, BEFORE firing the Cloudinary upload — a UX courtesy
    // only; the upload route re-verifies this server-side regardless (the real gate).
    if (storageUsed !== null && storageCap !== null && storageUsed + file.size > storageCap) {
      toast.error(
        `Storage limit reached (${formatBytes(storageUsed)}/${formatBytes(storageCap)}) — upgrade your plan or remove unused images to continue.`
      );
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
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Image upload failed.");
    } finally {
      setUploadingImage(false);
    }
  }

  async function handleLabelSelect(file: File) {
    if (storageUsed !== null && storageCap !== null && storageUsed + file.size > storageCap) {
      toast.error(
        `Storage limit reached (${formatBytes(storageUsed)}/${formatBytes(storageCap)}) — upgrade your plan or remove unused images to continue.`
      );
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
      toast.error(err instanceof Error ? err.message : "Label upload failed.");
    } finally {
      setUploadingLabel(false);
    }
  }

  function removeImage(url: string) {
    setValue((v) => ({ ...v, images: v.images.filter((i) => i !== url) }));
  }

  const validationError = useMemo(() => {
    if (!value.name.trim()) return "Product name is required.";
    if (descriptionWordCount < 20) return `Description must be at least 20 words (currently ${descriptionWordCount}).`;
    if (!value.categoryId) return "A category is required.";
    if (!value.price || Number(value.price) <= 0) return "Price must be a positive number.";
    if (value.images.length < 1) return "At least one image is required.";
    if (value.stock === "" || !Number.isInteger(Number(value.stock)) || Number(value.stock) < 0) {
      return "Stock must be a whole number of 0 or greater.";
    }
    if (isRestricted && value.isActive && !value.approvedLabelUrl) {
      return "Upload an approved label document before activating a restricted-use product.";
    }
    return null;
  }, [value, descriptionWordCount, isRestricted]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAttempted(true);
    if (validationError) {
      toast.error(validationError);
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        name: value.name.trim(),
        description: value.description.trim(),
        categoryId: value.categoryId,
        price: Number(value.price),
        currency: value.currency,
        images: value.images,
        stock: Number(value.stock),
        lowStockThreshold: value.lowStockThreshold ? Number(value.lowStockThreshold) : null,
        sku: value.sku.trim() || null,
        roleTag: value.roleTag || null,
        regulatoryClass: value.regulatoryClass,
        approvedLabelUrl: value.approvedLabelUrl || null,
        requiresApplicatorCredential: value.requiresApplicatorCredential,
        isActive: value.isActive,
      };
      const url = isEdit ? `/api/dashboard/products/${productId}` : "/api/dashboard/products";
      const method = isEdit ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      toast.success(isEdit ? "Product updated." : "Product created.");
      router.push("/dashboard/products");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save product.");
    } finally {
      setSubmitting(false);
    }
  }

  if (loadingProduct) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">{isEdit ? "Edit product" : "Add product"}</h1>
        <Button render={<Link href="/dashboard/products" />} nativeButton={false} variant="ghost">
          Back to products
        </Button>
      </div>

      {isEdit && (
        <div className="flex gap-2 border-b">
          <button
            type="button"
            onClick={() => setTab("details")}
            className={`px-3 py-2 text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${tab === "details" ? "border-b-2 border-primary text-foreground" : "text-muted-foreground"}`}
          >
            Details
          </button>
          <button
            type="button"
            onClick={() => setTab("reviews")}
            className={`px-3 py-2 text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${tab === "reviews" ? "border-b-2 border-primary text-foreground" : "text-muted-foreground"}`}
          >
            Reviews
          </button>
        </div>
      )}

      {tab === "reviews" && productId ? (
        <ReviewsModerationTab productId={productId} />
      ) : (
        <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="flex flex-col gap-4 lg:col-span-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="product-name">Name</Label>
              <Input
                id="product-name"
                value={value.name}
                onChange={(e) => setValue((v) => ({ ...v, name: e.target.value }))}
                className="focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                required
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="product-description">Description</Label>
              <Textarea
                id="product-description"
                value={value.description}
                onChange={(e) => setValue((v) => ({ ...v, description: e.target.value }))}
                rows={5}
                className="focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                placeholder="Minimum 20 words."
              />
              <p className={`text-xs ${descriptionWordCount < 20 ? "text-destructive" : "text-muted-foreground"}`}>
                {descriptionWordCount} / 20 words minimum
              </p>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label>Category</Label>
              {/* items: lets the closed trigger show the category NAME, not its raw cuid. */}
              <Select
                value={value.categoryId || null}
                onValueChange={(v) => setValue((val) => ({ ...val, categoryId: (v as string) ?? "" }))}
                items={categories.map((c) => ({ value: c.id, label: c.name }))}
              >
                <SelectTrigger className="w-full" aria-label="Category"><SelectValue placeholder="Select a category" /></SelectTrigger>
                <SelectContent>
                  {categories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="product-price">Price</Label>
                <Input
                  id="product-price"
                  type="number"
                  min={0}
                  step="0.01"
                  value={value.price}
                  onChange={(e) => setValue((v) => ({ ...v, price: e.target.value }))}
                  className="focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="product-currency">Currency</Label>
                <Input
                  id="product-currency"
                  value={value.currency}
                  onChange={(e) => setValue((v) => ({ ...v, currency: e.target.value.toUpperCase() }))}
                  maxLength={3}
                  className="focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="product-stock">Stock</Label>
                <Input
                  id="product-stock"
                  type="number"
                  min={0}
                  step={1}
                  value={value.stock}
                  onChange={(e) => setValue((v) => ({ ...v, stock: e.target.value }))}
                  // Edit mode: the PATCH route deliberately never writes stock (stock is owned by
                  // the Restock quick-action / order flow), so an editable field here would
                  // silently discard whatever the user typed. Read-only + pointer instead.
                  readOnly={isEdit}
                  aria-describedby={isEdit ? "product-stock-hint" : undefined}
                  className={`focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${isEdit ? "bg-muted text-muted-foreground" : ""}`}
                />
                {isEdit && (
                  <p id="product-stock-hint" className="text-xs text-muted-foreground">
                    Change stock with Restock on the products list.
                  </p>
                )}
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="product-low-stock">Low-stock threshold (optional)</Label>
                <Input
                  id="product-low-stock"
                  type="number"
                  min={0}
                  step={1}
                  value={value.lowStockThreshold}
                  onChange={(e) => setValue((v) => ({ ...v, lowStockThreshold: e.target.value }))}
                  placeholder="Falls back to tenant default"
                  className="focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="product-sku">SKU (optional)</Label>
              <Input
                id="product-sku"
                value={value.sku}
                onChange={(e) => setValue((v) => ({ ...v, sku: e.target.value }))}
                className="focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label>Role tag (optional)</Label>
              <Select
                value={value.roleTag || "__none__"}
                onValueChange={(v) => setValue((val) => ({ ...val, roleTag: v === "__none__" ? "" : (v as string) }))}
                items={ROLE_TAG_ITEMS}
              >
                <SelectTrigger className="w-full" aria-label="Role tag"><SelectValue placeholder="Suggested — not enforced" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">None</SelectItem>
                  <SelectItem value="pest">Pest</SelectItem>
                  <SelectItem value="fungal">Fungal</SelectItem>
                  <SelectItem value="growth">Growth</SelectItem>
                  <SelectItem value="weed">Weed</SelectItem>
                  <SelectItem value="unknown">Unknown</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label>Regulatory class</Label>
              <Select
                value={value.regulatoryClass}
                items={REGULATORY_ITEMS}
                onValueChange={(v) =>
                  setValue((val) => ({
                    ...val,
                    regulatoryClass: v as "general_use" | "restricted_use",
                    // Clearing restricted-only fields when switching back to general_use —
                    // collapsed/hidden entirely below, not just greyed, so stale values
                    // shouldn't linger either.
                    ...(v === "general_use" ? { approvedLabelUrl: "", requiresApplicatorCredential: false } : {}),
                    // Switching to restricted_use with no label: the Active checkbox becomes
                    // disabled, so it must also be UNCHECKED — otherwise it is stuck
                    // checked-and-disabled, the form can never be saved (as an inactive draft)
                    // until a label is uploaded, and the user has no way to untick it.
                    ...(v === "restricted_use" && !val.approvedLabelUrl ? { isActive: false } : {}),
                  }))
                }
              >
                <SelectTrigger className="w-full" aria-label="Regulatory class"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="general_use">General use</SelectItem>
                  <SelectItem value="restricted_use">Restricted use</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Restricted-use fields — conditionally revealed ONLY when regulatoryClass =
                restricted_use, collapsed entirely (not rendered at all) otherwise. */}
            {isRestricted && (
              <div className="flex flex-col gap-4 rounded-lg border border-warning/30 bg-warning/5 p-4">
                <div className="flex flex-col gap-1.5">
                  <Label>Approved label document</Label>
                  {value.approvedLabelUrl ? (
                    <div className="flex items-center gap-2 rounded-lg border bg-background px-3 py-2 text-sm">
                      <FileText className="h-4 w-4 text-success" />
                      <a href={value.approvedLabelUrl} target="_blank" rel="noreferrer" className="flex-1 truncate underline">
                        {value.approvedLabelUrl}
                      </a>
                      <button
                        type="button"
                        // Removing the label disables the Active checkbox — uncheck it too (see the
                        // regulatory-class Select above for why).
                        onClick={() => setValue((v) => ({ ...v, approvedLabelUrl: "", isActive: false }))}
                        aria-label="Remove label"
                        className="rounded-full p-1 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <label className="flex h-20 w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-sm text-muted-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                      {uploadingLabel ? (
                        <Loader2 className="h-5 w-5 animate-spin" />
                      ) : (
                        <>
                          <FileText className="h-5 w-5" />
                          <span>Upload approved label (PDF or image)</span>
                        </>
                      )}
                      <input
                        ref={labelInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,application/pdf"
                        className="sr-only"
                        disabled={uploadingLabel}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void handleLabelSelect(file);
                        }}
                      />
                    </label>
                  )}
                  <p className="text-xs text-muted-foreground">Required for restricted-use products.</p>
                </div>

                <div className="flex items-center gap-2">
                  <Checkbox
                    id="requires-applicator"
                    checked={value.requiresApplicatorCredential}
                    onCheckedChange={(checked) => setValue((v) => ({ ...v, requiresApplicatorCredential: !!checked }))}
                  />
                  <Label htmlFor="requires-applicator">Requires applicator credential at checkout</Label>
                </div>
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2">
                <Checkbox
                  id="product-active"
                  checked={value.isActive}
                  disabled={activeDisabledByLabel}
                  onCheckedChange={(checked) => setValue((v) => ({ ...v, isActive: !!checked }))}
                />
                <Label htmlFor="product-active">Active (visible on storefront)</Label>
              </div>
              {activeDisabledByLabel && (
                <p className="text-sm text-warning">
                  Upload an approved label document before activating a restricted-use product.
                </p>
              )}
            </div>

            {attempted && validationError && <p className="text-sm text-destructive">{validationError}</p>}

            <div className="flex justify-end gap-2">
              <Button render={<Link href="/dashboard/products" />} nativeButton={false} variant="ghost" type="button">
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : isEdit ? "Save changes" : "Create product"}
              </Button>
            </div>
          </div>

          <div className="lg:col-span-1">
            <Card className="sticky top-4 flex flex-col gap-3 p-4">
              <p className="text-sm font-medium">Images</p>
              {storageUsed !== null && storageCap !== null && (
                <p className="text-xs text-muted-foreground">
                  Storage used: {formatBytes(storageUsed)} / {formatBytes(storageCap)}
                </p>
              )}
              <div className="grid grid-cols-2 gap-2">
                {value.images.map((img) => (
                  <div key={img} className="relative aspect-square overflow-hidden rounded-lg bg-muted">
                    {/* eslint-disable-next-line @next/next/no-img-element -- remote Cloudinary origin */}
                    <img src={img} alt="Product" className="h-full w-full object-cover" />
                    <button
                      type="button"
                      onClick={() => removeImage(img)}
                      aria-label="Remove image"
                      className="absolute top-1 right-1 rounded-full bg-background/80 p-1 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
                <label className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-xs text-muted-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                  {uploadingImage ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : (
                    <>
                      <ImagePlus className="h-5 w-5" />
                      <span>Add</span>
                    </>
                  )}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="sr-only"
                    disabled={uploadingImage}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handleImageSelect(file);
                    }}
                  />
                </label>
              </div>
              {value.images.length === 0 && (
                <p className={attempted ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
                  At least one image is required.
                </p>
              )}

              <div className="mt-2 border-t pt-3">
                <p className="text-sm font-medium">Storefront preview</p>
                <div className="mt-2 flex flex-col gap-1 rounded-lg border p-3">
                  {value.images[0] ? (
                    // eslint-disable-next-line @next/next/no-img-element -- remote Cloudinary origin
                    <img src={value.images[0]} alt="" className="aspect-square w-full rounded-md object-cover" />
                  ) : (
                    <div className="aspect-square w-full rounded-md bg-muted" />
                  )}
                  <p className="mt-2 truncate text-sm font-medium">{value.name || "Product name"}</p>
                  <p className="text-sm text-muted-foreground">
                    {value.currency} {value.price || "0.00"}
                  </p>
                </div>
              </div>
            </Card>
          </div>
        </form>
      )}
    </div>
  );
}
