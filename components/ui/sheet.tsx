"use client"

import * as React from "react"
import { Dialog as SheetPrimitive } from "@base-ui/react/dialog"
import { XIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import { trapTab } from "@/components/ui/dialog"

// Side-sliding panel, built on @base-ui/react's Dialog primitive (this project's primitive
// library — see alert-dialog.tsx for the same wrapping convention). Functionally equivalent to
// shadcn's Sheet (focus trap + Escape-to-dismiss + focus-return-to-trigger are all handled by the
// underlying Dialog primitive, the same guarantee AlertDialog already relies on in this project).
function Sheet({ ...props }: SheetPrimitive.Root.Props) {
  return <SheetPrimitive.Root data-slot="sheet" {...props} />
}

function SheetTrigger({ ...props }: SheetPrimitive.Trigger.Props) {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />
}

function SheetClose({ ...props }: SheetPrimitive.Close.Props) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />
}

function SheetPortal({ ...props }: SheetPrimitive.Portal.Props) {
  return <SheetPrimitive.Portal data-slot="sheet-portal" {...props} />
}

function SheetOverlay({ className, ...props }: SheetPrimitive.Backdrop.Props) {
  return (
    <SheetPrimitive.Backdrop
      data-slot="sheet-overlay"
      className={cn(
        "fixed inset-0 z-50 bg-black/30 duration-150 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0",
        className
      )}
      {...props}
    />
  )
}

function SheetContent({
  className,
  overlayClassName,
  side = "right",
  children,
  onKeyDown,
  ...props
}: SheetPrimitive.Popup.Props & { side?: "right" | "left" | "bottom"; overlayClassName?: string }) {
  return (
    <SheetPortal>
      <SheetOverlay className={overlayClassName} />
      <SheetPrimitive.Popup
        data-slot="sheet-content"
        className={cn(
          "fixed inset-y-0 z-50 flex h-full w-full flex-col gap-4 overflow-y-auto bg-background p-6 shadow-lg outline-none duration-[var(--dur-slow)] ease-[var(--ease-out)] sm:max-w-sm",
          side === "right" &&
            "right-0 border-l data-open:animate-in data-open:fade-in-0 data-open:slide-in-from-right-8 data-closed:animate-out data-closed:fade-out-0 data-closed:slide-out-to-right-8",
          side === "left" &&
            "left-0 border-r data-open:animate-in data-open:fade-in-0 data-open:slide-in-from-left-8 data-closed:animate-out data-closed:fade-out-0 data-closed:slide-out-to-left-8",
          side === "bottom" &&
            "inset-x-0 bottom-0 top-auto h-auto max-h-[70dvh] rounded-t-lg border-t p-0 sm:max-w-none data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0",
          className
        )}
        {...props}
        onKeyDown={(e) => {
          ;(onKeyDown as ((e: React.KeyboardEvent<HTMLDivElement>) => void) | undefined)?.(e)
          trapTab(e) // D-010: same Tab-leak workaround as DialogContent
        }}
      >
        {children}
        <SheetPrimitive.Close
          data-slot="sheet-close-icon"
          className={cn("absolute top-4 right-4 rounded-sm opacity-70 outline-none ring-offset-background transition-opacity motion-reduce:transition-none max-md:top-2 max-md:right-2 max-md:flex max-md:size-11 max-md:items-center max-md:justify-center hover:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none", side === "bottom" && "top-2 right-2 flex size-11 items-center justify-center rounded-full bg-muted opacity-100")}
        >
          <XIcon className="size-4" />
          <span className="sr-only">Close</span>
        </SheetPrimitive.Close>
      </SheetPrimitive.Popup>
    </SheetPortal>
  )
}

function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div data-slot="sheet-header" className={cn("flex flex-col gap-1.5", className)} {...props} />
  )
}

function SheetTitle({ className, ...props }: React.ComponentProps<typeof SheetPrimitive.Title>) {
  return (
    <SheetPrimitive.Title
      data-slot="sheet-title"
      className={cn("text-base font-semibold text-foreground", className)}
      {...props}
    />
  )
}

function SheetDescription({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Description>) {
  return (
    <SheetPrimitive.Description
      data-slot="sheet-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Sheet,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
}
