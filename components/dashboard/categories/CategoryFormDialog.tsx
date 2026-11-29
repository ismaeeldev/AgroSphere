"use client";

import { useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, ImagePlus, X } from "lucide-react";
import { toast } from "@/lib/toast";
import { FieldError } from "@/components/dashboard/forms/FormCards";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { CategoryIconPicker } from "./CategoryIconPicker";

export interface CategoryRow {
  id: string;
  name: string;
  description: string | null;
  icon: string | null;
  image: string | null;
  productCount: number;
}

interface CategoryFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  category: CategoryRow | null; // null = create mode
  onSaved: () => void;
}

const DEBOUNCE_MS = 400;

// Module 6.3 — the create/edit Dialog, fields in the exact spec order: name, description, icon
// picker, image upload. Live, debounced, case-insensitive duplicate-name validation fires as the
// user TYPES (not only on blur) per Pass III journey 10's requirement.
export function CategoryFormDialog({ open, onOpenChange, category, onSaved }: CategoryFormDialogProps) {
  const isEdit = !!category;
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [icon, setIcon] = useState<string | null>(null);
  const [image, setImage] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [checkingName, setCheckingName] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Monotonic id of the latest name check. Only the LATEST check may write nameError/clear
  // checkingName — otherwise an older request still in flight when the user types again resolves
  // mid-debounce, flips checkingName back to false (re-enabling Create while the newer check is
  // still pending) and can apply a verdict for a name that is no longer in the field.
  const checkSeqRef = useRef(0);

  useEffect(() => {
    if (!open) return;
    // Deferred via setTimeout(..., 0), same fix StaffManagementClient.tsx documents for
    // react-hooks/set-state-in-effect — avoids React seeing a same-tick cascading setState batch
    // synchronously inside the effect body.
    const timeout = setTimeout(() => {
      // Drop any name check left over from a previous open of this dialog.
      if (debounceRef.current) clearTimeout(debounceRef.current);
      checkSeqRef.current++;
      setCheckingName(false);
      setName(category?.name ?? "");
      setDescription(category?.description ?? "");
      setIcon(category?.icon ?? null);
      setImage(category?.image ?? null);
      setNameError(null);
    }, 0);
    return () => clearTimeout(timeout);
  }, [open, category]);

  function checkName(candidate: string) {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const seq = ++checkSeqRef.current;
    if (!candidate.trim()) {
      setNameError(null);
      setCheckingName(false);
      return;
    }
    setCheckingName(true);
    // Clear any verdict for the previous text immediately — it no longer describes the field.
    setNameError(null);
    debounceRef.current = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ name: candidate.trim() });
        if (category?.id) params.set("excludeId", category.id);
        const res = await fetch(`/api/dashboard/categories/check-name?${params.toString()}`);
        const body = await res.json().catch(() => null);
        if (seq !== checkSeqRef.current) return; // superseded by a newer keystroke
        if (body?.isDuplicate) {
          setNameError(`A category named "${candidate.trim()}" already exists.`);
        } else {
          setNameError(null);
        }
      } catch {
        // Live check is a UX convenience only — a failed check never blocks typing; the real
        // enforcement happens at submit time against the DB-level unique index.
      } finally {
        if (seq === checkSeqRef.current) setCheckingName(false);
      }
    }, DEBOUNCE_MS);
  }

  function handleNameChange(value: string) {
    setName(value);
    checkName(value);
  }

  async function handleImageSelect(file: File) {
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/dashboard/categories/upload-image", { method: "POST", body: formData });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      setImage(body.url);
    } catch (err) {
      toast.error(apiErrorMessage(err, "Image upload failed."));
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    // checkingName guard: without it, submitting while the debounced duplicate-name GET is still
    // in flight lets that read and this write's own transactions genuinely overlap in time —
    // found during this sub-module's Playwright verification pass (reproduced under real dev-
    // server latency; a 500 from the DB driver, not a 409, since the overlap is at the connection
    // level, not a real duplicate). The submit Button's own `disabled` also covers this for a
    // mouse click; this covers Enter-key submission too.
    if (!name.trim() || !icon || nameError || checkingName) return;
    setSubmitting(true);
    try {
      const url = isEdit ? `/api/dashboard/categories/${category!.id}` : "/api/dashboard/categories";
      const method = isEdit ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), description: description.trim() || null, icon, image }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const apiError = parseApiError(body);
        if (apiError.error === "duplicate_category_name") {
          setNameError(apiError.message);
          return;
        }
        throw apiError;
      }
      toast.success(isEdit ? "Category updated." : "Category created.");
      onOpenChange(false);
      onSaved();
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not save category."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg rounded-2xl border border-border/80 bg-card p-6 shadow-2xl">
        <DialogHeader className="gap-1 pb-1 border-b border-border/60">
          <DialogTitle className="text-xl font-heading font-semibold tracking-tight text-foreground">{isEdit ? "Edit Category" : "Add Category"}</DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground leading-normal pb-2">
            {isEdit ? "Update this category's visual details, icon, and banner." : "Create a clean category to group your products on the storefront."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4 pt-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="category-name" className="text-xs font-medium text-foreground">
              Name <span className="text-destructive">*</span>
            </Label>
            <Input
              id="category-name"
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              className="min-h-10 rounded-lg border-input/80 bg-background/80 px-3 text-sm shadow-2xs transition-all hover:border-foreground/30 focus-visible:border-primary-ink/60 focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9"
              placeholder="e.g. Fungicides, Organic Crop Care"
              required
              maxLength={80}
              autoComplete="off"
              aria-invalid={(!checkingName && !!nameError) || undefined}
              aria-describedby={!checkingName && nameError ? "category-name-error" : undefined}
            />
            {checkingName && <p className="text-xs text-muted-foreground">Checking availability…</p>}
            {!checkingName && nameError && <FieldError id="category-name-error" message={nameError} />}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="category-description" className="text-xs font-medium text-foreground">
              Description <span className="text-xs text-muted-foreground font-normal">(optional)</span>
            </Label>
            <textarea
              id="category-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={300}
              rows={3}
              className="w-full rounded-lg border border-input/80 bg-background/80 px-3 py-2 text-sm shadow-2xs outline-none transition-all placeholder:text-muted-foreground hover:border-foreground/30 focus-visible:border-primary-ink/60 focus-visible:ring-2 focus-visible:ring-ring"
              placeholder="Brief summary shown on storefront category badges and search hints."
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-medium text-foreground">
                  Icon <span className="text-destructive">*</span>
                </Label>
                {!icon && <span className="text-xs text-warning-ink font-medium">Select an icon</span>}
              </div>
              <div className="flex items-center gap-3">
                <CategoryIconPicker value={icon} onChange={setIcon} />
                <span className="text-xs text-muted-foreground">
                  {icon ? "Click to change icon" : "Required for category badge"}
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-medium text-foreground">
                Cover banner <span className="text-xs text-muted-foreground font-normal">(optional)</span>
              </Label>
              {image ? (
                <div className="relative h-20 w-full overflow-hidden rounded-xl border border-border/80 bg-muted/30 shadow-2xs">
                  {/* eslint-disable-next-line @next/next/no-img-element -- Cloudinary-hosted, remote-origin preview; next/image config for this remote host is out of this sub-module's scope */}
                  <img src={image} alt="Category" className="h-full w-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setImage(null)}
                    aria-label="Remove image"
                    className="absolute top-1.5 right-1.5 flex size-6 items-center justify-center rounded-full bg-background/90 text-muted-foreground shadow-xs backdrop-blur-xs transition-colors hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X className="size-3" />
                  </button>
                </div>
              ) : (
                <label className="flex h-20 w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-input/80 bg-muted/20 px-2 text-center text-xs text-muted-foreground transition-all hover:border-primary/60 hover:bg-primary/5 hover:text-primary-ink focus-within:ring-2 focus-within:ring-ring">
                  {uploading ? (
                    <Loader2 className="size-4 animate-spin text-primary-ink motion-reduce:animate-none" aria-hidden="true" />
                  ) : (
                    <>
                      <ImagePlus className="size-4" />
                      <span className="font-medium">Upload banner image</span>
                    </>
                  )}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="sr-only"
                    disabled={uploading}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handleImageSelect(file);
                    }}
                  />
                </label>
              )}
            </div>
          </div>

          <DialogFooter className="mt-2 border-t border-border/60 pt-3">
            <DialogClose render={<Button type="button" variant="ghost" className="min-h-10 rounded-lg sm:min-h-9" />}>Cancel</DialogClose>
            <Button
              type="submit"
              loading={submitting}
              disabled={uploading || checkingName || !name.trim() || !icon || !!nameError}
              className="min-h-10 rounded-lg px-5 font-medium shadow-xs sm:min-h-9"
            >
              {isEdit ? "Save changes" : "Create category"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
