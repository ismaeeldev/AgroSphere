"use client"

import * as React from "react"
import { Accordion as AccordionPrimitive } from "@base-ui/react/accordion"
import { ChevronDownIcon } from "lucide-react"
import { cn } from "@/lib/utils"

// This project's first Accordion — built on @base-ui/react's Accordion primitive, following the
// same wrapping convention as alert-dialog.tsx/sheet.tsx (no shadcn Accordion existed to copy
// from directly, since this project uses base-ui rather than Radix).
function Accordion({ ...props }: AccordionPrimitive.Root.Props) {
  return <AccordionPrimitive.Root data-slot="accordion" {...props} />
}

function AccordionItem({ className, ...props }: AccordionPrimitive.Item.Props) {
  return (
    <AccordionPrimitive.Item
      data-slot="accordion-item"
      className={cn("border-b last:border-b-0", className)}
      {...props}
    />
  )
}

function AccordionTrigger({
  className,
  children,
  ...props
}: AccordionPrimitive.Trigger.Props) {
  return (
    <AccordionPrimitive.Header>
      <AccordionPrimitive.Trigger
        data-slot="accordion-trigger"
        className={cn(
          "flex w-full items-center justify-between gap-4 py-4 text-start text-sm font-medium outline-none transition-all motion-reduce:transition-none hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&[data-panel-open]>svg]:rotate-180",
          className
        )}
        {...props}
      >
        {children}
        <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none" />
      </AccordionPrimitive.Trigger>
    </AccordionPrimitive.Header>
  )
}

function AccordionPanel({ className, children, ...props }: AccordionPrimitive.Panel.Props) {
  return (
    <AccordionPrimitive.Panel
      data-slot="accordion-panel"
      // base-ui exposes the panel's measured content height live via the --accordion-panel-height
      // CSS custom property specifically so height can be transitioned (the panel's own height
      // isn't a fixed value Tailwind can target directly, since content length varies per item).
      // Previously this only faded opacity via tw-animate-css's animate-in/animate-out (a CSS
      // *animation*) — height jumped to full instantly with no transition, a real "abrupt snap"
      // gap on a page this trust-sensitive (confirmed via Playwright: panel height samples at
      // 30ms intervals during open were flat at full height from frame one). Mixing a CSS
      // *transition* (for height) with a CSS *animation* (animate-in/out) on the same element is
      // explicitly unsupported by base-ui ("CSS transitions and CSS animations both detected on
      // Collapsible or Accordion panel" — a real runtime warning that also broke the page,
      // confirmed live). Fixed by driving BOTH height and opacity through one transition, keyed
      // off data-starting-style/data-ending-style, matching base-ui's own documented pattern —
      // no animate-in/animate-out classes here at all.
      className="h-(--accordion-panel-height) overflow-hidden text-sm opacity-100 transition-[height,opacity] duration-300 ease-out motion-reduce:transition-none data-[ending-style]:h-0 data-[ending-style]:opacity-0 data-[starting-style]:h-0 data-[starting-style]:opacity-0"
      {...props}
    >
      <div className={cn("pb-4 text-muted-foreground", className)}>{children}</div>
    </AccordionPrimitive.Panel>
  )
}

export { Accordion, AccordionItem, AccordionTrigger, AccordionPanel }
