"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

// Storefront dropdown: a styled, accessible replacement for the native <select>.
// Keyboard: Enter/Space/ArrowDown opens, ArrowUp/Down moves, Home/End jump, Enter selects, Escape or Tab closes.
// Screen readers get the same listbox semantics as a native select (button with aria-haspopup="listbox").

export type SelectOption = { value: string; label: string; disabled?: boolean };

export function StorefrontSelect({
  id,
  name,
  value,
  onChange,
  options,
  disabled = false,
  placeholder = "Select",
  className,
  size = "md",
  ariaLabel,
}: {
  id?: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  size?: "md" | "lg";
  ariaLabel?: string;
}) {
  const autoId = useId();
  const btnId = id ?? `${autoId}-btn`;
  const listId = `${autoId}-list`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const rootRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const selectedIndex = options.findIndex((o) => o.value === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  useEffect(() => {
    if (open) listRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent | TouchEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
    };
  }, [open]);

  function openMenu() {
    if (disabled) return;
    setActive(selectedIndex >= 0 ? selectedIndex : options.findIndex((o) => !o.disabled));
    setOpen(true);
  }
  function closeMenu(returnFocus = true) {
    setOpen(false);
    if (returnFocus) btnRef.current?.focus();
  }
  function choose(i: number) {
    const opt = options[i];
    if (!opt || opt.disabled) return;
    onChange(opt.value);
    closeMenu();
  }
  function step(dir: 1 | -1) {
    if (options.length === 0) return;
    let i = active;
    for (let n = 0; n < options.length; n++) {
      i = (i + dir + options.length) % options.length;
      if (!options[i].disabled) {
        setActive(i);
        return;
      }
    }
  }

  function onKey(e: KeyboardEvent<HTMLButtonElement | HTMLUListElement>) {
    if (!open) {
      if (["Enter", " ", "ArrowDown", "ArrowUp"].includes(e.key)) {
        e.preventDefault();
        openMenu();
      }
      return;
    }
    if (e.key === "ArrowDown") { e.preventDefault(); step(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); step(-1); }
    else if (e.key === "Home") { e.preventDefault(); setActive(options.findIndex((o) => !o.disabled)); }
    else if (e.key === "End") { e.preventDefault(); for (let i = options.length - 1; i >= 0; i--) if (!options[i].disabled) { setActive(i); break; } }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(active); }
    else if (e.key === "Escape") { e.preventDefault(); closeMenu(); }
    else if (e.key === "Tab") { setOpen(false); }
  }

  const size_ = size === "lg" ? "h-12 text-[15px]" : "h-11 text-sm";

  return (
    <div ref={rootRef} className={cn("relative inline-flex min-w-0", className)}>
      {name && <input type="hidden" name={name} value={value} />}
      <button
        ref={btnRef}
        id={btnId}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        onClick={() => (open ? closeMenu(false) : openMenu())}
        onKeyDown={onKey}
        className={cn(
          "group inline-flex w-full min-w-0 items-center justify-between gap-3 rounded-full border border-border/80 bg-card ps-4 pe-3 font-semibold text-foreground shadow-sm transition-all duration-200 hover:border-primary/40 hover:shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-50 motion-reduce:transition-none",
          open && "border-primary/50 shadow-md",
          size_
        )}
      >
        <span className={cn("truncate", !selected && "text-muted-foreground")}>{selected ? selected.label : placeholder}</span>
        <ChevronDown aria-hidden="true" className={cn("size-4 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none", open && "rotate-180 text-primary-ink")} />
      </button>

      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-labelledby={btnId}
          tabIndex={-1}
          onKeyDown={onKey}
          ref={listRef}
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          className="absolute start-0 top-[calc(100%+6px)] z-50 max-h-72 w-full min-w-[12rem] overflow-y-auto rounded-2xl border border-border/70 bg-popover p-1.5 text-popover-foreground shadow-[0_18px_40px_-12px_rgba(0,0,0,0.25)] ring-1 ring-black/5 focus:outline-none motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-95"
        >
          {options.map((o, i) => {
            const isSelected = o.value === value;
            const isActive = i === active;
            return (
              <li
                key={o.value}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={isSelected}
                aria-disabled={o.disabled || undefined}
                onMouseEnter={() => !o.disabled && setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(i)}
                className={cn(
                  "flex min-h-10 cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2 text-sm transition-colors",
                  isActive && "bg-primary/10 text-primary-ink",
                  !isActive && "text-foreground",
                  isSelected && "font-semibold",
                  o.disabled && "cursor-not-allowed opacity-45"
                )}
              >
                <span className="truncate">{o.label}</span>
                {isSelected && <Check aria-hidden="true" className="size-4 shrink-0 text-primary-ink" />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
