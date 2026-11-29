"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Loader2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { backspaceRemove, filterOptions, nextActive, toggleValue, type Option } from "@/components/dashboard/ui/form-logic";
import { shellClass, type FieldControlProps } from "@/components/dashboard/ui/Field";

export type { Option };

interface CoreProps extends Partial<FieldControlProps> {
  options: readonly Option[];
  selected: readonly string[];
  onSelectedChange: (next: string[]) => void;
  multiple: boolean;
  placeholder?: string;
  loading?: boolean;
  disabled?: boolean;
  emptyText?: string;
  listLabel?: string;
  name?: string;
  className?: string;
}

/**
 * Editable combobox (ARIA 1.2 "list autocomplete"): focus stays in the text input, the highlighted option is exposed
 * with aria-activedescendant. Keys: ArrowDown/ArrowUp open and move (skipping disabled, wrapping), Enter picks the
 * highlighted option (and never submits the form while the list is open), Escape closes (and does not reach a parent
 * dialog), Tab closes, Backspace on an empty multi-select removes the last chip.
 */
function ComboboxCore({ options, selected, onSelectedChange, multiple, placeholder, loading, disabled, emptyText = "No matches", listLabel = "Suggestions", name, className, id, ...aria }: CoreProps) {
  const uid = useId();
  const listId = `${uid}-list`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [typing, setTyping] = useState(false);
  const [active, setActive] = useState(-1);
  const [announce, setAnnounce] = useState("");
  const [pos, setPos] = useState<CSSProperties | null>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const byValue = useMemo(() => new Map(options.map((o) => [o.value, o])), [options]);
  const filtered = useMemo(() => filterOptions(options, typing ? query : ""), [options, query, typing]);
  const selectedLabel = !multiple && selected[0] ? (byValue.get(selected[0])?.label ?? "") : "";
  const inputValue = typing ? query : multiple ? "" : selectedLabel;
  const optId = (i: number) => `${uid}-o-${i}`;

  useEffect(() => {
    if (open && active >= 0) document.getElementById(optId(active))?.scrollIntoView({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, active]);

  // The popup renders in a portal so overflow-hidden/auto ancestors never clip it. Inside a dialog it portals into the
  // dialog popup (keeps the focus trap and outside-press logic intact) with absolute coords; elsewhere into <body>
  // with fixed coords. It flips above the field when there is not enough room below.
  const place = useCallback(() => {
    const anchor = shellRef.current;
    if (!anchor) return;
    const r = anchor.getBoundingClientRect();
    const host = anchor.closest<HTMLElement>('[role="dialog"]');
    setHost(host);
    const vh = window.innerHeight;
    const below = vh - r.bottom - 12;
    const above = r.top - 12;
    const flip = below < 160 && above > below;
    const maxHeight = Math.max(120, Math.min(240, flip ? above : below));
    const hr = host?.getBoundingClientRect();
    const left = r.left - (hr ? hr.left - host!.scrollLeft : 0);
    const topInHost = hr ? r.top - hr.top + host!.scrollTop : r.top;
    const bottomInHost = hr ? r.bottom - hr.top + host!.scrollTop : r.bottom;
    const next: CSSProperties = { position: host ? "absolute" : "fixed", left, width: r.width, maxHeight };
    if (flip) next.bottom = (hr ? host!.scrollHeight : vh) - topInHost + 4;
    else next.top = bottomInHost + 4;
    setPos(next);
  }, []);
  useLayoutEffect(() => {
    if (!open) return;
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [open, place, selected.length, query]);

  const close = useCallback(() => { setOpen(false); setTyping(false); setQuery(""); setActive(-1); }, []);

  const openList = (from: "first" | "last" | "selected") => {
    setOpen(true);
    const list = filterOptions(options, typing ? query : "");
    if (from === "selected" && !multiple && selected[0]) {
      const i = list.findIndex((o) => o.value === selected[0]);
      if (i >= 0) { setActive(i); return; }
    }
    setActive(nextActive(list, -1, from === "last" ? "ArrowUp" : "ArrowDown"));
  };

  const pick = (opt: Option | undefined) => {
    if (!opt || opt.disabled) return;
    if (multiple) {
      const next = toggleValue(selected, opt.value);
      onSelectedChange(next);
      setAnnounce(`${opt.label} ${next.includes(opt.value) ? "added" : "removed"}. ${next.length} selected.`);
      setQuery(""); setTyping(false);
      inputRef.current?.focus();
    } else {
      onSelectedChange([opt.value]);
      close();
    }
  };

  const remove = (value: string) => {
    onSelectedChange(selected.filter((v) => v !== value));
    setAnnounce(`${byValue.get(value)?.label ?? value} removed.`);
    inputRef.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        if (!open) openList("selected");
        else setActive((a) => nextActive(filtered, a, "ArrowDown"));
        break;
      case "ArrowUp":
        e.preventDefault();
        if (!open) openList("last");
        else setActive((a) => nextActive(filtered, a, "ArrowUp"));
        break;
      case "Enter":
        if (open) { e.preventDefault(); if (active >= 0) pick(filtered[active]); }
        break;
      case "Escape":
        if (open || typing) { e.preventDefault(); e.stopPropagation(); close(); }
        break;
      case "Tab":
        close();
        break;
      case "Backspace":
        if (multiple && !inputValue && selected.length) {
          const next = backspaceRemove(selected, query);
          const gone = selected[selected.length - 1];
          onSelectedChange(next);
          setAnnounce(`${byValue.get(gone)?.label ?? gone} removed.`);
        }
        break;
    }
  };

  const onChange = (v: string) => {
    setQuery(v); setTyping(true); setOpen(true);
    setActive(nextActive(filterOptions(options, v), -1, "ArrowDown"));
  };

  const invalid = aria["aria-invalid"] === true;
  const activeId = open && active >= 0 && filtered[active] ? optId(active) : undefined;

  return (
    <div ref={rootRef} className={cn("relative min-w-0", className)} onBlur={(e) => { const t = e.relatedTarget as Node | null; if (!rootRef.current?.contains(t) && !listRef.current?.contains(t)) close(); }}>
      <div ref={shellRef} data-fk data-invalid={invalid ? "" : undefined} data-disabled={disabled ? "" : undefined} className={cn(shellClass, "flex-wrap gap-1 py-1 pe-1")} onMouseDown={(e) => { if (e.target !== inputRef.current && !(e.target as HTMLElement).closest("button")) { e.preventDefault(); inputRef.current?.focus(); } }}>
        {multiple && selected.map((v) => {
          const o = byValue.get(v);
          return (
            <span key={v} className="ms-1 inline-flex min-h-8 max-w-full items-center rounded-md bg-secondary ps-2 text-sm text-secondary-foreground">
              <span className="truncate [overflow-wrap:anywhere]" title={o?.label ?? v}>{o?.label ?? v}</span>
              <button type="button" disabled={disabled} onClick={() => remove(v)} aria-label={`Remove ${o?.label ?? v}`} className="relative ms-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors duration-(--dur-fast) after:absolute after:-inset-1.5 hover:bg-foreground/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none">
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </span>
          );
        })}
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          autoComplete="off"
          spellCheck={false}
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={activeId}
          aria-invalid={aria["aria-invalid"]}
          aria-describedby={aria["aria-describedby"]}
          aria-required={aria["aria-required"]}
          aria-busy={loading || undefined}
          disabled={disabled}
          placeholder={multiple && selected.length ? undefined : placeholder}
          value={inputValue}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          onFocus={(e) => { if (!multiple) e.currentTarget.select(); if (!disabled && !open) openList("selected"); }}
          onClick={() => { if (!disabled && !open) openList("selected"); }}
          className="min-h-9 min-w-24 flex-1 bg-transparent px-2 text-base focus-visible:outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed md:min-h-7 md:text-sm"
        />
        {loading
          ? <Loader2 className="me-2 size-4 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none" aria-hidden="true" />
          : <button type="button" tabIndex={-1} aria-label="Toggle options" aria-hidden="true" disabled={disabled} onClick={() => { if (open) close(); else { inputRef.current?.focus(); openList("selected"); } }} className="me-1 inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors duration-(--dur-fast) hover:text-foreground motion-reduce:transition-none"><ChevronDown className={cn("size-4 transition-transform duration-(--dur-fast) motion-reduce:transition-none", open && "rotate-180")} /></button>}
      </div>
      {open && pos && typeof document !== "undefined" && createPortal(
        <ul ref={listRef} id={listId} style={pos} onMouseDown={(e) => e.preventDefault()} role="listbox" aria-label={listLabel} aria-multiselectable={multiple || undefined} className="z-[100] overflow-auto overscroll-contain rounded-xl border border-border/80 bg-popover/95 p-1.5 text-popover-foreground shadow-xl shadow-black/10 backdrop-blur-md">
          {loading && filtered.length === 0 ? (
            <li role="presentation" className="px-3 py-2 text-sm text-muted-foreground">Loading…</li>
          ) : filtered.length === 0 ? (
            <li role="presentation" className="px-3 py-2 text-sm text-muted-foreground">{emptyText}</li>
          ) : filtered.map((o, i) => {
            const sel = selected.includes(o.value);
            return (
              <li
                key={o.value}
                id={optId(i)}
                role="option"
                aria-selected={sel}
                aria-disabled={o.disabled || undefined}
                data-fk-option=""
                data-active={i === active ? "" : undefined}
                onMouseDown={(e) => e.preventDefault()}
                onMouseMove={() => { if (!o.disabled && i !== active) setActive(i); }}
                onClick={() => pick(o)}
                className={cn("flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm font-medium transition-colors duration-100 md:min-h-9", i === active && "bg-accent/80 text-accent-foreground", sel && "font-semibold text-foreground", o.disabled && "cursor-not-allowed opacity-40")}
              >
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{o.label}{o.hint && <span className="ms-2 text-xs text-muted-foreground">{o.hint}</span>}</span>
                {sel && <Check className="size-4 shrink-0 text-primary-ink" aria-hidden="true" />}
              </li>
            );
          })}
        </ul>,
        host ?? document.body,
      )}
      <div className="sr-only" role="status" aria-live="polite">{announce || (open && typing ? (filtered.length ? `${filtered.length} ${filtered.length === 1 ? "result" : "results"} available` : emptyText) : "")}</div>
      {name && (multiple ? selected.map((v) => <input key={v} type="hidden" name={name} value={v} />) : <input type="hidden" name={name} value={selected[0] ?? ""} />)}
    </div>
  );
}

type Shared = Omit<CoreProps, "selected" | "onSelectedChange" | "multiple">;

/** Single-value searchable select. `value` is the option value or null. */
export function Combobox({ value, onValueChange, ...rest }: Shared & { value: string | null; onValueChange: (v: string | null) => void }) {
  return <ComboboxCore {...rest} multiple={false} selected={value ? [value] : []} onSelectedChange={(n) => onValueChange(n[0] ?? null)} />;
}

/** Multi-value picker with removable chips. */
export function MultiSelect({ values, onValuesChange, ...rest }: Shared & { values: readonly string[]; onValuesChange: (v: string[]) => void }) {
  return <ComboboxCore {...rest} multiple selected={values} onSelectedChange={onValuesChange} />;
}
