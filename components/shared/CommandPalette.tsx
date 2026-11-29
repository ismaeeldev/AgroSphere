"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { cn } from "@/lib/utils"
import { Kbd } from "@/components/ui/kbd"
import { CommandInput, CommandList, CommandGroup, CommandItem, CommandEmpty } from "@/components/ui/command"

export type CommandPaletteItem = {
  label: string
  href: string
  group?: string
  keywords?: string[]
}

function matches(item: CommandPaletteItem, q: string) {
  if (!q) return true
  const hay = [item.label, item.group ?? "", ...(item.keywords ?? [])].join(" ").toLowerCase()
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((t) => hay.includes(t))
}

export function CommandPalette({
  items,
  placeholder = "Search pages and actions...",
  trigger,
  className,
}: {
  items: CommandPaletteItem[]
  placeholder?: string
  /** Optional custom trigger content. Default shows "Search" + Ctrl K. */
  trigger?: React.ReactNode
  className?: string
}) {
  const router = useRouter()
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState("")
  const [active, setActive] = React.useState(0)
  const listId = React.useId()
  const listRef = React.useRef<HTMLDivElement>(null)

  const filtered = React.useMemo(() => items.filter((i) => matches(i, query)), [items, query])
  const groups = React.useMemo(() => {
    const map = new Map<string, { item: CommandPaletteItem; index: number }[]>()
    filtered.forEach((item, index) => {
      const g = item.group ?? ""
      if (!map.has(g)) map.set(g, [])
      map.get(g)!.push({ item, index })
    })
    return Array.from(map.entries())
  }, [filtered])

  React.useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        setOpen((o) => !o)
      }
    }
    // Shell search buttons (mobile drawer) open the same palette through this event.
    const onOpen = () => setOpen(true)
    window.addEventListener("keydown", onKey)
    window.addEventListener("shell:open-palette", onOpen)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("shell:open-palette", onOpen)
    }
  }, [])

  function handleOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setQuery("")
      setActive(0)
    }
  }

  function go(item: CommandPaletteItem) {
    handleOpenChange(false)
    router.push(item.href)
  }

  React.useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" })
  }, [active])

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault()
      if (filtered.length) setActive((a) => (a + 1) % filtered.length)
    } else if (e.key === "ArrowUp") {
      e.preventDefault()
      if (filtered.length) setActive((a) => (a - 1 + filtered.length) % filtered.length)
    } else if (e.key === "Home") {
      e.preventDefault()
      setActive(0)
    } else if (e.key === "End") {
      e.preventDefault()
      setActive(Math.max(0, filtered.length - 1))
    } else if (e.key === "Enter") {
      e.preventDefault()
      const it = filtered[active]
      if (it) go(it)
    } else if (e.key === "Tab") {
      // Single tab stop: keep focus trapped in the input.
      e.preventDefault()
    }
  }

  const optionId = (i: number) => `${listId}-opt-${i}`

  return (
    <DialogPrimitive.Root open={open} onOpenChange={handleOpenChange}>
      <DialogPrimitive.Trigger
        className={cn(
          "inline-flex h-9 max-md:min-h-11 items-center gap-2 rounded-md border bg-background px-3 text-sm text-muted-foreground transition-colors duration-150 hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none motion-reduce:transition-none",
          className
        )}
      >
        {trigger ?? (
          <>
            <span>Search</span>
            <Kbd>Ctrl K</Kbd>
          </>
        )}
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/30 duration-150 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <DialogPrimitive.Popup
          aria-label="Command palette"
          className="fixed top-[15vh] left-1/2 z-50 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-md outline-none focus-visible:ring-2 focus-visible:ring-ring duration-150 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0"
        >
          <DialogPrimitive.Title className="sr-only">Command palette</DialogPrimitive.Title>
          <CommandInput
            autoFocus
            value={query}
            placeholder={placeholder}
            aria-label="Search"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={filtered.length ? optionId(active) : undefined}
            onChange={(e) => {
              setQuery(e.target.value)
              setActive(0)
            }}
            onKeyDown={onKeyDown}
          />
          <div ref={listRef}>
            <CommandList id={listId} aria-label="Results">
              {filtered.length === 0 && <CommandEmpty>No results for &ldquo;{query}&rdquo;</CommandEmpty>}
              {groups.map(([g, rows]) => (
                <CommandGroup key={g} heading={g || undefined}>
                  {rows.map(({ item, index }) => (
                    <CommandItem
                      key={item.href + item.label}
                      id={optionId(index)}
                      data-index={index}
                      selected={index === active}
                      onMouseMove={() => active !== index && setActive(index)}
                      onClick={() => go(item)}
                    >
                      {item.label}
                    </CommandItem>
                  ))}
                </CommandGroup>
              ))}
            </CommandList>
          </div>
          {/* Keyboard hints mean nothing on a touch screen. */}
          <div className="flex items-center gap-3 border-t px-3 py-2 text-xs text-muted-foreground max-md:hidden">
            <span className="flex items-center gap-1">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd> navigate
            </span>
            <span className="flex items-center gap-1">
              <Kbd>↵</Kbd> open
            </span>
            <span className="flex items-center gap-1">
              <Kbd>Esc</Kbd> close
            </span>
          </div>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
