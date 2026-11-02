import { SavedFieldsList } from "@/components/storefront/field-mapping/SavedFieldsList";

// Module 10.5: embeds Module 10.4's shared, self-fetching SavedFieldsList (its own empty state).
export function SavedFieldsSection({ customerId }: { customerId: string }) {
  return (
    <section aria-labelledby="fields-heading" className="space-y-3">
      <h2 id="fields-heading" className="text-xl font-semibold tracking-tight">Saved fields</h2>
      <SavedFieldsList customerId={customerId} />
    </section>
  );
}
