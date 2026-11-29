"use client"

import * as React from "react"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { XIcon } from "lucide-react"
import { cn } from "@/lib/utils"

// This project's first non-destructive, general-purpose Dialog (AlertDialog is reserved for
// destructive-confirmation flows per its own naming — a Reject flow requiring a TYPED reason
// needs a real form inside the dialog body, which AlertDialog's fixed Action/Cancel footer
// shape doesn't naturally accommodate). Same @base-ui/react wrapping convention as
// alert-dialog.tsx/sheet.tsx.
function Dialog({ ...props }: DialogPrimitive.Root.Props) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogTrigger({ ...props }: DialogPrimitive.Trigger.Props) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({ ...props }: DialogPrimitive.Portal.Props) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({ ...props }: DialogPrimitive.Close.Props) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({ className, ...props }: DialogPrimitive.Backdrop.Props) {
  return (
    <DialogPrimitive.Backdrop
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 z-50 bg-black/40 backdrop-blur-xs duration-150 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0",
        className
      )}
      {...props}
    />
  )
}

// Keeps Tab / Shift+Tab inside the popup. The primitive's own focus guards let focus escape to the
// page behind in this stack (reproduced in a real browser), so wrap explicitly at the edges.
export const TABBABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]):not([disabled]):not([aria-disabled="true"])'

// A disabled <button> can still carry tabindex="0" (base-ui does): it is NOT tabbable, so it must never count as the first/last stop.
export function tabbableItems(root: HTMLElement): HTMLElement[] {
  // Browsers expose only ONE tab stop per radio group (the checked one, else the first), so the
  // wrap edges must be computed from the same set or Shift+Tab/Tab skips past them.
  return Array.from(root.querySelectorAll<HTMLElement>(TABBABLE)).filter((el) => {
    if (el.offsetParent === null && el !== document.activeElement) return false
    if (el instanceof HTMLInputElement && el.type === "radio" && el.name) {
      const group = Array.from(
        root.querySelectorAll<HTMLInputElement>('input[type="radio"]:not([disabled])')
      ).filter((r) => r.name === el.name && r.form === el.form)
      const stop = group.find((r) => r.checked) ?? group[0]
      return el === stop
    }
    return true
  })
}

export function trapTab(e: React.KeyboardEvent<HTMLElement>) {
  if (e.key !== "Tab" || e.defaultPrevented) return
  const root = e.currentTarget
  // React synthetic events bubble through portals: ignore Tab from portaled content (e.g. popovers).
  if (!(e.target instanceof Node) || !root.contains(e.target)) return
  const items = tabbableItems(root)
  if (items.length === 0) {
    e.preventDefault()
    root.focus()
    return
  }
  const first = items[0]
  const last = items[items.length - 1]
  const active = document.activeElement
  if (e.shiftKey && (active === first || active === root || !root.contains(active))) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && (active === last || !root.contains(active))) {
    e.preventDefault()
    first.focus()
  }
}

function DialogContent({ className, children, onKeyDown, ...props }: DialogPrimitive.Popup.Props) {
  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Popup
        data-slot="dialog-content"
        className={cn(
          "fixed top-1/2 left-1/2 z-50 grid w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 gap-5 rounded-3xl border border-border/70 bg-card p-6 shadow-[0_30px_80px_-20px_rgb(15_23_42/0.45)] outline-none duration-300 [animation-timing-function:cubic-bezier(0.22,1,0.36,1)] data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-open:slide-in-from-bottom-3 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 max-h-[calc(100dvh-2rem)] overflow-y-auto sm:p-7 motion-reduce:animate-none max-sm:top-auto max-sm:bottom-0 max-sm:left-0 max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none max-sm:rounded-t-3xl max-sm:border-x-0 max-sm:border-b-0 max-sm:pb-[calc(1.5rem+env(safe-area-inset-bottom))] max-sm:max-h-[92dvh] max-sm:data-open:slide-in-from-bottom-16 max-sm:data-open:zoom-in-100 max-sm:data-closed:slide-out-to-bottom-16 max-sm:data-closed:zoom-out-100 max-sm:before:mx-auto max-sm:before:-mb-1 max-sm:before:h-1 max-sm:before:w-10 max-sm:before:rounded-full max-sm:before:bg-border max-sm:before:content-['']",
          className
        )}
        {...props}
        onKeyDown={(e) => {
          ;(onKeyDown as ((e: React.KeyboardEvent<HTMLDivElement>) => void) | undefined)?.(e)
          trapTab(e)
        }}
      >
        {children}
        <DialogPrimitive.Close
          data-slot="dialog-close-icon"
          className="absolute top-4 end-4 rounded-lg p-1 text-muted-foreground opacity-70 outline-none transition-all hover:bg-muted hover:opacity-100 hover:text-foreground motion-reduce:transition-none max-md:top-2 max-md:end-2 max-md:flex max-md:size-11 max-md:items-center max-md:justify-center focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none"
        >
          <XIcon className="size-4" />
          <span className="sr-only">Close</span>
        </DialogPrimitive.Close>
      </DialogPrimitive.Popup>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="dialog-header" className={cn("flex flex-col gap-1.5", className)} {...props} />
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn("flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end max-sm:[&>*]:w-full", className)}
      {...props}
    />
  )
}

function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("pe-6 text-base font-semibold [overflow-wrap:anywhere] max-md:pe-10", className)}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogTrigger,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
}
