"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronsUpDown, Loader2, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { LinkedProductDTO } from "@/lib/case-studies/shared";

interface Option {
  id: string;
  name: string;
}

interface ProductComboboxProps {
  value: LinkedProductDTO | null;
  onChange: (product: LinkedProductDTO | null) => void;
  id?: string;
}

// Module 9.2 — searchable picker over the tenant's OWN active, non-archived products (server-side
// search, 20 results). A hand-built ARIA combobox (input + listbox, arrow keys / Enter / Escape)
// since components/ui has no Combobox primitive. When the already-linked product has since been
// archived, the field keeps showing its name plus an italic note instead of silently looking fine.
export function ProductCombobox({ value, onChange, id }: ProductComboboxProps) {
  const autoId = useId();
  const inputId = id ?? `${autoId}-input`;
  const listId = `${autoId}-list`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<(Option & { image: string | null })[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const seq = useRef(0);

  useEffect(() => {
    if (!open) return;
    const mySeq = ++seq.current;
    const t = setTimeout(async () => {
      setLoading(true);
      setFailed(false);
      try {
        const res = await fetch(`/api/dashboard/case-studies/products?q=${encodeURIComponent(query)}`, { cache: "no-store" });
        if (!res.ok) throw new Error("load");
        const body = await res.json();
        if (mySeq !== seq.current) return;
        setOptions(body.products ?? []);
        setActive(0);
      } catch {
        if (mySeq === seq.current) setFailed(true);
      } finally {
        if (mySeq === seq.current) setLoading(false);
      }
    }, 200);
    return () => clearTimeout(t);
  }, [open, query]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const pick = (o: Option & { image: string | null }) => {
    onChange({ id: o.id, name: o.name, image: o.image, archived: false });
    setOpen(false);
    setQuery("");
  };

  return (
    <div ref={wrapRef} className="relative">
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Input
            id={inputId}
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={open && options[active] ? `${listId}-${options[active].id}` : undefined}
            autoComplete="off"
            placeholder={value ? value.name : "Search your active products"}
            value={open ? query : value ? value.name : ""}
            onFocus={() => setOpen(true)}
            onClick={() => setOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setOpen(true);
                setActive((a) => Math.min(a + 1, Math.max(options.length - 1, 0)));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => Math.max(a - 1, 0));
              } else if (e.key === "Enter" && open && options[active]) {
                e.preventDefault();
                pick(options[active]);
              } else if (e.key === "Tab" && open) {
                setOpen(false);
              } else if (e.key === "Escape" && open) {
                e.preventDefault();
                e.stopPropagation();
                setOpen(false);
              }
            }}
            className="pr-8"
          />
          <ChevronsUpDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        </div>
        {value && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Unlink product"
            onClick={() => {
              onChange(null);
              setQuery("");
            }}
            className="focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        )}
      </div>

      {open && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-md"
        >
          {loading && options.length === 0 && (
            <li className="flex items-center gap-2 px-2 py-2 text-sm text-muted-foreground" role="presentation">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Searching...
            </li>
          )}
          {failed && (
            <li className="px-2 py-2 text-sm text-destructive" role="presentation">
              Couldn&apos;t load products. Check your connection and try again.
            </li>
          )}
          {!loading && !failed && options.length === 0 && (
            <li className="px-2 py-2 text-sm text-muted-foreground" role="presentation">
              {query ? "No active products match that search." : "You have no active products yet."}
            </li>
          )}
          {options.map((o, i) => (
            <li
              key={o.id}
              id={`${listId}-${o.id}`}
              role="option"
              aria-selected={value?.id === o.id}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(o)}
              onMouseEnter={() => setActive(i)}
              className={cn(
                "flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm",
                i === active && "bg-muted"
              )}
            >
              <span className="truncate">{o.name}</span>
              {value?.id === o.id && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
