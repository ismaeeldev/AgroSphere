"use client";

import Link from "next/link";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface DeleteBlockedDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  productCount: number;
  /** How many of those are archived (they still block deletion but are hidden from the default product list). */
  archivedCount?: number;
  categoryId: string;
}

// Module 6.3 — reads productCount/categoryId from the 409 response's `meta` field (not a second
// round-trip) per the spec. A Dialog, not a toast — needs a persistent, clickable link.
export function DeleteBlockedDialog({ open, onOpenChange, productCount, archivedCount = 0, categoryId }: DeleteBlockedDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Category in use</DialogTitle>
          <DialogDescription>
            {productCount === 1 ? "1 product uses" : `${productCount} products use`} this category
            {archivedCount > 0 ? ` (including ${archivedCount} archived)` : ""}. Reassign or permanently delete {productCount === 1 ? "it" : `the ${productCount} products`} before deleting this category
            {archivedCount > 0 ? " — archived products still count; find them under the Archived tab." : "."}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="ghost" />}>Cancel</DialogClose>
          {/* A real link (role=link), styled as a button. base-ui's <Button nativeButton={false}
              render={<Link/>}> forces role="button" onto the <a>, so assistive tech announced a
              navigation as a button action. */}
          <Link
            href={`/dashboard/products?category=${categoryId}`}
            className={cn(buttonVariants(), "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2")}
          >
            View products
          </Link>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
