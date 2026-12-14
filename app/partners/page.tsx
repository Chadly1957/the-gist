import Image from "next/image";
import SiteHeader from "@/components/SiteHeader";
import Link from "@/components/workspace/WorkspaceLink";
import { getWorkspace } from "@/lib/workspace";
import { prisma } from "@/lib/db";
import { basePrisma } from "@/lib/db-base";
import { awardDirectoryPoints, resolveReaderSubscriberId } from "@/lib/rewards";
import { todayDateKey } from "@/lib/matchGame";
import {
  PARTNER_CATEGORIES,
  isPartnerCategory,
} from "@/lib/partner-categories";
import { isLocalCategorySlug } from "@/lib/local-seo";
import { PREMIUM_SHOWING_STATUSES } from "@/lib/premium-directory";
import { getPartnerDirectory } from "@/lib/partners-directory";
import { parseBadges, badgeLabel } from "@/lib/directory-profile";
import { STARRED_LIVE_STATUSES } from "@/lib/starred-board";
import MapsLink from "@/components/MapsLink";

export const dynamic = "force-dynamic";

// Public Community Partners directory for this workspace: every business
// or organization with a live (approved/active) Community Partner listing
// gets a card here, grouped by the category on its listing, alphabetical
// inside each group, one card per business. Contact details from the
// sponsor account are never selected or shown; a card carries only what
// the business's profile carries (name, logo, description, link) — the
// listing is the placement row, the profile is the source of truth
// (unified 2026-11-12), and the listing columns are legacy snapshots.
// One directory card. Premium cards are the exact same markup with a
// gold border and a PREMIUM PARTNER eyebrow above the business name.
function PartnerCard({ p, premium = false, starred = false }: { p: any; premium?: boolean; starred?: boolean }) {
  const photo = p.coverUrl || (p.gallery && p.gallery[0]) || p.logoUrl || null;
  const isNew = Date.now() - new Date(p.approvedAt || p.createdAt).getTime() < 30 * 24 * 3600 * 1000;
  const chips: string[] = [];
  if (premium) chips.push("Premium");
  if (starred) chips.push("Starred");
  if (isNew) chips.push("New");
  if (p.currentOffer) chips.push("Has Offer");
  for (const b of parseBadges(p.badges)) chips.push(badgeLabel(b));
  return (
    <div className={`border rounded-2xl overflow-hidden flex flex-col ${premium ? "border-[#f59e0b]" : "border-gray-200"}`}>
      <Link href={`/partners/${p.slug}`} className="block">
        {photo ? (
          <div className="aspect-[16/9] w-full overflow-hidden bg-gray-100"><Image src={photo} alt={p.businessName} width={800} height={450} className="block h-full w-full object-cover" unoptimized /></div>
        ) : (
          <div className="aspect-[16/9] w-full bg-green-50 flex items-center justify-center">
            <span className="text-green-700 font-bold text-4xl">{p.businessName.charAt(0)}</span>
          </div>
        )}
      </Link>
      <div className="p-5 flex flex-col flex-1">
        {chips.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mb-2">
            {chips.map((c) => <span key={c} className="text-[11px] font-bold tracking-wide bg-green-50 text-green-800 border border-green-100 rounded-full px-2 py-0.5">{c}</span>)}
          </div>
        )}
        <Link href={`/partners/${p.slug}`} className="font-bold text-gray-900 leading-snug hover:underline">{p.businessName}</Link>
        {p.address && <p className="text-xs mt-1"><MapsLink address={p.address} businessName={p.businessName} className="text-gray-500 hover:text-green-700 hover:underline" /></p>}
        <p className="text-sm text-gray-600 leading-relaxed flex-1 mt-2">{p.description}</p>
        {p.currentOffer && <p className="text-sm font-semibold text-green-800 mt-2">{p.currentOffer}</p>}
        <div className="flex gap-2 mt-4">
          <Link href={`/partners/${p.slug}`} className="px-4 py-2 bg-green-700 text-white rounded-lg font-semibold text-sm hover:bg-green-800">View Listing</Link>
          {p.ctaUrl && <a href={p.ctaUrl} target="_blank" rel="noopener noreferrer" className="px-4 py-2 border border-gray-200 rounded-lg font-semibold text-sm text-gray-700 hover:bg-gray-50">{p.ctaLabel || "Visit Website"}</a>}
        </div>
      </div>
    </div>
  );
}

