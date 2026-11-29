"use client";

import { useState } from "react";
import { BarChart3, Inbox, PackageSearch, ShieldX, Trash2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Progress } from "@/components/ui/progress";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger, DialogClose } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { EmptyState } from "@/components/shared/EmptyState";
import { Banner } from "@/components/shared/Banner";
import { OnboardingChecklist, type ChecklistItem } from "@/components/shared/OnboardingChecklist";
import { RouteErrorFallback } from "@/components/shared/RouteErrorFallback";
import { DashboardNotFoundView } from "@/components/dashboard/layout/DashboardNotFoundView";
import { Card, CardContent } from "@/components/ui/card";
import { undoToastOptions } from "@/lib/toasts";
import { Section } from "@/components/dashboard/ui/GallerySection";

const STEPS: ChecklistItem[] = [
  { key: "brand", label: "Add your logo and brand colour", done: true },
  { key: "product", label: "Add your first product", description: "Products appear on your storefront once published.", done: false, href: "#products", actionLabel: "Add product" },
  { key: "stripe", label: "Connect Stripe to take payments", description: "Customers can check out once payments are connected.", done: false, href: "#stripe", actionLabel: "Connect" },
  { key: "staff", label: "Invite a teammate", done: false, href: "#staff", actionLabel: "Invite" },
];


