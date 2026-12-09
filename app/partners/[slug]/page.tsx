import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import SiteHeader from "@/components/SiteHeader";
import Link from "@/components/workspace/WorkspaceLink";
import { getWorkspace, getWorkspaceUrl } from "@/lib/workspace";
import { getPartnerDirectory } from "@/lib/partners-directory";
import { partnerCategoryLabel } from "@/lib/partner-categories";
import { parseBadges, badgeLabel, parseLines } from "@/lib/directory-profile";
import { SAMPLE_LISTING, SAMPLE_LISTING_SLUG } from "@/lib/sample-listing";
import MapsLink from "@/components/MapsLink";

export const dynamic = "force-dynamic";

async function findPartner(slug: string) {
  if (slug === SAMPLE_LISTING_SLUG) return SAMPLE_LISTING;
  const { partners } = await getPartnerDirectory();
  return partners.filter((p) => p.slug === slug)[0] || null;
}

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const ws = await getWorkspace();
  const p = await findPartner(params.slug);
  if (!p) return { title: `Community Partners | ${ws.name}` };
  const title = `${p.businessName} | ${ws.name} Community Partners`;
  const description = p.description || `${p.businessName} in ${ws.area}.`;
  const image = p.coverUrl || p.gallery[0] || p.logoUrl || undefined;
  return {
    title,
    description,
    robots: params.slug === SAMPLE_LISTING_SLUG ? { index: false, follow: false } : undefined,
    openGraph: { title, description, images: image ? [image] : undefined },
  };
}

