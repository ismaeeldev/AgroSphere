import Link from "next/link";
import type { RelatedApplication } from "@/lib/tenant-related-applications";

/** F-109 / F-712: earlier applications with the same registration number or owner email. A hint for the reviewer, never a block. */
export function RelatedApplicationsNotice({ items }: { items: RelatedApplication[] }) {
  if (items.length === 0) return null;
  return (
    <section role="status" aria-labelledby="related-apps-h" className="rounded-lg border border-warning/50 bg-warning/15 px-4 py-3 text-sm text-foreground">
      <h2 id="related-apps-h" className="font-semibold">{items.length} earlier {items.length === 1 ? "application matches" : "applications match"} this one</h2>
      <ul className="mt-2 flex flex-col gap-1.5">
        {items.map((r) => (
          <li key={r.id}>
            <Link href={`/super-admin/tenants/${encodeURIComponent(r.id)}`} className="font-medium underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">{r.name}</Link>
            {" "}({r.status}, {r.plan}, {r.createdAt.toISOString().slice(0, 10)}) - same {r.matchedOn.join(" and ")}
            {r.rejectionReason ? <span className="block text-muted-foreground">Earlier rejection reason: {r.rejectionReason}</span> : null}
            {r.status === "active" && r.trialEndsAt ? <span className="block text-muted-foreground">Trial ended {r.trialEndsAt.toISOString().slice(0, 10)}</span> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