export default async function PartnersPage({
  searchParams,
}: {
  searchParams?: { email?: string | string[]; q?: string | string[]; category?: string | string[] };
}) {
  const ws = await getWorkspace();

  // Reader Rewards daily task: an identified reader (the ?email= link
  // from their rewards portal to-do list) earns the day's Directory
  // points on their first visit, and only when the workspace's
  // rewards_directory_points setting is above 0 (default 0 = off). The
  // ledger's unique index makes the day count once per reader. No email
  // in the URL means public traffic skips this entirely and gets the
  // exact page it always has; a rewards hiccup must never break the
  // directory, so failures are swallowed.
  const emailParam =
    typeof searchParams?.email === "string"
      ? searchParams.email.trim().toLowerCase()
      : "";
  if (emailParam && emailParam.includes("@")) {
    try {
      const subscriberId = await resolveReaderSubscriberId(
        basePrisma,
        ws.id,
        { email: emailParam }
      );
      if (subscriberId) {
        await awardDirectoryPoints(basePrisma, {
          workspaceId: ws.id,
          subscriberId,
          date: todayDateKey(),
        });
      }
    } catch {
      // Directory first: never let a points failure break the page.
    }
  }

  const q = typeof searchParams?.q === "string" ? searchParams.q.trim().toLowerCase() : "";
  const categoryFilter = typeof searchParams?.category === "string" ? searchParams.category : "";
  const { partners: allPartners } = await getPartnerDirectory();
  const partners = allPartners.filter((p) => {
    if (categoryFilter && p.category !== categoryFilter) return false;
    if (!q) return true;
    const hay = `${p.businessName} ${p.description || ""} ${p.address || ""} ${p.offerings || ""} ${p.currentOffer || ""}`.toLowerCase();
    return hay.indexOf(q) >= 0;
  });
  const premiumRows = await prisma.premiumDirectorySubscription.findMany({
    where: { status: { in: [...PREMIUM_SHOWING_STATUSES] } },
    orderBy: { startedAt: "asc" },
    select: { spotlightId: true, startedAt: true },
  });
  const premiumStartedAt = new Map(premiumRows.map((r) => [r.spotlightId, r.startedAt]));
  const starredRows = await prisma.starredBoardSubscription.findMany({
    where: { status: { in: [...STARRED_LIVE_STATUSES] } },
    select: { spotlightId: true },
  });
  const starredIds = new Set(starredRows.map((r) => r.spotlightId));
  const premiumPartners = partners.filter((p) => premiumStartedAt.has(p.id)).sort((a, b) => (premiumStartedAt.get(a.id)?.getTime() ?? 0) - (premiumStartedAt.get(b.id)?.getTime() ?? 0));
  const premiumIds = new Set(premiumPartners.map((p) => p.id));
  const regularPartners = partners.filter((p) => !premiumIds.has(p.id));
  const sections: { slug: string; label: string; items: typeof partners }[] = [];
  for (const cat of PARTNER_CATEGORIES) {
    const items = regularPartners.filter((p) => p.category === cat.slug);
    if (items.length > 0) sections.push({ slug: cat.slug, label: cat.label, items });
  }
  const uncategorized = regularPartners.filter((p) => !isPartnerCategory(p.category));
  if (uncategorized.length > 0) sections.push({ slug: "more", label: "More Community Partners", items: uncategorized });

  return (
    <div className="min-h-screen bg-white">
      <SiteHeader />
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
        <div className="text-center mb-8">
          <h1 className="text-3xl font-extrabold text-gray-900 tracking-tight mb-2">
            Our Community Partners
          </h1>
          <p className="text-gray-500">
            Local businesses and organizations listed with {ws.name}.
          </p>
          <p className="text-gray-600 text-sm leading-relaxed mt-3 max-w-lg mx-auto">
            Every business below keeps a free listing in this directory.
            Eligible listings also rotate through the newsletter Community
            Partners block, five at a time; appearances are not guaranteed.
            Browse the directory and tell them The Gist sent you.
          </p>
        </div>

        <form method="get" className="flex flex-col sm:flex-row gap-2 max-w-2xl mx-auto mb-8">
            <input name="q" defaultValue={q} placeholder="Search businesses, services, offers..." className="flex-1 px-4 py-2.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
            <select name="category" defaultValue={categoryFilter} className="px-3 py-2.5 border border-gray-200 rounded-lg text-sm bg-white">
              <option value="">All categories</option>
              {PARTNER_CATEGORIES.map((c) => <option key={c.slug} value={c.slug}>{c.label}</option>)}
            </select>
            <button className="px-5 py-2.5 bg-green-700 text-white rounded-lg font-semibold text-sm hover:bg-green-800">Search</button>
          </form>
          {partners.length === 0 ? (
          <div className="text-center py-12 border border-dashed border-gray-200 rounded-2xl max-w-2xl mx-auto">
            <p className="text-gray-500 text-sm mb-1">No partners match that search yet.</p>
            <p className="text-gray-400 text-sm">Check back soon, or be the first one listed below.</p>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap justify-center gap-2 mb-10">
              {premiumPartners.length > 0 && (
                <a
                  href="#premium"
                  className="px-3.5 py-1.5 rounded-full border border-gray-200 bg-gray-50 text-xs font-semibold text-gray-700 hover:border-green-600 hover:bg-green-50 hover:text-green-800 transition-colors"
                >
                  Premium Partners · {premiumPartners.length}
                </a>
              )}
              {sections.map((s) => (
                <a
                  key={s.slug}
                  href={`#${s.slug}`}
                  className="px-3.5 py-1.5 rounded-full border border-gray-200 bg-gray-50 text-xs font-semibold text-gray-700 hover:border-green-600 hover:bg-green-50 hover:text-green-800 transition-colors"
                >
                  {s.label} · {s.items.length}
                </a>
              ))}
            </div>

            {premiumPartners.length > 0 && (
              <section id="premium" className="mb-12 scroll-mt-24">
                <div className="flex items-baseline justify-between gap-4 mb-4">
                  <h2 className="text-sm font-bold uppercase tracking-widest text-gray-500">
                    Premium Partners
                  </h2>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {premiumPartners.map((p) => (
                    <PartnerCard key={p.id} p={p} premium starred={starredIds.has(p.id)} />
                  ))}
                </div>
              </section>
            )}

            {sections.map((s) => (
              <section key={s.slug} id={s.slug} className="mb-12 scroll-mt-24">
                <div className="flex items-baseline justify-between gap-4 mb-4">
                  <h2 className="text-sm font-bold uppercase tracking-widest text-gray-500">
                    {s.label}
                  </h2>
                  {isLocalCategorySlug(s.slug) && (
                    <Link
                      href={`/local/${s.slug}`}
                      className="text-xs font-semibold text-green-700 hover:underline shrink-0"
                    >
                      See all {s.label} in {ws.area} →
                    </Link>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {s.items.map((p) => (
                    <PartnerCard key={p.id} p={p} starred={starredIds.has(p.id)} />
                  ))}
                </div>
              </section>
            ))}
          </>
        )}

        <div className="mt-4 max-w-2xl mx-auto text-center border border-green-100 bg-green-50 rounded-2xl px-6 py-8">
          <p className="font-bold text-gray-900 mb-1">Your business belongs here</p>
          <p className="text-sm text-gray-600 leading-relaxed mb-4">
            Community Partner listings are free. Add yours and it shows up on
            this page, with eligibility for the rotating newsletter
            Community Partners block, five businesses at a time.
          </p>
          <Link
            href="/sponsor#free-signup"
            className="inline-block px-5 py-2.5 bg-green-700 text-white rounded-lg font-semibold text-sm hover:bg-green-800"
          >
            Get your free listing
          </Link>
        </div>
      </div>
    </div>
  );
}