export default async function PartnerListingPage({ params }: { params: { slug: string } }) {
  const ws = await getWorkspace();
  const p = await findPartner(params.slug);
  if (!p) notFound();
  const base = await getWorkspaceUrl();
  const badges = parseBadges(p.badges);
  const offerings = parseLines(p.offerings);
  const hours = parseLines(p.hours);
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    name: p.businessName,
    description: p.aboutLong || p.description || undefined,
    url: `${base}/partners/${p.slug}`,
    image: p.coverUrl || p.gallery[0] || p.logoUrl || undefined,
    telephone: p.publicPhone || undefined,
    address: p.address || undefined,
    sameAs: [p.ctaUrl, p.facebookUrl, p.instagramUrl].filter(Boolean),
  };
  return (
    <div className="min-h-screen bg-white">
      <SiteHeader />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <Link href="/partners" className="text-sm text-green-700 hover:underline">← All Community Partners</Link>
        {params.slug === SAMPLE_LISTING_SLUG && (
          <div className="mt-4 border border-amber-200 bg-amber-50 rounded-2xl px-5 py-4">
            <p className="text-xs font-bold uppercase tracking-widest text-amber-700 mb-1">Sample Listing</p>
            <p className="text-sm text-gray-700">A demo of everything your free listing can include. Add yours in your sponsor portal.</p>
          </div>
        )}
        {(p.coverUrl || p.gallery[0]) && (
          <div className="mt-4 aspect-[16/9] sm:aspect-[21/9] w-full overflow-hidden rounded-2xl bg-gray-100">
            <Image src={p.coverUrl || p.gallery[0]} alt={p.businessName} width={1600} height={686} className="block h-full w-full object-cover" unoptimized />
          </div>
        )}
        <div className="flex items-start gap-4 mt-6">
          {p.logoUrl && <Image src={p.logoUrl} alt={p.businessName} width={96} height={96} className="w-20 h-20 object-contain rounded-xl border border-gray-100 shrink-0" unoptimized />}
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-green-700">{partnerCategoryLabel(p.category)}</p>
            <h1 className="text-3xl font-extrabold text-gray-900 tracking-tight">{p.businessName}</h1>
            {p.address && <p className="text-sm mt-1"><MapsLink address={p.address} businessName={p.businessName} className="text-gray-500 hover:text-green-700 hover:underline" /></p>}
            {badges.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-3">
                {badges.map((b) => <span key={b} className="text-[11px] font-bold bg-green-50 text-green-800 border border-green-100 rounded-full px-2 py-0.5">{badgeLabel(b)}</span>)}
              </div>
            )}
          </div>
        </div>

        {p.currentOffer && (
          <div className="mt-6 inline-block max-w-xl border border-green-100 bg-green-50 rounded-2xl px-5 py-4">
            <p className="text-xs font-bold uppercase tracking-widest text-green-700 mb-1">Current Offer</p>
            <p className="font-semibold text-gray-900">{p.currentOffer}</p>
          </div>
        )}

        <div className="mt-8 grid lg:grid-cols-[1fr_320px] gap-10 items-start"><div className="space-y-10 min-w-0">
          <section>
            <h2 className="text-lg font-bold text-gray-900 mb-3 pb-2 border-b border-gray-100">About</h2>
            {(p.aboutLong || p.description || "").split(/\n+/).filter(Boolean).map((para, i) => (
              <p key={i} className="text-gray-700 leading-relaxed mb-3">{para}</p>
            ))}
          </section>

          {offerings.length > 0 && (
            <section>
              <h2 className="text-lg font-bold text-gray-900 mb-3 pb-2 border-b border-gray-100">Offerings</h2>
              <ul className="grid sm:grid-cols-2 gap-2">
                {offerings.map((o) => <li key={o} className="text-gray-700 border border-gray-100 rounded-lg px-3 py-2 text-sm">{o}</li>)}
              </ul>
            </section>
          )}

          {p.gallery.length > 0 && (
            <section>
              <h2 className="text-lg font-bold text-gray-900 mb-3 pb-2 border-b border-gray-100">Gallery</h2>
              <div className="grid grid-cols-2 gap-3">
                {p.gallery.map((src) => (
                  <div key={src} className="aspect-[4/3] w-full overflow-hidden rounded-xl bg-gray-100">
                    <Image src={src} alt={p.businessName} width={800} height={600} className="block h-full w-full object-cover" unoptimized />
                  </div>
                ))}
              </div>
            </section>
          )}

          </div>
          {(hours.length > 0 || p.publicPhone || p.ctaUrl || p.facebookUrl || p.instagramUrl || p.address) && (
            <section className="border border-gray-200 rounded-2xl p-5 lg:sticky lg:top-6">
              <h2 className="text-lg font-bold text-gray-900 mb-3">Visit</h2>
              {p.address && <p className="text-sm mb-3"><MapsLink address={p.address} businessName={p.businessName} className="text-gray-700 hover:text-green-700 hover:underline" /></p>}
              {hours.map((h) => <p key={h} className="text-sm text-gray-700">{h}</p>)}
              <div className="flex flex-wrap gap-2 mt-4">
                {p.ctaUrl && <a href={p.ctaUrl} target="_blank" rel="noopener noreferrer" className="px-4 py-2 bg-green-700 text-white rounded-lg font-semibold text-sm hover:bg-green-800">{p.ctaLabel || "Visit Website"}</a>}
                {p.publicPhone && <a href={`tel:${p.publicPhone.replace(/[^0-9+]/g, "")}`} className="px-4 py-2 border border-gray-200 rounded-lg font-semibold text-sm text-gray-700">{p.publicPhone}</a>}
                {p.facebookUrl && <a href={p.facebookUrl} target="_blank" rel="noopener noreferrer" className="px-4 py-2 border border-gray-200 rounded-lg font-semibold text-sm text-gray-700">Facebook</a>}
                {p.instagramUrl && <a href={p.instagramUrl} target="_blank" rel="noopener noreferrer" className="px-4 py-2 border border-gray-200 rounded-lg font-semibold text-sm text-gray-700">Instagram</a>}
              </div>
            </section>
          )}
        </div>

        <div className="mt-10 text-center border border-green-100 bg-green-50 rounded-2xl px-6 py-8">
          <p className="font-bold text-gray-900 mb-1">Your business belongs here</p>
          <p className="text-sm text-gray-600 mb-4">Community Partner listings are free in{" "}{ws.area}.</p>
          <Link href="/sponsor#free-signup" className="inline-block px-5 py-2.5 bg-green-700 text-white rounded-lg font-semibold text-sm hover:bg-green-800">Get your free listing</Link>
        </div>
      </div>
    </div>
  );
}
