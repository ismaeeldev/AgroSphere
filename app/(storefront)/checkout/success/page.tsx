import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getStorefrontCustomer } from "@/lib/storefront/customer-session";
import { CheckoutSuccessStatus } from "@/components/storefront/checkout/CheckoutSuccessStatus";
import { TemplateShell } from "@/components/storefront/edit/TemplateShell";
import { EditableBlock } from "@/components/storefront/edit/EditableBlock";
import { EditableText } from "@/components/storefront/edit/Editable";
import { isEditModeFor } from "@/lib/cms/edit-mode";
import { buildSectionEdit } from "@/lib/cms/edit-attrs";
import { getPageCopy, type SectionCopy } from "@/lib/storefront/page-copy";
import type { SectionEdit } from "@/lib/cms/edit-lookup";

// Module 7.6 — /checkout/success, the page SHELL Stripe will redirect back to (Module 8 sets
// success_url = /checkout/success?orderId=...). That redirect is a top-level GET navigation, so it
// is deliberately NOT CSRF-checked (SRS 4.3.4 / 5.1.10; lib/csrf.ts's Stripe-redirect note). It
// mutates nothing: it only polls the ownership-enforced status endpoint.

export const metadata: Metadata = { title: "Order confirmation", robots: { index: false, follow: false } };

const ORDER_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

const NO_ORDER_TITLE = "No order to show";
const NO_ORDER_BODY = "This page opens automatically after you check out.";

// 17.10 10.3d: the only editable copy on this page (shown when it is opened without an order). The order status below it is locked and live.
function NoOrderCard({ copy, edit, tenantId }: { copy?: SectionCopy; edit?: SectionEdit; tenantId: string }) {
  return (
    <EditableBlock edit={edit} style={copy?.style} deviceVisibility={copy?.deviceVisibility} tenantId={tenantId}>
      <div className="mx-auto flex max-w-lg flex-col items-center gap-3 rounded-xl border bg-card p-8 text-center shadow-sm">
        <EditableText as="h1" edit={edit} field="headline" className="text-xl font-semibold">{copy?.headline ?? NO_ORDER_TITLE}</EditableText>
        <EditableText as="p" edit={edit} field="subheadline" className="text-sm text-muted-foreground">{copy?.subheadline ?? NO_ORDER_BODY}</EditableText>
        <Link
          href="/products"
          className="mt-2 inline-flex min-h-11 items-center rounded-lg bg-[color:var(--primary)] px-5 text-sm font-semibold text-primary-foreground outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          Continue shopping
        </Link>
      </div>
    </EditableBlock>
  );
}

export default async function CheckoutSuccessPage({ searchParams }: { searchParams: Promise<{ orderId?: string | string[] }> }) {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind !== "active") return null;
  const tenantId = resolved.tenant.tenantId;

  // 17.10 10.3d: the editor canvas never reads an order, a customer or a session here (an ?orderId in the canvas URL is ignored): the owner edits the
  // no-order message and sees a locked placeholder where the live status renders for a real customer.
  if (await isEditModeFor(tenantId)) {
    const editCopy = await getPageCopy("checkout-success");
    return (
      <div className="mx-auto w-full max-w-6xl px-4 pb-16 pt-28 sm:px-6 lg:pt-32">
        <TemplateShell pageKey="checkout-success" tenantId={tenantId} editMode regionId="order-confirmation" regionLabel="Order confirmation details">
          <p className="mx-auto mb-4 max-w-lg rounded-xl border bg-card p-4 text-center text-sm text-muted-foreground">After a purchase, the live order status, order number and receipt links appear here. They are locked and no real order is shown while you edit.</p>
          <NoOrderCard copy={editCopy["page-header"]} edit={buildSectionEdit("checkout-success", "page-header")} tenantId={tenantId} />
        </TemplateShell>
      </div>
    );
  }

  const raw = (await searchParams).orderId;
  const orderId = typeof raw === "string" && ORDER_ID_PATTERN.test(raw) ? raw : null;

  const customer = await getStorefrontCustomer(tenantId);
  if (!customer) {
    const returnTo = orderId ? `/checkout/success?orderId=${orderId}` : "/checkout/success";
    redirect(`/login?returnTo=${encodeURIComponent(returnTo)}`);
  }

  const copy = orderId ? undefined : (await getPageCopy("checkout-success"))["page-header"];
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-16 pt-28 sm:px-6 lg:pt-32">
      <TemplateShell pageKey="checkout-success" tenantId={tenantId} editMode={false} regionId="order-confirmation" regionLabel="Order confirmation details">
        {orderId ? <CheckoutSuccessStatus orderId={orderId} /> : <NoOrderCard copy={copy} tenantId={tenantId} />}
      </TemplateShell>
    </div>
  );
}
