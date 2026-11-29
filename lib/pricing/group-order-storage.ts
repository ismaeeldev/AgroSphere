import { MAX_GROUP_ORDER_MEMBERS, type ReconcilableMember } from "@/lib/pricing/volume-pricing";

// Module 12.4 - the Group Order working state lives in the BROWSER (sessionStorage) between /cart and
// /checkout and is copied to Order.groupOrderMembers by create-session. Informational only; the server
// re-sanitises it and never trusts it for pricing. Every access is try/catch (private mode etc.).
export const GROUP_ORDER_KEY = "agro:group-order:v1";

export interface StoredGroupOrder {
  enabled: boolean;
  members: (ReconcilableMember & { name: string; quantity: number })[];
}

export function readGroupOrder(storage: Pick<Storage, "getItem"> | null): StoredGroupOrder {
  try {
    const raw = storage?.getItem(GROUP_ORDER_KEY);
    if (!raw) return { enabled: false, members: [] };
    const j = JSON.parse(raw) as Partial<StoredGroupOrder>;
    const members = Array.isArray(j.members)
      ? j.members
          .filter((m) => m && typeof m.name === "string" && Number.isInteger(m.quantity))
          .slice(0, MAX_GROUP_ORDER_MEMBERS)
          .map((m) => ({ name: m.name, quantity: m.quantity, ...(typeof m.productId === "string" ? { productId: m.productId } : {}) }))
      : [];
    return { enabled: j.enabled === true, members };
  } catch {
    return { enabled: false, members: [] };
  }
}

export function writeGroupOrder(storage: Pick<Storage, "setItem"> | null, v: StoredGroupOrder): void {
  try {
    storage?.setItem(GROUP_ORDER_KEY, JSON.stringify(v));
  } catch {
    /* storage unavailable: the group order is simply not remembered */
  }
}

/** Members to send to create-session (undefined unless the box is checked and at least one row exists). */
export function groupOrderPayload(v: StoredGroupOrder): StoredGroupOrder["members"] | undefined {
  return v.enabled && v.members.length > 0 ? v.members : undefined;
}