/** Dialog, sheet, popover, menu, select, palette, toast, banner, loading and state pages: the overlay and feedback half of the gallery. */
export function GalleryOverlays() {
  const [banner, setBanner] = useState(true);
  const [showError, setShowError] = useState(false);
  const [pct, setPct] = useState(35);
  return (
    <>
      <Section title="Dialog, confirm, sheet">
        <div className="flex flex-wrap items-center gap-2">
          <Dialog>
            <DialogTrigger render={<Button variant="outline" />}>Open dialog</DialogTrigger>
            <DialogContent>
              <DialogHeader><DialogTitle>Edit details</DialogTitle><DialogDescription>Changes apply to your whole store.</DialogDescription></DialogHeader>
              <div className="space-y-1"><Label htmlFor="gd1">Store name</Label><Input id="gd1" defaultValue="Demo Agro" /></div>
              <DialogFooter><DialogClose render={<Button variant="outline" />}>Cancel</DialogClose><DialogClose render={<Button />}>Save</DialogClose></DialogFooter>
            </DialogContent>
          </Dialog>
          <ConfirmDialog trigger={<Button variant="destructive"><Trash2 className="size-4" />Delete (type to confirm)</Button>} title="Delete product" description="This permanently removes the product and cannot be undone." confirmationText="delete" onConfirm={() => { toast.success("Deleted"); }} />
          <Sheet>
            <SheetTrigger render={<Button variant="outline" />}>Open sheet</SheetTrigger>
            <SheetContent>
              <SheetHeader><SheetTitle>Filters</SheetTitle><SheetDescription>Narrow the list.</SheetDescription></SheetHeader>
              <div className="space-y-1"><Label htmlFor="gs1">Customer</Label><Input id="gs1" placeholder="Name or email" /></div>
            </SheetContent>
          </Sheet>
        </div>
      </Section>
      <Section title="Popover, dropdown, select, tooltip (command palette: press Ctrl K, it lives in the top bar)">
        <div className="flex flex-wrap items-center gap-2">
          <Popover>
            <PopoverTrigger render={<Button variant="outline" />}>Popover</PopoverTrigger>
            <PopoverContent><p className="text-sm font-medium">Quick note</p><p className="text-xs text-muted-foreground">Popovers hold small forms or details.</p></PopoverContent>
          </Popover>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" />}>Dropdown</DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem>Duplicate</DropdownMenuItem>
              <DropdownMenuItem>Archive</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive">Delete</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Select defaultValue="all">
            <SelectTrigger aria-label="Status filter" className="w-40"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="paid">Paid</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
            </SelectContent>
          </Select>
          <Tooltip><TooltipTrigger render={<Button variant="outline" />}>Tooltip</TooltipTrigger><TooltipContent>Helpful hint</TooltipContent></Tooltip>
        </div>
      </Section>
      <Section title="Toasts (hover or focus pauses, stack up to 4)">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => toast.success("Saved")}>Success</Button>
          <Button variant="outline" onClick={() => toast.error("Could not save", { description: "Check your connection and try again." })}>Error</Button>
          <Button variant="outline" onClick={() => toast.warning("Stock is low")}>Warning</Button>
          <Button variant="outline" onClick={() => toast("Item archived", undoToastOptions(() => toast.success("Restored")))}>With undo</Button>
          <Button variant="outline" onClick={() => { for (let i = 1; i <= 4; i++) toast(`Stacked toast ${i}`); }}>Stack of 4</Button>
          <Button variant="outline" onClick={() => toast.promise(new Promise((r) => setTimeout(r, 1800)), { loading: "Saving...", success: "Saved", error: "Failed" })}>Promise</Button>
        </div>
      </Section>
      <Section title="Banner and progress">
        <div className="space-y-3">
          {banner && <Banner variant="warning" title="Payments are not connected" action={{ label: "Connect Stripe", onClick: () => toast("Opening Stripe") }} onDismiss={() => setBanner(false)}>Customers cannot check out until you connect Stripe.</Banner>}
          {!banner && <Button variant="outline" onClick={() => setBanner(true)}>Show banner again</Button>}
          <Progress value={pct} aria-label="Import progress" />
          <div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => setPct((p) => Math.max(0, p - 20))}>-20%</Button><Button size="sm" variant="outline" onClick={() => setPct((p) => Math.min(100, p + 20))}>+20%</Button></div>
        </div>
      </Section>
      <Section title="Skeleton set">
        <div className="grid gap-4 md:grid-cols-3" aria-hidden="true">
          <Card><CardContent className="space-y-2 pt-4"><Skeleton className="h-3 w-1/3" /><Skeleton className="h-8 w-2/3" /><Skeleton className="h-3 w-1/2" /></CardContent></Card>
          <Card><CardContent className="space-y-3 pt-4">{[0, 1, 2].map((i) => <div key={i} className="flex items-center gap-3"><Skeleton className="size-8 rounded-full" /><div className="flex-1 space-y-1.5"><Skeleton className="h-3 w-3/4" /><Skeleton className="h-3 w-1/2" /></div></div>)}</CardContent></Card>
          <Card><CardContent className="pt-4"><Skeleton className="h-28 w-full" /></CardContent></Card>
        </div>
      </Section>
      <Section title="Empty states (with illustration)">
        <div className="grid gap-3 md:grid-cols-2">
          <EmptyState icon={Inbox} illustration="stack" title="No orders yet" description="Orders appear here as soon as a customer checks out." action={{ label: "Share your store", onClick: () => toast("Link copied") }} secondaryAction={{ label: "Learn more", href: "#help" }} />
          <EmptyState icon={PackageSearch} illustration="search" variant="filtered" title="No products match" description="Try removing a filter or searching for something else." action={{ label: "Clear filters", onClick: () => undefined }} />
          <EmptyState icon={BarChart3} illustration="chart" title="No data for this range" description="Pick a wider date range." />
        </div>
      </Section>
      <Section title="Onboarding checklist">
        <OnboardingChecklist items={STEPS} />
      </Section>
      <Section title="State pages: 404, 403, error">
        <div className="space-y-4">
          <div className="rounded-lg border"><DashboardNotFoundView sections={[]} /></div>
          <div className="rounded-lg border p-6 text-center"><ShieldX className="mx-auto size-8 text-muted-foreground" aria-hidden="true" /><h2 className="mt-2 text-base font-semibold">You don&apos;t have permission to view this page</h2><p className="text-sm text-muted-foreground">Ask your tenant owner for access.</p></div>
          {showError ? <RouteErrorFallback error={Object.assign(new Error("demo"), { digest: "demo-ref-1234" })} reset={() => setShowError(false)} scope="dashboard" homeHref="#home" homeLabel="Back to dashboard" /> : <Button variant="outline" onClick={() => setShowError(true)}>Show error boundary page</Button>}
        </div>
      </Section>
    </>
  );
}
