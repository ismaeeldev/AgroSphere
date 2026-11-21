"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { readGroupOrder, writeGroupOrder } from "@/lib/pricing/group-order-storage";
import { MAX_GROUP_ORDER_MEMBERS, reconcileGroupMembers, validateMemberRows } from "@/lib/pricing/volume-pricing";

// Module 12.4 - "This is a group order" on /cart. Single payer, single checkout: the member list is an
// informational record only (stored on Order.groupOrderMembers at checkout), never a multi-payer flow.
interface Row {
  /** Stable React key + touched-state identity (indexes shift when a row is removed). */
  rid: number;
  name: string;
  quantity: string;
  productId: string;
}
export interface GroupLine {
  id: string;
  name: string;
}

const FIELD =
  "min-h-11 w-full rounded-lg border border-input bg-background px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring aria-invalid:border-destructive sm:text-sm";

export function GroupOrderForm({ lines }: { lines: GroupLine[] }) {
  const uid = useId();
  const [enabled, setEnabled] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [touched, setTouched] = useState<ReadonlySet<number>>(new Set());
  const nextRid = useRef(1);
  const [removedNote, setRemovedNote] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);

  // Restore after mount (sessionStorage is not available during SSR).
  useEffect(() => {
    const s = readGroupOrder(window.sessionStorage);
    /* eslint-disable react-hooks/set-state-in-effect */
    setEnabled(s.enabled);
    setRows(s.members.map((m) => ({ rid: nextRid.current++, name: m.name, quantity: String(m.quantity), productId: m.productId ?? "" })));
    setHydrated(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  // Stale-item reconciliation: member rows pointing at a cart line that no longer exists are removed
  // in the same pass the cart re-renders (derive-state-during-render, no extra frame).
  const { kept, removed } = reconcileGroupMembers(rows, lines.map((l) => l.id));
  if (removed.length > 0) {
    setRows(kept);
    setRemovedNote(`${removed.length} member ${removed.length === 1 ? "entry was" : "entries were"} removed because the product is no longer in your cart.`);
  }

  useEffect(() => {
    if (!hydrated) return;
    writeGroupOrder(window.sessionStorage, {
      enabled,
      members: rows
        .map((r) => ({ name: r.name.trim(), quantity: Number.isInteger(Number(r.quantity)) ? Number(r.quantity) : 0, ...(r.productId ? { productId: r.productId } : {}) }))
        .filter((m) => m.name && m.quantity > 0),
    });
  }, [enabled, rows, hydrated]);

  const errors = validateMemberRows(rows);
  const total = rows.reduce((s, r) => s + (Number.isInteger(Number(r.quantity)) ? Number(r.quantity) : 0), 0);
  const patch = (i: number, p: Partial<Row>) => setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...p } : r)));
  const touch = (rid: number) => setTouched((t) => new Set(t).add(rid));

  return (
    <section aria-labelledby={`${uid}-h`} className="rounded-2xl border border-border bg-card p-4 text-card-foreground">
      <label className="flex min-h-11 cursor-pointer items-center gap-3">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
          className="size-5 accent-[color:var(--primary)] outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <span id={`${uid}-h`} className="text-base font-semibold">
          This is a group order
        </span>
      </label>
      <p className="text-sm text-muted-foreground">One payer, one checkout. The member list is a record for your cooperative; the total quantity sets the price.</p>
      {removedNote && (
        <p role="status" className="mt-2 text-sm text-muted-foreground">
          {removedNote}
        </p>
      )}
      {enabled && (
        <div className="mt-3">
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">No members added yet — click &apos;Add Member&apos; to start.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {rows.map((r, i) => {
                const err = touched.has(r.rid) ? errors[i] : null;
                return (
                  <li key={r.rid} className="flex flex-col gap-1">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                      <label className="sr-only" htmlFor={`${uid}-n${i}`}>
                        Member {i + 1} name
                      </label>
                      <input
                        id={`${uid}-n${i}`}
                        className={FIELD}
                        placeholder="Farmer name"
                        maxLength={80}
                        value={r.name}
                        onChange={(e) => patch(i, { name: e.target.value })}
                        onBlur={() => touch(r.rid)}
                        aria-invalid={err ? true : undefined}
                        aria-describedby={err ? `${uid}-e${i}` : undefined}
                      />
                      <label className="sr-only" htmlFor={`${uid}-q${i}`}>
                        Member {i + 1} quantity
                      </label>
                      <input
                        id={`${uid}-q${i}`}
                        className={`${FIELD} sm:w-28`}
                        inputMode="numeric"
                        placeholder="Qty"
                        value={r.quantity}
                        onChange={(e) => patch(i, { quantity: e.target.value })}
                        onBlur={() => touch(r.rid)}
                        aria-invalid={err ? true : undefined}
                      />
                      <label className="sr-only" htmlFor={`${uid}-p${i}`}>
                        Member {i + 1} product
                      </label>
                      <select id={`${uid}-p${i}`} className={FIELD} value={r.productId} onChange={(e) => patch(i, { productId: e.target.value })}>
                        <option value="">Any product</option>
                        {lines.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        aria-label={`Remove member ${i + 1}`}
                        onClick={() => setRows((rs) => rs.filter((_, k) => k !== i))}
                        className="flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </button>
                    </div>
                    {err && (
                      <p id={`${uid}-e${i}`} role="alert" className="text-sm text-destructive">
                        {err}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={rows.length >= MAX_GROUP_ORDER_MEMBERS}
              onClick={() => setRows((rs) => [...rs, { rid: nextRid.current++, name: "", quantity: "", productId: "" }])}
              className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-border bg-background px-4 text-sm font-semibold hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Plus className="size-4" aria-hidden="true" />
              Add Member
            </button>
            {rows.length > 0 && (
              <p className="text-sm text-muted-foreground" aria-live="polite">
                {rows.length} of {MAX_GROUP_ORDER_MEMBERS} members, {total} units listed
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
