import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { notFoundMetadata } from "@/lib/storefront/not-found-metadata";
import Link from "next/link";
import { ArrowLeft, Clock, MapPin, ShieldCheck, Star } from "lucide-react";
import Image from "next/image";
import { Container } from "@/components/shared/Container";
import { withTenantContext } from "@/lib/auth-db";
import { resolveNearbyHelpGate } from "@/lib/nearby-help/gate";
import { AVAILABILITY_DOT, AVAILABILITY_LABEL } from "@/lib/nearby-help/shared";
import { OfficerAvatar } from "@/components/storefront/nearby-help/OfficerAvatar";
import { RevealContact } from "@/components/storefront/nearby-help/RevealContact";
import { TemplateShell } from "@/components/storefront/edit/TemplateShell";
import { isEditModeFor } from "@/lib/cms/edit-mode";

// Module 10.3 - officer profile. The route param is the OfficerTenantListing.id (never Officer.id) and the
// lookup is (id, THIS request's tenantId, isActive): another tenant's listing id, an unknown id and a
// deactivated listing are all the same 404. Rating / badge / role are THIS tenant's own; the phone and
// WhatsApp values are NOT in this page's HTML (RevealContact fetches them on click).
async function listingExists(id: string): Promise<boolean> {
  const gate = await resolveNearbyHelpGate();
  if (gate.state !== "open" || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) return false;
  const found = await withTenantContext(gate.tenantId, (tx) => tx.officerTenantListing.findFirst({ where: { id, tenantId: gate.tenantId, isActive: true }, select: { id: true } }));
  return !!found;
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return (await listingExists(id)) ? {} : notFoundMetadata("Field officer");
}

export default async function FieldOfficerProfile({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const gate = await resolveNearbyHelpGate();
  if (gate.state !== "open" || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) notFound();

  const listing = await withTenantContext(gate.tenantId, (tx) =>
    tx.officerTenantListing.findFirst({
      where: { id, tenantId: gate.tenantId, isActive: true },
      select: {
        id: true, role: true, availability: true, isVerified: true, rating: true, reviewsCount: true,
        officer: { select: { name: true, image: true, experience: true, specializations: true, phone: true, whatsapp: true } },
      },
    })
  );
  if (!listing) notFound();
  const o = listing.officer;
  const rating = Number(listing.rating);

  const editMode = await isEditModeFor(gate.tenantId); // 17.10 10.3b

  return (
    <TemplateShell pageKey="nearby-help" tenantId={gate.tenantId} editMode={editMode} regionId="officer-card" regionLabel="Field officer profile (live)">
    <div className="relative min-h-svh overflow-hidden bg-muted/30 pb-32 pt-28">
      <div className="pointer-events-none absolute left-0 right-0 top-0 h-96 bg-gradient-to-b from-secondary/10 to-transparent" />
      <Container>
        <div className="relative z-10 mx-auto mb-6 w-full max-w-3xl">
          <Link href="/nearby-help" className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-bold text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-primary-ink focus-visible:ring-2 focus-visible:ring-ring">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to Map
          </Link>
        </div>

        <div className="relative z-10 mx-auto max-w-3xl overflow-hidden rounded-[2rem] border border-border bg-card shadow-xl animate-in fade-in-0 slide-in-from-bottom-3 duration-500 motion-reduce:animate-none">
          <div className="relative h-28 overflow-hidden bg-primary-glass sm:h-40">
            <Image src="/images/storefront/hero-sprayers.webp" alt="" aria-hidden="true" fill priority sizes="100vw" quality={60} className="object-cover object-center opacity-60" />
            <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-r from-primary-glass/90 via-primary-glass/50 to-primary/30" />
            <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/30 to-transparent" />
          </div>

          <div className="relative px-6 pb-10 sm:px-12">
            <div className="-mt-14 mb-6 sm:-mt-16">
              <OfficerAvatar name={o.name} image={o.image} className="h-28 w-28 border-4 text-3xl sm:h-32 sm:w-32" />
            </div>

            <div className="mb-8 flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">{o.name}</h1>
                {listing.isVerified && (
                  <span data-testid="verified-badge" className="inline-flex items-center gap-1 rounded-full bg-secondary/10 px-3 py-1 text-sm font-bold text-primary-mid">
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" /> Verified
                  </span>
                )}
              </div>
              <p className="text-lg font-medium text-muted-foreground">{listing.role}</p>
            </div>

            <div className="mb-10 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="flex flex-col items-center rounded-3xl border border-border bg-muted/40 p-4 transition-[translate,box-shadow,background-color] duration-300 hover:-translate-y-0.5 hover:bg-card hover:shadow-md motion-reduce:transition-none motion-reduce:hover:translate-y-0">
                <Star className="mb-2 h-6 w-6 fill-accent text-accent" aria-hidden="true" />
                {listing.reviewsCount > 0 ? (
                  <>
                    <span data-testid="rating" className="text-xl font-bold text-foreground">{rating.toFixed(1)}/5</span>
                    <span className="mt-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">{listing.reviewsCount} reviews</span>
                  </>
                ) : (
                  <span data-testid="rating" className="text-base font-bold text-foreground">No reviews yet</span>
                )}
              </div>
              <div className="flex flex-col items-center rounded-3xl border border-border bg-muted/40 p-4 transition-[translate,box-shadow,background-color] duration-300 hover:-translate-y-0.5 hover:bg-card hover:shadow-md motion-reduce:transition-none motion-reduce:hover:translate-y-0">
                <Clock className="mb-2 h-6 w-6 text-primary-ink" aria-hidden="true" />
                <span className="text-xl font-bold text-foreground">{o.experience || "Not listed"}</span>
                <span className="mt-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">Experience</span>
              </div>
              <div className="flex flex-col items-center rounded-3xl border border-border bg-muted/40 p-4 transition-[translate,box-shadow,background-color] duration-300 hover:-translate-y-0.5 hover:bg-card hover:shadow-md motion-reduce:transition-none motion-reduce:hover:translate-y-0">
                <MapPin className="mb-2 h-6 w-6 text-secondary" aria-hidden="true" />
                <span className="flex items-center gap-2 text-base font-bold text-foreground">
                  <span className={`h-2.5 w-2.5 rounded-full ${AVAILABILITY_DOT[listing.availability]}`} />
                  {AVAILABILITY_LABEL[listing.availability]}
                </span>
                <span className="mt-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">Status</span>
              </div>
            </div>

            {o.specializations.length > 0 && (
              <div className="mb-10">
                <h2 className="mb-4 text-lg font-black text-foreground">Specializations</h2>
                <div className="flex flex-wrap gap-3">
                  {o.specializations.map((spec) => (
                    <span key={spec} className="rounded-full border border-primary/20 bg-primary/5 px-5 py-2 text-sm font-bold text-primary-ink transition-colors duration-200 hover:bg-primary/10">
                      {spec}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="rounded-[1.5rem] border border-primary/20 bg-gradient-to-br from-primary/8 via-card to-secondary/8 p-6">
              <h2 className="mb-1 text-xl font-black text-foreground">Need farm support?</h2>
              <p className="mb-4 text-sm text-muted-foreground">Reveal the contact details to reach {o.name} by phone or WhatsApp.</p>
              <RevealContact listingId={listing.id} officerName={o.name} hasPhone={!!o.phone} hasWhatsapp={!!o.whatsapp} ctaLabel="Connect Now" />
            </div>
          </div>
        </div>
      </Container>
    </div>
    </TemplateShell>
  );
}
