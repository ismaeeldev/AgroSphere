"use client";

import { createElement, useRef, useState } from "react";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CATEGORY_ICON_NAME_LIST } from "@/lib/category-icons";
import { getCategoryIconComponent } from "./category-icon-map";

interface CategoryIconPickerProps {
  value: string | null;
  onChange: (icon: string) => void;
  /** Noun used in the group's accessible name (default "category"); Module 9.3 passes "crop". */
  label?: string;
}

// Module 6.3 — Popover-triggered grid of curated lucide icons, per the UI Reference. Each button
// is h-10 w-10, selected state bg-secondary/20 ring-2 ring-secondary. The grid is a plain list of
// real <button> elements in DOM order, so Tab/Shift+Tab (and Enter/Space to select) work with zero
// extra keyboard-handling code — Pass IV item 15's "operable via keyboard, not mouse-only"
// requirement is satisfied by this being native interactive markup, not custom click-only divs.
export function CategoryIconPicker({ value, onChange, label = "category" }: CategoryIconPickerProps) {
  const [open, setOpen] = useState(false);
  const gridRef = useRef<HTMLDivElement>(null);
  const COLS = 6;
  // Roving tabindex: only the selected (else first) icon is a tab stop; arrows/Home/End move focus.
  const activeName = value && CATEGORY_ICON_NAME_LIST.includes(value) ? value : CATEGORY_ICON_NAME_LIST[0];

  function onGridKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const buttons = Array.from(gridRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
    const i = buttons.findIndex((b) => b === document.activeElement);
    if (i < 0) return;
    let next = i;
    switch (e.key) {
      case "ArrowRight": next = Math.min(i + 1, buttons.length - 1); break;
      case "ArrowLeft": next = Math.max(i - 1, 0); break;
      case "ArrowDown": next = i + COLS < buttons.length ? i + COLS : i; break;
      case "ArrowUp": next = i - COLS >= 0 ? i - COLS : i; break;
      case "Home": next = 0; break;
      case "End": next = buttons.length - 1; break;
      default: return;
    }
    e.preventDefault();
    e.stopPropagation();
    buttons[next]?.focus();
  }
  // Rendered via createElement, not a JSX tag bound to a locally-derived variable — the icon
  // component varies per-render based on `value`, and the react-hooks/static-components lint
  // rule flags a capitalized-variable-as-JSX-tag pattern here as "creating a component during
  // render" even though this is a lookup, not an actual new component definition.
  const selectedIconElement = createElement(getCategoryIconComponent(value), { className: "h-5 w-5" });

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            className="flex h-11 w-11 items-center justify-center rounded-xl border-input/80 bg-background/80 p-0 shadow-2xs transition-all hover:border-foreground/30 hover:bg-background focus-visible:ring-2 focus-visible:ring-ring sm:h-10 sm:w-10"
          />
        }
      >
        {selectedIconElement}
        <span className="sr-only">Choose an icon</span>
      </PopoverTrigger>
      <PopoverContent
        className="w-80 max-w-[calc(100vw-2rem)] p-3 rounded-2xl border-border/80 shadow-2xl backdrop-blur-md"
        onKeyDown={(e) => {
          // Escape closes ONLY the popover, never the surrounding dialog.
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            e.nativeEvent.stopImmediatePropagation?.();
            setOpen(false);
          }
        }}
      >
        <div
          ref={gridRef}
          onKeyDown={onGridKeyDown}
          role="group"
          aria-label={`Choose a ${label} icon`}
          className="grid grid-cols-6 gap-1.5 max-h-[14.25rem] overflow-y-auto overscroll-contain p-0.5"
        >
          {CATEGORY_ICON_NAME_LIST.map((name) => {
            const Icon = getCategoryIconComponent(name);
            const selected = value === name;
            return (
              <button
                key={name}
                type="button"
                aria-label={name}
                aria-pressed={selected}
                tabIndex={name === activeName ? 0 : -1}
                onClick={() => {
                  onChange(name);
                  setOpen(false);
                }}
                className={cn(
                  "flex size-10 max-md:size-11 items-center justify-center rounded-lg border border-transparent text-muted-foreground outline-none transition-all duration-150 hover:bg-accent/80 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                  selected && "border-primary-ink/40 bg-primary/10 text-primary-ink ring-2 ring-primary-ink/30 font-semibold"
                )}
              >
                <Icon className="size-5" />
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
