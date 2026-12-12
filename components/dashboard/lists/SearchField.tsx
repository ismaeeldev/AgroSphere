"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Loader2, Search, X } from "lucide-react";

/** Debounce a value; `pending` is true from the keystroke until the debounced value catches up. */
export function useDebounced<T>(value: T, delay = 300): { debounced: T; pending: boolean } {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    if (Object.is(value, debounced)) return;
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, debounced, delay]);
  return { debounced, pending: !Object.is(value, debounced) };
}

/**
 * Search input with an instant pending indicator (shown while the debounce is waiting or the parent is fetching)
 * and a clear button. The visible label is sr-only; the spinner is announced through a polite status.
 */
export function SearchField({
  label,
  value,
  onChange,
  placeholder = "Search",
  busy = false,
  delay = 300,
  onDebouncedChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  /** Parent is fetching the debounced query. */
  busy?: boolean;
  delay?: number;
  onDebouncedChange?: (v: string) => void;
}) {
  const { debounced, pending } = useDebounced(value, delay);
  const last = useRef(debounced);
  useEffect(() => {
    if (last.current !== debounced) {
      last.current = debounced;
      onDebouncedChange?.(debounced);
    }
  }, [debounced, onDebouncedChange]);
  const showSpinner = pending || busy;
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  // Clearing (button or Esc) empties the field and keeps the caret in it, so a keyboard user can type the next query.
  const clear = () => {
    onChange("");
    inputRef.current?.focus();
  };
  return (
    <div role="search" className="group/search relative w-full max-w-sm">
      <label className="sr-only" htmlFor={id}>
        {label}
      </label>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground transition-colors duration-150 group-focus-within/search:text-primary-ink motion-reduce:transition-none" aria-hidden="true" />
      <input
        id={id}
        ref={inputRef}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && value) {
            e.preventDefault();
            e.stopPropagation();
            clear();
          }
        }}
        placeholder={placeholder}
        className="min-h-11 w-full sm:min-h-9 [&::-webkit-search-cancel-button]:hidden rounded-lg border border-input bg-background pl-9 pr-16 text-sm shadow-xs outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-muted-foreground hover:border-foreground/25 focus-visible:border-primary-ink/60 focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none sm:min-h-9"
      />
      <span role="status" aria-live="polite" className="sr-only">
        {showSpinner ? "Searching" : ""}
      </span>
      <div className="absolute right-1 top-1/2 flex -translate-y-1/2 items-center">
        {showSpinner && <Loader2 aria-hidden="true" className="mr-1 size-4 animate-spin text-muted-foreground motion-reduce:animate-none" />}
        {value && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={clear}
            className="inline-flex size-11 items-center justify-center rounded-md outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring sm:size-8"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
