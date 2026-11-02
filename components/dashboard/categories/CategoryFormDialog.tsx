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
import { toast } from "sonner";
import { parseApiError } from "@/lib/api-error";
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
      toast.error(err instanceof Error ? err.message : "Image upload failed.");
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
      toast.error(err instanceof Error ? err.message : "Could not save category.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit category" : "Add category"}</DialogTitle>
          <DialogDescription>
            {isEdit ? "Update this category's details." : "Create a new category to organize your products."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="category-name">Name</Label>
            <Input
              id="category-name"
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              className="focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              required
              autoComplete="off"
            />
            {checkingName && <p className="text-sm text-muted-foreground">Checking name…</p>}
            {!checkingName && nameError && <p className="text-sm text-destructive">{nameError}</p>}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="category-description">Description</Label>
            <textarea
              id="category-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              className="w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              placeholder="Optional — shown on the storefront category filter tooltip."
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label>Icon</Label>
            <CategoryIconPicker value={icon} onChange={setIcon} />
            {!icon && <p className="text-sm text-muted-foreground">Required.</p>}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label>Image</Label>
            {image ? (
              <div className="relative h-32 w-full overflow-hidden rounded-lg bg-muted">
                {/* eslint-disable-next-line @next/next/no-img-element -- Cloudinary-hosted, remote-origin preview; next/image config for this remote host is out of this sub-module's scope */}
                <img src={image} alt="Category" className="h-full w-full object-cover" />
                <button
                  type="button"
                  onClick={() => setImage(null)}
                  aria-label="Remove image"
                  className="absolute top-2 right-2 rounded-full bg-background/80 p-1 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <label className="flex h-20 w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-sm text-muted-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                {uploading ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <>
                    <ImagePlus className="h-5 w-5" />
                    <span>Upload image (optional)</span>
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

          <DialogFooter>
            <DialogClose render={<Button type="button" variant="ghost" />}>Cancel</DialogClose>
            <Button
              type="submit"
              disabled={submitting || uploading || checkingName || !name.trim() || !icon || !!nameError}
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : isEdit ? "Save changes" : "Create category"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
