"use client";

import { useEffect, useRef, useState } from "react";
import Link from "@/components/workspace/WorkspaceLink";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { workspaceFetch } from "@/lib/workspace-client";
import { PARTNER_CATEGORIES } from "@/lib/partner-categories";
import { DIRECTORY_BADGES, slugifyBusiness } from "@/lib/directory-profile";
import { PACKAGES, PACKAGE_TERMS } from "@/lib/packages";

// Sponsorship landing page (October 2026 freemium restructure). Leads with
// the free Business Directory listing: the signup form sits in the hero.
// Paid offers are four: the Starred Community Partners placement, the
// Premium Directory Placement, the 7-Issue Featured Campaign and the
// Presenting Partnership. Prices and market lines mirror the offer
// config in lib/sponsor-weeks.ts (campaign) and the partnership brochure.
type Market = "decatur" | "effingham";
type Interest = "free" | "campaign" | "partner" | "package";

const CAMPAIGN_PRICE: Record<Market, number> = { decatur: 150, effingham: 99 };
export type AudienceCounts = { decatur: number; effingham: number };

// Conservative rounded fallbacks, used only if the live database count
// is unavailable. Never show stale exact figures.
const FALLBACK_COUNTS: AudienceCounts = { decatur: 1000, effingham: 400 };

function formatCount(n: number, exact: boolean): string {
  return exact ? n.toLocaleString() : `${n.toLocaleString()}+`;
}
const MARKET_DOMAIN: Record<"decatur" | "effingham", string> = {
  decatur: "https://www.thegistdecatur.com",
  effingham: "https://www.thegisteffingham.com",
};

// Homepage design language: pale green page, white cards, green-700
// actions, green-900 dark sections, gray-900/500 text.
const PINE = "#15803d";
const PINE_DARK = "#14532d";
const PINE_DEEP = "#14532d";
const MINT = "#dcfce7";
const CREAM = "#f2f6f1";
const CREAM_DARK = "#e9f1e8";
const INK = "#111827";
const MUTED = "#6b7280";
const BORDER = "#e7eee6";
const MINT_BG = "#f0fdf4";

function Check({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
    </svg>
  );
}
function Arrow() {
  return (
    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M17 8l4 4m0 0l-4 4m4-4H3" />
    </svg>
  );
}
function Eyebrow({ children, light = false }: { children: React.ReactNode; light?: boolean }) {
  return (
    <p className={`flex items-center gap-2 text-[11px] font-bold tracking-[0.18em] uppercase mb-4 ${light ? "text-green-400" : ""}`} style={light ? undefined : { color: PINE }}>
      <span className="w-2 h-2 rounded-full inline-block" style={{ background: "#16a34a" }} />
      {children}
    </p>
  );
}

const FAQS: { q: string; a: string }[] = [
  {
    q: "What is the difference between the free business directory and the Community Board?",
    a: "The Business Directory is free for eligible businesses, and every listing also appears on our public Partners page for its city. The separate Community Board is a $5/week classified posting product for readers or businesses; a live Board post runs in every issue sent while it is live, weekends included, inside the shared Board block. It is not a dedicated ad placement.",
  },
  {
    q: "Is the business listing really free?",
    a: "Yes. Eligible local businesses can have a free directory listing and submit qualifying events. They can also be considered for the five-business rotating Spotlight. A free account does not guarantee newsletter impressions or require a paid upgrade.",
  },
  {
    q: "Do seven-issue campaigns include weekends?",
    a: "Yes. The Gist publishes every day at 10 AM, including Saturday and Sunday. A seven-issue campaign appears in seven consecutive daily editions, subject to confirmed start dates and approved creative.",
  },
  {
    q: "How do the monthly packages work?",
    a: "Local Visibility, Customer Action, and Presenting Partner are Decatur monthly packages built around a goal: stay recognizable, promote one offer, or maintain a prominent recurring presence. They start by application so we can check the placement calendar and category before accepting payment. Placement counts are exact per calendar month, at most one featured ad and one solo spotlight listing per issue, and a client never has both on the same date. A solo spotlight listing is simply your Community Partner listing spotlighted on its own in the newsletter.",
  },
  {
    q: "What makes a Presenting Partner different?",
    a: "Presenting Partner is the top package: eight featured ads and four solo spotlight listings a month, Premium Directory placement, a Welcome Offer Wall bonus listing, Starred Community Partners placement in every issue, up to two campaigns, and a 20-minute monthly review. Two positions initially.",
  },
  {
    q: "How does category exclusivity work?",
    a: "Category exclusivity applies only within the Presenting Partner program. We will not accept another direct competitor as a Presenting Partner in your category during your agreement. Competitors may still buy other advertising, and free directory entries and independent news remain unaffected.",
  },
  {
    q: "Are packages available in Effingham?",
    a: "Not yet. Packages are launching in Decatur first, with Effingham pricing separate. Effingham businesses can use the free listing, Premium Directory Placement, Starred Community Partners, and the 7-Issue Featured Campaign at Effingham prices.",
  },
  {
    q: "What if my business serves both cities?",
    a: "Monthly packages are Decatur only for now, priced for the Decatur audience. Effingham has its own free listing and a la carte options at Effingham prices, so each city is bought on its own audience.",
  },
  {
    q: "Do you guarantee clicks, leads or sales?",
    a: "No. We guarantee agreed placements and correct or credit any placement we miss. We report delivery dates and recorded advertiser-link clicks, and Customer Action and Presenting Partner add agreed action tracking with one tracked link and/or redemption code. Recorded clicks are totals, not unique people.",
  },
  {
    q: "Is a paid business profile the same as independent news coverage?",
    a: "No. Paid profiles are written or produced by The Gist but clearly marked as sponsored content. News coverage remains editorially independent, and a sponsorship never guarantees favorable news reporting.",
  },
  {
    q: "Can I promote an event without buying an ad?",
    a: "Yes. Eligible community events can be submitted for free. When you need guaranteed newsletter placement for a ticketed event, launch or deadline, a seven-issue Featured Campaign is the relevant upgrade.",
  },
];

export default function SponsorshipLanding({ audienceCounts = null }: { audienceCounts?: AudienceCounts | null }) {
  const counts = audienceCounts ?? FALLBACK_COUNTS;
  const countsExact = audienceCounts !== null;
  const marketLine: Record<Market, string> = {
    decatur: `Decatur: ${formatCount(counts.decatur, countsExact)} subscriptions · approximately 15-mile editorial coverage radius`,
    effingham: `Effingham: ${formatCount(counts.effingham, countsExact)} subscriptions · approximately 30-mile editorial coverage radius`,
  };
  const { workspace } = useWorkspace();
  const [market, setMarket] = useState<Market>(workspace.slug === "effingham" ? "effingham" : "decatur");
  const [selectedPackage, setSelectedPackage] = useState<string>("customer_action");
  const [interest, setInterest] = useState<Interest>("free");
  const [openFaq, setOpenFaq] = useState<number | null>(null);

  // Hero free-listing form (creates the listing in this site's city).
  // Logo upload lives inline here (same as the old community form): the
  // single signup flow, so nobody has to fill everything out a second
  // time just to add a logo.
  const [hero, setHero] = useState({ businessName: "", contactName: "", email: "", website: "", category: "", description: "", subscribeNewsletter: false, personalCell: "", textingOptIn: false });
  const [heroBusy, setHeroBusy] = useState(false);
  const [heroError, setHeroError] = useState("");
  const [heroDone, setHeroDone] = useState(false);
  const [heroLogoFile, setHeroLogoFile] = useState<File | null>(null);
  const [heroCoverFile, setHeroCoverFile] = useState<File | null>(null);
  const [heroGalleryFiles, setHeroGalleryFiles] = useState<File[]>([]);
  const heroCoverRef = useRef<HTMLInputElement>(null);
  const heroGalleryRef = useRef<HTMLInputElement>(null);
  const [heroPortalUrl, setHeroPortalUrl] = useState("");
  const heroLogoRef = useRef<HTMLInputElement>(null);
  // Magic auto-fill: rich directory fields pulled from the business's
  // website, carried through signup onto the canonical listing record.
  const [heroRich, setHeroRich] = useState<Record<string, string>>({});
  const [heroFillBusy, setHeroFillBusy] = useState(false);
  const [heroFillNote, setHeroFillNote] = useState("");
  const [heroMoreOpen, setHeroMoreOpen] = useState(false);

  // Starred Community Partners add-on, shown right after the free signup
  // (before the success panel) while the listing is fresh. Null once
  // skipped or after the buyer leaves for Stripe Checkout.
  const [heroAddOn, setHeroAddOn] = useState<null | { token: string; listingId: string }>(null);
  const [heroAddOnBusy, setHeroAddOnBusy] = useState(false);
  const [heroAddOnError, setHeroAddOnError] = useState("");

  // Live Starred availability for this city (the "n of 5 left" badge on
  // the Starred card). Null when the fetch fails; the card renders
  // without the count rather than blocking the page.
  const [starredAvail, setStarredAvail] = useState<{ spotsTotal: number; spotsTaken: number; spotsLeft: number } | null>(null);
  useEffect(() => {
    workspaceFetch("/api/starred/availability")
      .then((r) => r.json())
      .then((data) => { if (typeof data.spotsLeft === "number") setStarredAvail(data); })
      .catch(() => {});
  }, []);

  // Premium Directory add-on, shown right after the free signup
  // (before the success panel) while the listing is fresh. Null once
  // skipped or after the buyer leaves for Stripe Checkout. Spots are
  // unlimited, so the add-on always shows: no availability check.
  const [heroPremiumAddOn, setHeroPremiumAddOn] = useState<null | { token: string; listingId: string }>(null);
  const [heroPremiumAddOnBusy, setHeroPremiumAddOnBusy] = useState(false);
  const [heroPremiumAddOnError, setHeroPremiumAddOnError] = useState("");

  // Email-first gate in the hero card: returning businesses (anyone with
  // a sponsor profile in this city) get their portal link emailed instead
  // of a signup form, so nurture emails linking here never create
  // duplicate profiles. New emails fall through to the free form below.
  const [gate, setGate] = useState<"email" | "found" | "website" | "new">("email");
  const [gateEmail, setGateEmail] = useState("");
  const [gateBusy, setGateBusy] = useState(false);
  const [gateError, setGateError] = useState("");
  const [gateBusinesses, setGateBusinesses] = useState<string[]>([]);
  const [gateEmailed, setGateEmailed] = useState(true);

  async function submitGate(e: React.FormEvent) {
    e.preventDefault();
    setGateBusy(true);
    setGateError("");
    try {
      const res = await workspaceFetch("/api/sponsor/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: gateEmail }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Something went wrong.");
      if (data.found) {
        setGateBusinesses(Array.isArray(data.businesses) ? data.businesses : []);
        setGateEmailed(data.emailed !== false);
        setGate("found");
      } else {
        setHero((h) => ({ ...h, email: gateEmail }));
        setGate("website");
      }
    } catch (err) {
      setGateError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setGateBusy(false);
    }
  }

  // Bottom lead form.
  const [lead, setLead] = useState({ businessName: "", contactName: "", email: "", goal: "", personalCell: "", textingOptIn: false, category: "", offer: "", desiredStart: "", assetsReady: false });
  const [leadBusy, setLeadBusy] = useState(false);
  const [leadError, setLeadError] = useState("");
  const [leadDone, setLeadDone] = useState<Interest | null>(null);

  // Email-first gate for the bottom form, same rule as the hero card: a
  // returning business gets its portal link emailed instead of the full
  // form, so this form can't create duplicate profiles either.
  const [leadGate, setLeadGate] = useState<"email" | "found" | "new">("email");
  const [leadGateEmail, setLeadGateEmail] = useState("");
  const [leadGateBusy, setLeadGateBusy] = useState(false);
  const [leadGateError, setLeadGateError] = useState("");
  const [leadGateBusinesses, setLeadGateBusinesses] = useState<string[]>([]);
  const [leadGateEmailed, setLeadGateEmailed] = useState(true);

  async function submitLeadGate(e: React.FormEvent) {
    e.preventDefault();
    setLeadGateBusy(true);
    setLeadGateError("");
    try {
      const res = await workspaceFetch("/api/sponsor/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: leadGateEmail }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Something went wrong.");
      if (data.found) {
        setLeadGateBusinesses(Array.isArray(data.businesses) ? data.businesses : []);
        setLeadGateEmailed(data.emailed !== false);
        setLeadGate("found");
      } else {
        setLead((l) => ({ ...l, email: leadGateEmail }));
        setLeadGate("new");
      }
    } catch (err) {
      setLeadGateError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setLeadGateBusy(false);
    }
  }

  function scrollToId(id: string) {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function campaignHref(): string {
    if (market === workspace.slug) return "/sponsor/apply";
    return `${MARKET_DOMAIN[market]}/sponsor/apply`;
  }

  // Website step: Next runs auto-fill automatically, then the
  // remaining fields appear pre-filled. Failure never blocks signup:
  // blank fields plus a gentle note.
  async function submitWebsiteStep(e: React.FormEvent) {
    e.preventDefault();
    if (!hero.website.trim()) { setGate("new"); return; }
    setHeroFillBusy(true); setHeroFillNote("");
    try {
      const res = await workspaceFetch("/api/sponsor/listing-autofill", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ website: hero.website }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Auto-fill could not read that website.");
      const f = data.fields || {};
      setHero((h) => ({
        ...h,
        businessName: h.businessName || f.businessName || "",
        description: h.description || f.description || "",
        category: h.category || f.category || "",
      }));
      const rich: Record<string, string> = {};
      for (const k of ["aboutLong","offerings","hours","address","publicPhone","facebookUrl","instagramUrl","badges","currentOffer","coverUrl","logoUrl"]) {
        if (typeof f[k] === "string" && f[k]) rich[k] = f[k];
      }
      if (f.businessName) rich.slug = slugifyBusiness(f.businessName);
      setHeroRich(rich);
      if (["aboutLong","offerings","hours","address","publicPhone","badges","currentOffer"].some((k) => rich[k])) setHeroMoreOpen(true);
      setHeroFillNote((data.aiUsed
        ? "AI-polished from your website. "
        : "Filled from your website. ") +
        (rich.logoUrl
          ? `Logo found from your ${f.logoSource === "facebook" ? "Facebook profile picture" : "website"}. `
          : "") +
        "Check it over, tweak anything, then claim your listing.");
    } catch (_err) {
      setHeroFillNote("We couldn't read that website, no problem. Fill in the details below and you're set.");
    } finally {
      setHeroFillBusy(false);
      setGate("new");
    }
  }

  async function submitHero(e: React.FormEvent) {
    e.preventDefault();
    setHeroBusy(true);
    setHeroError("");
    try {
      const res = await workspaceFetch("/api/sponsor/community", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...hero, ...heroRich, slug: heroRich.slug || (hero.businessName ? slugifyBusiness(hero.businessName) : undefined) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not create your listing.");
      // Optional logo upload, then attach it to the PROFILE (single source
      // of truth since the unification). A failed upload never fails the
      // signup: the listing is live either way and the logo can be added
      // from the portal.
      if (heroLogoFile) {
        try {
          const fd = new FormData();
          fd.append("file", heroLogoFile);
          fd.append("token", data.token);
          const upRes = await workspaceFetch("/api/sponsor/upload", { method: "POST", body: fd });
          const upData = await upRes.json();
          if (upRes.ok && upData.url) {
            await workspaceFetch("/api/sponsor/spotlight", {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                token: data.token,
                id: data.listingId,
                businessName: hero.businessName,
                description: hero.description,
                ctaUrl: hero.website,
                logoUrl: upData.url,
              }),
            });
          }
        } catch {
          /* listing is live either way; logo can be added from the portal */
        }
      }
      // Optional directory pictures chosen in the review step: upload
      // with the new token and attach to the canonical profile. A
      // failed upload never fails signup; portal editing stays open.
      if (heroCoverFile || heroGalleryFiles.length) {
        try {
          const uploadOne = async (file: File): Promise<string> => {
            const fd = new FormData();
            fd.append("file", file);
            fd.append("token", data.token);
            const r = await workspaceFetch("/api/sponsor/upload", { method: "POST", body: fd });
            const d = await r.json().catch(() => ({}));
            return r.ok && d.url ? String(d.url) : "";
          };
          const patch: Record<string, string> = {};
          if (heroCoverFile) {
            const url = await uploadOne(heroCoverFile);
            if (url) patch.coverUrl = url;
          }
          const galleryUrls: string[] = [];
          for (const f of heroGalleryFiles.slice(0, 8)) {
            const url = await uploadOne(f);
            if (url) galleryUrls.push(url);
          }
          if (galleryUrls.length) patch.gallery = galleryUrls.join("\n");
          if (Object.keys(patch).length) {
            await workspaceFetch("/api/sponsor/spotlight", {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                token: data.token,
                id: data.listingId,
                businessName: hero.businessName,
                description: hero.description,
                ctaUrl: hero.website,
                ...patch,
              }),
            });
          }
        } catch {
          /* listing is live either way; pictures can be added from the portal */
        }
      }
      if (data.portalUrl) setHeroPortalUrl(data.portalUrl);
      // Starred add-on step first, before setup finishes: offer the $40/mo
      // pinned placement while the listing is fresh. The free signup
      // creates the listing as active, so it can be starred right away.
      // Skipped silently when all 5 spots are taken or the check fails,
      // falling through to the Premium add-on below.
      try {
        const availRes = await workspaceFetch("/api/starred/availability");
        const avail = await availRes.json();
        if (availRes.ok && typeof avail.spotsLeft === "number" && avail.spotsLeft > 0) {
          setHeroAddOn({ token: data.token, listingId: data.listingId });
          return;
        }
      } catch {
        /* fall through to the Premium add-on */
      }
      // Premium add-on step: offer the $20/mo pinned directory
      // placement while the listing is fresh. The free signup creates
      // the listing as active, so it can go premium right away.
      setHeroPremiumAddOn({ token: data.token, listingId: data.listingId });
      return;
    } catch (err) {
      setHeroError(err instanceof Error ? err.message : "Could not create your listing.");
    } finally {
      setHeroBusy(false);
    }
  }

  async function submitStarredAddOn() {
    if (!heroAddOn) return;
    setHeroAddOnBusy(true);
    setHeroAddOnError("");
    try {
      const res = await workspaceFetch("/api/sponsor/starred/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: heroAddOn.token, spotlightId: heroAddOn.listingId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Checkout failed.");
      window.location.href = data.url;
    } catch (err) {
      setHeroAddOnError(err instanceof Error ? err.message : "Checkout failed.");
    } finally {
      setHeroAddOnBusy(false);
    }
  }

  function skipStarredAddOn() {
    // Starred skipped: offer the Premium add-on next instead of
    // finishing, so both upsells are seen before setup completes.
    const addOn = heroAddOn;
    setHeroAddOn(null);
    if (addOn) {
      setHeroPremiumAddOn({ token: addOn.token, listingId: addOn.listingId });
    } else {
      setHeroDone(true);
    }
  }

  async function submitPremiumAddOn() {
    if (!heroPremiumAddOn) return;
    setHeroPremiumAddOnBusy(true);
    setHeroPremiumAddOnError("");
    try {
      const res = await workspaceFetch("/api/sponsor/premium/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: heroPremiumAddOn.token, spotlightId: heroPremiumAddOn.listingId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Checkout failed.");
      window.location.href = data.url;
    } catch (err) {
      setHeroPremiumAddOnError(err instanceof Error ? err.message : "Checkout failed.");
    } finally {
      setHeroPremiumAddOnBusy(false);
    }
  }

  function skipPremiumAddOn() {
    setHeroPremiumAddOn(null);
    setHeroDone(true);
  }

  async function submitLead(e: React.FormEvent) {
    e.preventDefault();
    setLeadBusy(true);
    setLeadError("");
    try {
      const res = interest === "package"
        ? await workspaceFetch("/api/sponsor/package-application", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ packageKey: selectedPackage, ...lead }),
          })
        : await workspaceFetch("/api/sponsor/inquiry", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ interest, market, ...lead }),
          });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Something went wrong.");
      if (data.redirect) {
        window.location.href = data.redirect;
        return;
      }
      setLeadDone(interest);
    } catch (err) {
      setLeadError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setLeadBusy(false);
    }
  }

  const inputCls = "w-full px-4 py-3.5 border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent placeholder:text-gray-400 bg-white";
  const inputStyle = { borderColor: BORDER, color: INK } as const;

  return (
    <div style={{ background: CREAM, color: INK }} className="font-sans">
      {/* Announcement bar */}
      <div className="text-center px-4 py-2.5 text-[13px]" style={{ background: PINE_DEEP, color: "#f0fdf4" }}>
        Local businesses: your free business profile is waiting.{" "}
        <button onClick={() => scrollToId("free-signup")} className="font-bold underline underline-offset-2" style={{ color: "#86efac" }}>
          Get listed for free
        </button>
      </div>

      {/* HERO */}
      <section className="max-w-6xl mx-auto px-6 pt-10 sm:pt-16 pb-12">
        <div className="grid lg:grid-cols-2 gap-10 items-start">
          <div>
            <Eyebrow>For businesses that call this place home</Eyebrow>
            <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight leading-[1.02] mb-5">
              Get <span style={{ color: PINE }} className="underline decoration-green-200 decoration-[6px] underline-offset-4">FREE</span> marketing for your business.
            </h1>
            <p className="text-base sm:text-lg leading-relaxed mb-7" style={{ color: MUTED }}>
              Get discovered by local readers of The Gist. Create your free business listing in our Business Directory,
              share upcoming events, and become eligible for our rotating Business Spotlight.{" "}
              <strong style={{ color: INK }}>Want guaranteed visibility?</strong> We&apos;ve got simple ways to do that, too.
            </p>
            <div className="flex flex-wrap gap-3 mb-6">
              <button onClick={() => scrollToId("free-signup")} className="px-5 py-3 rounded-xl text-white font-semibold text-sm inline-flex items-center gap-2 hover:opacity-90" style={{ background: PINE_DARK }}>
                Get your free listing <Arrow />
              </button>
              <button onClick={() => scrollToId("sponsorships")} className="px-5 py-3 rounded-xl font-semibold text-sm border hover:bg-white" style={{ borderColor: BORDER, color: INK }}>
                Explore paid opportunities
              </button>
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-[13px]" style={{ color: MUTED }}>
              <span className="inline-flex items-center gap-1.5"><Check className="w-3.5 h-3.5" /> No credit card to join</span>
              <span className="inline-flex items-center gap-1.5"><Check className="w-3.5 h-3.5" /> Built for {workspace.area}</span>
              <span className="inline-flex items-center gap-1.5"><Check className="w-3.5 h-3.5" /> Daily at 10 AM</span>
            </div>
          </div>

          {/* Free signup form, top of the fold */}
          <div id="free-signup" className="rounded-3xl border bg-white p-6 sm:p-8 shadow-xl shadow-gray-900/10 scroll-mt-24" style={{ borderColor: BORDER }}>
            {heroAddOn ? (
              <div className="text-center py-8">
                <div className="w-12 h-12 rounded-full mx-auto mb-4 flex items-center justify-center" style={{ background: "#fef3c7", color: "#92400e" }}>
                  <Check className="w-6 h-6" />
                </div>
                <h2 className="text-xl font-extrabold mb-2">Star this listing: $40/month</h2>
                <p className="text-sm leading-relaxed mb-5" style={{ color: MUTED }}>
                  Show up in every newsletter every day as a community spotlight, instead of once or twice a week with the free listing.
                </p>
                <button onClick={submitStarredAddOn} disabled={heroAddOnBusy} className="w-full py-3 rounded-xl text-white font-semibold text-sm disabled:opacity-50 hover:opacity-90 mb-3" style={{ background: "#b45309" }}>
                  {heroAddOnBusy ? "Starting checkout…" : "Yes, star my listing →"}
                </button>
                {heroAddOnError && <p className="text-sm text-red-600 mb-3">{heroAddOnError}</p>}
                <button onClick={skipStarredAddOn} className="text-sm font-semibold hover:underline" style={{ color: PINE_DARK }}>
                  No thanks, keep my free listing
                </button>
              </div>
            ) : heroPremiumAddOn ? (
              <div className="text-center py-8">
                <div className="w-12 h-12 rounded-full mx-auto mb-4 flex items-center justify-center" style={{ background: "#fef3c7", color: "#92400e" }}>
                  <Check className="w-6 h-6" />
                </div>
                <h2 className="text-xl font-extrabold mb-2">Go premium: $20/month</h2>
                <p className="text-sm leading-relaxed mb-5" style={{ color: MUTED }}>
                  Pinned at the top of the Partners directory so neighbors find you first, instead of listed alphabetically in your category.
                </p>
                <button onClick={submitPremiumAddOn} disabled={heroPremiumAddOnBusy} className="w-full py-3 rounded-xl text-white font-semibold text-sm disabled:opacity-50 hover:opacity-90 mb-3" style={{ background: "#b45309" }}>
                  {heroPremiumAddOnBusy ? "Starting checkout…" : "Yes, make my listing premium →"}
                </button>
                {heroPremiumAddOnError && <p className="text-sm text-red-600 mb-3">{heroPremiumAddOnError}</p>}
                <button onClick={skipPremiumAddOn} className="text-sm font-semibold hover:underline" style={{ color: PINE_DARK }}>
                  No thanks, keep my free listing
                </button>
              </div>
            ) : heroDone ? (
              <div className="text-center py-8">
                <div className="w-12 h-12 rounded-full mx-auto mb-4 flex items-center justify-center" style={{ background: MINT_BG, color: PINE }}>
                  <Check className="w-6 h-6" />
                </div>
                <h2 className="text-xl font-extrabold mb-2">You&apos;re in the directory!</h2>
                <p className="text-sm leading-relaxed mb-5" style={{ color: MUTED }}>
                  Your free listing is live in the {workspace.name} Business Directory and in the rotating Spotlight pool.
                  Add your logo and polish your listing anytime in your sponsor portal.
                </p>
                <div className="flex flex-wrap justify-center gap-3">
                  <Link href="/partners" className="px-4 py-2.5 rounded-xl text-white font-semibold text-sm" style={{ background: PINE_DARK }}>
                    See the directory
                  </Link>
                  {heroPortalUrl ? (
                    <a href={`${heroPortalUrl}&view=spotlight`} className="px-4 py-2.5 rounded-xl font-semibold text-sm border" style={{ borderColor: BORDER }}>
                      Add your logo
                    </a>
                  ) : (
                    <span className="px-4 py-2.5 rounded-xl font-semibold text-sm border" style={{ borderColor: BORDER }}>
                      Your portal link was emailed to you
                    </span>
                  )}
                </div>
              </div>
            ) : gate === "email" ? (
              <>
                <h2 className="text-lg font-extrabold mb-1">Start with your business email</h2>
                <p className="text-[13px] mb-4" style={{ color: MUTED }}>
                  Already listed with {workspace.name}? We&apos;ll email your sponsor portal link, no forms to redo.
                  New here? We&apos;ll set up your free listing.
                </p>
                <form onSubmit={submitGate} className="space-y-3">
                  <input required type="email" placeholder="Email address *" value={gateEmail} onChange={(e) => setGateEmail(e.target.value)} className={inputCls} style={inputStyle} />
                  {gateError && <p className="text-sm text-red-600">{gateError}</p>}
                  <button type="submit" disabled={gateBusy} className="w-full py-3 rounded-xl text-white font-semibold text-sm disabled:opacity-50 hover:opacity-90" style={{ background: PINE }}>
                    {gateBusy ? "Checking…" : "Continue"}
                  </button>
                </form>
              </>
            ) : gate === "found" ? (
              <div className="text-center py-8">
                <div className="w-12 h-12 rounded-full mx-auto mb-4 flex items-center justify-center" style={{ background: MINT_BG, color: PINE }}>
                  <Check className="w-6 h-6" />
                </div>
                <h2 className="text-xl font-extrabold mb-2">Welcome back{gateBusinesses.length ? `, ${gateBusinesses[0]}` : ""}!</h2>
                <p className="text-sm leading-relaxed mb-5" style={{ color: MUTED }}>
                  {gateEmailed ? (
                    <>
                      Your sponsor portal link is on its way to <strong style={{ color: INK }}>{gateEmail}</strong>.
                      Your listing, details, and booking are all saved there, no need to enter everything again.
                      {gateBusinesses.length > 1 ? ` We found ${gateBusinesses.length} businesses under this email and sent a link for each one.` : ""}
                    </>
                  ) : (
                    <>We found your business, but the portal email didn&apos;t go through. Email chad@thegistdecatur.com and we&apos;ll send your link by hand.</>
                  )}
                </p>
                <button onClick={() => { setGate("email"); setGateEmail(""); }} className="text-sm font-semibold hover:underline" style={{ color: PINE_DARK }}>
                  Use a different email
                </button>
              </div>
            ) : gate === "website" ? (
              <>
                <h2 className="text-lg font-extrabold mb-1">What&apos;s your business website?</h2>
                <p className="text-[13px] mb-4" style={{ color: MUTED }}>
                  We&apos;ll pull your details, hours, and logo from it so your listing is mostly done for you.
                </p>
                <form onSubmit={submitWebsiteStep} className="space-y-3">
                  <input placeholder="yourbusiness.com" value={hero.website} onChange={(e) => setHero({ ...hero, website: e.target.value })} className={inputCls} style={inputStyle} />
                  <button type="submit" disabled={heroFillBusy} className="w-full py-3 rounded-xl text-white font-semibold text-sm disabled:opacity-50 hover:opacity-90" style={{ background: PINE }}>
                    {heroFillBusy ? "Reading your website…" : "Next"}
                  </button>
                  <button type="button" disabled={heroFillBusy} onClick={() => setGate("new")} className="w-full text-sm font-semibold hover:underline disabled:opacity-50" style={{ color: PINE_DARK }}>
                    I don&apos;t have a website
                  </button>
                </form>
              </>
            ) : (
              <>
                <h2 className="text-lg font-extrabold mb-1">Claim your free listing</h2>
                <p className="text-[13px] mb-4" style={{ color: MUTED }}>
                  Free forever for local businesses in {workspace.area}. Takes about a minute.
                </p>
                <form onSubmit={submitHero} className="space-y-3">
                  <div className="grid sm:grid-cols-2 gap-3">
                    <input required placeholder="Business name *" value={hero.businessName} onChange={(e) => setHero({ ...hero, businessName: e.target.value })} className={inputCls} style={inputStyle} />
                    <input required placeholder="Your name *" value={hero.contactName} onChange={(e) => setHero({ ...hero, contactName: e.target.value })} className={inputCls} style={inputStyle} />
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <input required type="email" placeholder="Email address *" value={hero.email} onChange={(e) => setHero({ ...hero, email: e.target.value })} className={inputCls} style={inputStyle} />
                    <input placeholder="Website or link" value={hero.website} onChange={(e) => setHero({ ...hero, website: e.target.value })} className={inputCls} style={inputStyle} />
                  </div>
                  <select required value={hero.category} onChange={(e) => setHero({ ...hero, category: e.target.value })} className={inputCls} style={{ ...inputStyle, color: hero.category ? INK : MUTED }}>
                    <option value="" disabled>Directory category *</option>
                    {PARTNER_CATEGORIES.map((c) => (
                      <option key={c.slug} value={c.slug}>{c.label}</option>
                    ))}
                  </select>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <input placeholder="Facebook page (optional)" value={heroRich.facebookUrl || ""} onChange={(e) => setHeroRich((r) => ({ ...r, facebookUrl: e.target.value }))} className={inputCls} style={inputStyle} />
                    <input placeholder="Instagram (optional)" value={heroRich.instagramUrl || ""} onChange={(e) => setHeroRich((r) => ({ ...r, instagramUrl: e.target.value }))} className={inputCls} style={inputStyle} />
                  </div>
                  {heroFillNote && <p className="text-xs" style={{ color: MUTED }}>{heroFillNote}</p>}
                  <div>
                    <textarea required rows={2} maxLength={300} placeholder="One or two sentences about your business *" value={hero.description} onChange={(e) => setHero({ ...hero, description: e.target.value })} className={`${inputCls} resize-none`} style={inputStyle} />
                    <p className="text-[11px] text-right" style={{ color: MUTED }}>{hero.description.length}/300</p>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1" style={{ color: MUTED }}>Logo <span className="font-normal">(optional, but strongly recommended)</span></label>
                    <input ref={heroLogoRef} type="file" accept="image/png,image/jpeg" className="hidden"
                      onChange={(e) => setHeroLogoFile(e.target.files?.[0] ?? null)} />
                    {heroLogoFile ? (
                      <div className="flex items-center gap-3 border rounded-xl p-3" style={{ borderColor: BORDER }}>
                        <span className="text-sm truncate flex-1" style={{ color: INK }}>{heroLogoFile.name}</span>
                        <button type="button" onClick={() => { setHeroLogoFile(null); if (heroLogoRef.current) heroLogoRef.current.value = ""; }}
                          className="text-xs hover:underline" style={{ color: MUTED }}>Remove</button>
                      </div>
                    ) : heroRich.logoUrl ? (
                      <div className="flex items-center gap-3 border rounded-xl p-3" style={{ borderColor: BORDER }}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={heroRich.logoUrl} alt="Logo found for your business" className="h-12 w-12 object-contain rounded-lg bg-gray-50 border border-gray-100" />
                        <span className="text-sm flex-1" style={{ color: INK }}>Logo found. Looks right?</span>
                        <button type="button" onClick={() => heroLogoRef.current?.click()}
                          className="text-xs font-semibold hover:underline" style={{ color: PINE_DARK }}>Use a different logo</button>
                      </div>
                    ) : (
                      <button type="button" onClick={() => heroLogoRef.current?.click()}
                        className="w-full border-2 border-dashed rounded-xl py-4 text-sm transition-colors hover:opacity-80"
                        style={{ borderColor: BORDER, color: MUTED }}>
                        Upload your logo (PNG or JPG, under 5MB)
                      </button>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1" style={{ color: MUTED }}>Pictures for your directory page <span className="font-normal">(optional, add more anytime in your portal)</span></label>
                    <input ref={heroCoverRef} type="file" accept="image/png,image/jpeg" className="hidden"
                      onChange={(e) => setHeroCoverFile(e.target.files?.[0] ?? null)} />
                    <input ref={heroGalleryRef} type="file" accept="image/png,image/jpeg" multiple className="hidden"
                      onChange={(e) => setHeroGalleryFiles(Array.from(e.target.files || []).slice(0, 8))} />
                    <div className="grid sm:grid-cols-2 gap-3">
                      <button type="button" onClick={() => heroCoverRef.current?.click()}
                        className="border-2 border-dashed rounded-xl py-3 px-3 text-sm transition-colors hover:opacity-80 truncate"
                        style={{ borderColor: BORDER, color: MUTED }}>
                        {heroCoverFile ? `Cover: ${heroCoverFile.name}` : heroRich.coverUrl ? "Cover photo found, tap to replace" : "Upload a cover photo"}
                      </button>
                      <button type="button" onClick={() => heroGalleryRef.current?.click()}
                        className="border-2 border-dashed rounded-xl py-3 px-3 text-sm transition-colors hover:opacity-80 truncate"
                        style={{ borderColor: BORDER, color: MUTED }}>
                        {heroGalleryFiles.length ? `${heroGalleryFiles.length} gallery photo${heroGalleryFiles.length === 1 ? "" : "s"} chosen` : "Upload gallery photos (up to 8)"}
                      </button>
                    </div>
                    {heroRich.coverUrl && !heroCoverFile && (
                      <div className="flex items-center gap-3 border rounded-xl p-3 mt-3" style={{ borderColor: BORDER }}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={heroRich.coverUrl} alt="Cover photo found for your business" className="h-12 w-20 object-cover rounded-lg bg-gray-50 border border-gray-100" />
                        <span className="text-sm flex-1" style={{ color: INK }}>Cover photo found from your website.</span>
                        <button type="button" onClick={() => setHeroRich((r) => { const next = { ...r }; delete next.coverUrl; return next; })}
                          className="text-xs hover:underline" style={{ color: MUTED }}>Remove</button>
                      </div>
                    )}
                  </div>
                  <div className="border rounded-xl" style={{ borderColor: BORDER }}>
                    <button type="button" onClick={() => setHeroMoreOpen((v) => !v)} className="w-full flex items-center justify-between px-3 py-2.5 text-sm font-semibold" style={{ color: INK }}>
                      <span>More details <span className="font-normal" style={{ color: MUTED }}>(optional, makes your page look like the sample listing)</span></span>
                      <span style={{ color: MUTED }}>{heroMoreOpen ? "−" : "+"}</span>
                    </button>
                    {heroMoreOpen && (
                      <div className="px-3 pb-3 space-y-3">
                        <div>
                          <label className="block text-xs font-semibold mb-1" style={{ color: MUTED }}>About your business <span className="font-normal">(long version for your directory page)</span></label>
                          <textarea rows={4} maxLength={4000} placeholder="Tell your story. This is the main text on your directory page." value={heroRich.aboutLong || ""} onChange={(e) => setHeroRich((r) => ({ ...r, aboutLong: e.target.value }))} className={`${inputCls} resize-none`} style={inputStyle} />
                        </div>
                        <div className="grid sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-semibold mb-1" style={{ color: MUTED }}>Offerings <span className="font-normal">(one per line)</span></label>
                            <textarea rows={4} placeholder={"Fresh bread\nCustom cakes\nCatering"} value={heroRich.offerings || ""} onChange={(e) => setHeroRich((r) => ({ ...r, offerings: e.target.value }))} className={`${inputCls} resize-none`} style={inputStyle} />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold mb-1" style={{ color: MUTED }}>Hours <span className="font-normal">(one per line)</span></label>
                            <textarea rows={4} placeholder={"Monday: 9 AM - 5 PM"} value={heroRich.hours || ""} onChange={(e) => setHeroRich((r) => ({ ...r, hours: e.target.value }))} className={`${inputCls} resize-none`} style={inputStyle} />
                          </div>
                        </div>
                        <div className="grid sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-semibold mb-1" style={{ color: MUTED }}>Address</label>
                            <input placeholder="123 Main St, Decatur, IL" value={heroRich.address || ""} onChange={(e) => setHeroRich((r) => ({ ...r, address: e.target.value }))} className={inputCls} style={inputStyle} />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold mb-1" style={{ color: MUTED }}>Public phone</label>
                            <input placeholder="Shown on your listing" value={heroRich.publicPhone || ""} onChange={(e) => setHeroRich((r) => ({ ...r, publicPhone: e.target.value }))} className={inputCls} style={inputStyle} />
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs font-semibold mb-1" style={{ color: MUTED }}>Current offer</label>
                          <input placeholder="e.g. Free estimates this month" value={heroRich.currentOffer || ""} onChange={(e) => setHeroRich((r) => ({ ...r, currentOffer: e.target.value }))} className={inputCls} style={inputStyle} />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold mb-1" style={{ color: MUTED }}>Listing web address</label>
                          <div className="flex items-center gap-1 text-sm" style={{ color: MUTED }}>
                            <span className="shrink-0">/partners/</span>
                            <input placeholder="your-business-name" value={heroRich.slug !== undefined ? heroRich.slug : (hero.businessName ? slugifyBusiness(hero.businessName) : "")} onChange={(e) => setHeroRich((r) => ({ ...r, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-") }))} className={inputCls} style={inputStyle} />
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs font-semibold mb-2" style={{ color: MUTED }}>Badges</label>
                          <div className="flex flex-wrap gap-3">
                            {DIRECTORY_BADGES.map((b) => {
                              const active = (heroRich.badges || "").split(",").indexOf(b.slug) >= 0;
                              return (
                                <label key={b.slug} className="flex items-center gap-1.5 text-sm cursor-pointer" style={{ color: INK }}>
                                  <input type="checkbox" checked={active} style={{ accentColor: PINE }} onChange={() => setHeroRich((r) => { const cur = (r.badges || "").split(",").filter(Boolean); const next = active ? cur.filter((x) => x !== b.slug) : cur.concat([b.slug]); return { ...r, badges: next.join(",") }; })} />
                                  {b.label}
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1" style={{ color: MUTED }}>Personal cell for text updates <span className="font-normal">(optional, private)</span></label>
                    <input type="tel" autoComplete="tel" placeholder="(217) 555-0123" value={hero.personalCell} onChange={(e) => setHero({ ...hero, personalCell: e.target.value })} className={inputCls} style={inputStyle} />
                    <p className="text-[11px] mt-1" style={{ color: MUTED }}>Never shown on your listing. This is separate from your public phone.</p>
                    <label className="flex items-start gap-2.5 rounded-xl p-1 mt-1 cursor-pointer">
                      <input type="checkbox" checked={hero.textingOptIn} onChange={(e) => setHero({ ...hero, textingOptIn: e.target.checked })}
                        className="mt-0.5 h-4 w-4" style={{ accentColor: PINE }} />
                      <span className="text-sm" style={{ color: INK }}>
                        <span className="font-semibold">Yes, text me updates about my listing</span>
                        <br />
                        <span className="text-xs" style={{ color: MUTED }}>Optional. Leave this unchecked and we won&apos;t text you.</span>
                      </span>
                    </label>
                  </div>
                  <label className="flex items-start gap-2.5 rounded-xl p-1 cursor-pointer">
                    <input type="checkbox" checked={hero.subscribeNewsletter} onChange={(e) => setHero({ ...hero, subscribeNewsletter: e.target.checked })}
                      className="mt-0.5 h-4 w-4" style={{ accentColor: PINE }} />
                    <span className="text-sm" style={{ color: INK }}>
                      <span className="font-semibold">Send me {workspace.name} free every morning</span>
                      <br />
                      <span className="text-xs" style={{ color: MUTED }}>Optional. One short email every morning, unsubscribe anytime.</span>
                    </span>
                  </label>
                  {heroError && <p className="text-sm text-red-600">{heroError}</p>}
                  <button type="submit" disabled={heroBusy} className="w-full py-3 rounded-xl text-white font-semibold text-sm disabled:opacity-50 hover:opacity-90" style={{ background: PINE }}>
                    {heroBusy ? "Creating your listing…" : "Get my free listing"}
                  </button>
                  <p className="text-[11px] text-center" style={{ color: MUTED }}>
                    This creates your {workspace.area} listing.
                  </p>
                </form>
              </>
            )}
          </div>
        </div>
      </section>

      {/* STATS BAND */}
      <section className="border-y bg-white" style={{ borderColor: BORDER }}>
        <div className="max-w-6xl mx-auto px-6 py-8 grid grid-cols-2 lg:grid-cols-4 gap-6">
          {[
            [formatCount(workspace.slug === "effingham" ? counts.effingham : counts.decatur, countsExact), `${workspace.area} newsletter subscriptions`],
            ["36%", "Average open rate, last 30 issues"],
            ["31", "Issues opened per reader, last 90 days"],
            ["7 days", "Per campaign run, weekends included"],
          ].map(([num, label]) => (
            <div key={label} className="border-l-2 pl-4" style={{ borderColor: BORDER }}>
              <p className="text-3xl sm:text-4xl font-extrabold tracking-tight">{num}</p>
              <p className="text-[13px] mt-1" style={{ color: MUTED }}>{label}</p>
            </div>
          ))}
        </div>
        <p className="text-center text-[11px] pb-5 px-4" style={{ color: MUTED }}>
          Audience count updates from live {workspace.area} subscriptions.
        </p>
      </section>

      {/* FREE NETWORK */}
      <section id="free" className="max-w-6xl mx-auto px-6 py-14 sm:py-20 scroll-mt-16">
        <div className="grid lg:grid-cols-[1fr_1.2fr] gap-10">
          <div>
            <Eyebrow>The free business network</Eyebrow>
            <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight mb-4">Start free.<br />Stay visible.</h2>
            <p className="leading-relaxed mb-6" style={{ color: MUTED }}>
              You shouldn&apos;t need an advertising budget just to be part of your local community. The Gist gives
              qualifying local businesses a place to show up and share what&apos;s happening.
            </p>
            <button onClick={() => scrollToId("free-signup")} className="px-5 py-3 rounded-xl text-white font-semibold text-sm inline-flex items-center gap-2 hover:opacity-90 mb-8" style={{ background: PINE_DARK }}>
              Create a free business listing <Arrow />
            </button>
            <div className="rounded-2xl p-6 text-white" style={{ background: PINE_DARK }}>
              <h3 className="font-extrabold text-lg mb-2">Community participation is already happening.</h3>
              <p className="text-sm leading-relaxed text-green-200">
                30 businesses joined the free Decatur program, and about 100 community events were submitted across
                six months. Paid sponsorship is optional.
              </p>
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-4 content-start">
            {[
              {
                title: "Free Business Directory listing",
                body: "Your profile lives in The Gist's public Business Directory, organized by category so local readers can find you.",
                link: { href: "/partners", label: "Browse the directory" },
              },
              {
                title: "Free event submissions",
                body: "Share qualifying community events for consideration in local calendars and newsletter content.",
              },
              {
                title: "Rotating Business Spotlight",
                body: "Eligible free businesses can appear in the rotating spotlight featuring five businesses daily.",
              },
              {
                title: "Optional upgrades",
                body: "When you have a launch, offer or growth goal, choose paid placements with guaranteed distribution.",
              },
            ].map((card) => (
              <div key={card.title} className="rounded-2xl border bg-white p-7 shadow-sm" style={{ borderColor: BORDER }}>
                <h3 className="font-bold mb-1.5">{card.title}</h3>
                <p className="text-sm leading-relaxed" style={{ color: MUTED }}>{card.body}</p>
                {"link" in card && card.link && (
                  <Link href={card.link.href} className="inline-block mt-3 text-sm font-semibold hover:underline" style={{ color: PINE }}>
                    {card.link.label} →
                  </Link>
                )}
              </div>
            ))}
            <p className="sm:col-span-2 text-xs leading-relaxed" style={{ color: MUTED }}>
              Free listings and event submissions are subject to eligibility and content review. Rotating spotlight
              appearances are not guaranteed. Paid placements are always identified as advertising.
            </p>
          </div>
        </div>
      </section>

      {/* GROW STEPS */}
      <section style={{ background: MINT_BG }}>
        <div className="max-w-6xl mx-auto px-6 py-14 sm:py-16">
          <Eyebrow>One relationship. Three levels of involvement.</Eyebrow>
          <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight mb-8">Grow with The Gist when it makes sense for you.</h2>
          <div className="grid md:grid-cols-3 gap-4">
            {[
              ["01 / START", "Get listed for free", "Be discoverable in the Business Directory. Share your events. No commitment."],
              ["02 / PROMOTE", "Pick a goal package", "Stay recognizable, promote one offer, or own a familiar presence, month after month."],
              ["03 / MEASURE", "See what ran", "Delivery dates, recorded clicks, and agreed action tracking, reported plainly."],
            ].map(([step, title, body]) => (
              <div key={step} className="rounded-2xl bg-white border p-7 shadow-sm" style={{ borderColor: BORDER }}>
                <p className="text-[11px] font-bold tracking-[0.14em] mb-2" style={{ color: PINE }}>{step}</p>
                <h3 className="font-extrabold text-lg mb-1.5">{title}</h3>
                <p className="text-sm leading-relaxed" style={{ color: MUTED }}>{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* PRICING: goal packages first (Decatur), then a la carte */}
      <section id="sponsorships" className="max-w-6xl mx-auto px-6 py-14 sm:py-20 scroll-mt-16">
        <Eyebrow>Advertising packages</Eyebrow>
        <div className="flex flex-wrap items-end justify-between gap-6 mb-3">
          <div className="max-w-xl">
            <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight mb-3">Pick the goal. We will handle the placements.</h2>
            <p style={{ color: MUTED }} className="leading-relaxed">
              Three monthly packages built around what you are trying to do, not a pile of ad slots.
              Packages start by application so we can check the placement calendar before you pay a cent.
            </p>
          </div>
          <div>
            <div className="inline-flex rounded-full border p-1 bg-white" style={{ borderColor: BORDER }}>
              {(["decatur", "effingham"] as Market[]).map((m) => (
                <button
                  key={m}
                  onClick={() => setMarket(m)}
                  className="px-4 py-2 rounded-full text-sm font-semibold transition-colors"
                  style={market === m ? { background: PINE_DARK, color: "#fff" } : { color: MUTED }}
                >
                  {m === "decatur" ? "Decatur" : "Effingham"}
                </button>
              ))}
            </div>
            <p className="text-xs mt-2 text-right" style={{ color: MUTED }}>{marketLine[market]}</p>
          </div>
        </div>

        {market !== "decatur" ? (
          <div className="rounded-2xl border bg-white p-7 shadow-sm mt-8" style={{ borderColor: BORDER }}>
            <h3 className="text-2xl font-extrabold mb-2">Packages are launching in Decatur first.</h3>
            <p className="text-sm leading-relaxed mb-4" style={{ color: MUTED }}>
              Effingham pricing is separate and packages are not open there yet. Effingham businesses can still
              start with a free listing, Premium Directory Placement at $20/month, Starred Community Partners at
              $40/month, or a 7-Issue Featured Campaign at $99. Want Effingham packages when they open? Apply on
              the Decatur page is not the route; email us from the form below and say Effingham packages.
            </p>
            <button onClick={() => scrollToId("get-started")} className="px-5 py-3 rounded-xl text-white font-semibold text-sm hover:opacity-90" style={{ background: PINE_DARK }}>
              Talk to us about Effingham
            </button>
          </div>
        ) : (
          <>
            <p className="text-sm mb-6" style={{ color: MUTED }}>
              Decatur audience: {formatCount(counts.decatur, countsExact)} subscriptions, 36% average open rate.
              Every package keeps your free business listing, adds Premium Directory placement, and includes a
              Welcome Offer Wall bonus listing for new subscribers when you have a suitable offer.
            </p>
            <div className="grid lg:grid-cols-3 gap-5">
              {PACKAGES.map((pkg) => (
                <div
                  key={pkg.key}
                  className={`rounded-2xl border bg-white p-7 flex flex-col ${pkg.recommended ? "shadow-xl shadow-gray-900/10" : "shadow-sm"}`}
                  style={{ borderColor: pkg.recommended ? PINE : BORDER, borderWidth: pkg.recommended ? 2 : 1 }}
                >
                  <div className="flex items-center justify-between mb-5">
                    <span className="text-[11px] font-bold tracking-[0.14em] px-3 py-1.5 rounded-full" style={{ background: pkg.recommended ? MINT : MINT_BG, color: "#166534", border: "1px solid #bbf7d0" }}>
                      {(pkg.badge || "Monthly package").toUpperCase()}
                    </span>
                    <span className="text-xs" style={{ color: MUTED }}>Decatur only</span>
                  </div>
                  <p className="text-[11px] font-bold tracking-[0.18em] mb-1" style={{ color: PINE }}>{pkg.goal.toUpperCase()}</p>
                  <h3 className="text-2xl font-extrabold mb-2">{pkg.name}</h3>
                  <p className="text-sm leading-relaxed mb-5" style={{ color: MUTED }}>{pkg.tagline}</p>
                  <p className="mb-1"><span className="text-5xl font-extrabold tracking-tight">${pkg.priceCents / 100}</span> <span style={{ color: MUTED }}>/ month</span></p>
                  <p className="text-sm mb-6" style={{ color: MUTED }}>Paid in advance per calendar month. Cancel before renewal.</p>
                  <ul className="space-y-2.5 text-sm flex-1 mb-7" style={{ color: INK }}>
                    {[
                      pkg.featuredPerMonth > 0 ? `${pkg.featuredPerMonth} featured ads per month, right after the introduction, one per issue` : "No featured ads; this package is about steady recognition",
                      `${pkg.compactPerMonth} solo spotlight listings per month: your Community Partner listing on its own in the newsletter, on separate dates`,
                      "Premium Directory placement in the featured group above standard listings",
                      "Welcome Offer Wall bonus listing, shown to new subscribers after signup",
                      pkg.starred ? "Starred Community Partners placement in every issue, one of five spots" : "Free business listing and rotating Spotlight eligibility retained",
                      pkg.creative,
                      pkg.refreshes,
                      pkg.reporting,
                      pkg.key === "presenting_partner" ? "Category exclusivity within the Presenting Partner program, two positions initially" : "No category exclusivity",
                    ].map((item) => (
                      <li key={item} className="flex gap-2.5"><span style={{ color: PINE }} className="mt-0.5 shrink-0"><Check /></span>{item}</li>
                    ))}
                  </ul>
                  <button
                    onClick={() => { setInterest("package"); setSelectedPackage(pkg.key); setMarket("decatur"); scrollToId("get-started"); }}
                    className="block w-full text-center py-3.5 rounded-xl text-white font-semibold text-sm hover:opacity-90"
                    style={{ background: pkg.recommended ? PINE : PINE_DARK }}
                  >
                    Apply for {pkg.name}
                  </button>
                </div>
              ))}
            </div>

            <div className="rounded-2xl border mt-6 p-5 sm:p-6" style={{ borderColor: BORDER, background: MINT_BG }}>
              <h3 className="font-extrabold mb-3">How packages work, in plain language</h3>
              <ul className="grid sm:grid-cols-2 gap-x-8 gap-y-2 text-sm leading-relaxed" style={{ color: MUTED }}>
                {PACKAGE_TERMS.map((term) => (
                  <li key={term} className="flex gap-2.5"><span style={{ color: PINE }} className="mt-0.5 shrink-0"><Check /></span>{term}</li>
                ))}
              </ul>
            </div>
          </>
        )}

        {/* A LA CARTE */}
        <h3 className="text-xl sm:text-2xl font-extrabold tracking-tight mt-14 mb-2">Or buy one piece at a time</h3>
        <p className="text-sm mb-5 max-w-2xl" style={{ color: MUTED }}>
          Smaller items stay available on their own. Packages are the better value when you want a goal handled
          month after month; these are for a single push or a single surface.
        </p>
        <div className="overflow-x-auto rounded-2xl border bg-white shadow-sm" style={{ borderColor: BORDER }}>
          <table className="w-full text-sm min-w-[640px]">
            <thead>
              <tr className="text-left" style={{ background: MINT_BG }}>
                <th className="px-5 py-3.5 font-bold">Item</th>
                <th className="px-5 py-3.5 font-bold">Price</th>
                <th className="px-5 py-3.5 font-bold">What it is</th>
                <th className="px-5 py-3.5 font-bold"></th>
              </tr>
            </thead>
            <tbody>
              {[
                ["Free business listing", "Free", "Directory listing, event submissions, and eligibility for the five-business rotating Spotlight. Appearances are not guaranteed.", "free"],
                ["Gist Board post", "$5 / week", "One short classified post. It runs in every issue sent while it is live, weekends included, and stays on the Board page for its run.", "board"],
                ["Premium Directory Placement", "$20 / month", "Your listing in the featured group at the top of the Partners directory, above standard listings. Per city, unlimited spots.", "premium"],
                ["Starred Community Partners", "$40 / month", "Your listing pinned atop the Community Partners block in every issue. Only five spots per city.", "starred"],
                ["Welcome Offer Wall", "$20 / month", "One active offer shown to new Decatur subscribers after signup. Not shown to the whole list. Decatur only, by application.", "offer_wall"],
                ["Solo Community Partner Spotlight", "$10 / issue", "Your Community Partner listing spotlighted on its own in one issue, with your message and one tracked link. One per issue, Decatur, by application.", "compact_single"],
                ["Single Featured Ad", "$25 / issue", "One featured block after the introduction, up to 70 words, one image or logo, one call to action. One per issue, Decatur, by application.", "featured_single"],
                ["7-Issue Featured Campaign", market === "effingham" ? "$99" : "$150", market === "effingham" ? "One featured promotion in each of seven consecutive daily Effingham issues, weekends included." : "One featured promotion in each of seven consecutive daily Decatur issues, weekends included.", "campaign"],
              ].filter(([, , , action]) => market !== "effingham" || !["offer_wall", "compact_single", "featured_single"].includes(action)).map(([name, price, desc, action]) => (
                <tr key={name} className="border-t" style={{ borderColor: BORDER }}>
                  <td className="px-5 py-3.5 font-semibold">{name}</td>
                  <td className="px-5 py-3.5 whitespace-nowrap" style={{ color: PINE }}>{price}</td>
                  <td className="px-5 py-3.5" style={{ color: MUTED }}>{desc}</td>
                  <td className="px-5 py-3.5 whitespace-nowrap">
                    {action === "board" ? (
                      <Link href="/board/post" className="font-semibold text-sm hover:underline" style={{ color: PINE_DARK }}>Post to the Board</Link>
                    ) : action === "campaign" ? (
                      <Link href={campaignHref()} className="font-semibold text-sm hover:underline" style={{ color: PINE_DARK }}>Plan a campaign</Link>
                    ) : action === "free" || action === "premium" || action === "starred" ? (
                      <button onClick={() => scrollToId("free-signup")} className="font-semibold text-sm hover:underline" style={{ color: PINE_DARK }}>Start with your email</button>
                    ) : (
                      <button
                        onClick={() => { setInterest("package"); setSelectedPackage(action); setMarket("decatur"); scrollToId("get-started"); }}
                        className="font-semibold text-sm hover:underline"
                        style={{ color: PINE_DARK }}
                      >
                        Apply
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {starredAvail && (
          <p className="text-xs mt-3" style={{ color: MUTED }}>
            Starred Community Partners in this city: {starredAvail.spotsLeft} of {starredAvail.spotsTotal} spots left.
          </p>
        )}
        <p className="text-xs leading-relaxed mt-5" style={{ color: MUTED }}>
          <strong style={{ color: INK }}>What is guaranteed?</strong> The placements described above, subject to
          available dates and approved creative, not a fixed number of clicks, leads, or customers. Separate
          products are not part of these packages: Dinner Club presenting sponsorship is $500 per event, community
          postcard advertising is $350 per space, and Gist Deals is a $15 a year reader membership.
        </p>
      </section>

      {/* PROOF */}
      <section id="proof" className="scroll-mt-16" style={{ background: CREAM_DARK }}>
        <div className="max-w-6xl mx-auto px-6 py-14 sm:py-20 grid lg:grid-cols-2 gap-10">
          <div>
            <Eyebrow>Local audience. Real response.</Eyebrow>
            <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight mb-4">Small-town focus.<br />Measurable activity.</h2>
            <p className="leading-relaxed mb-5" style={{ color: MUTED }}>
              The Gist doesn&apos;t promise the cheapest clicks on the internet. We offer repeated opportunities to get
              in front of an audience that chooses to read local news and happenings.
            </p>
            <p className="text-sm font-semibold leading-relaxed">
              {workspace.slug === "effingham"
                ? <>Effingham: {formatCount(counts.effingham, countsExact)} subscriptions · 30-mile editorial radius</>
                : <>Decatur: {formatCount(counts.decatur, countsExact)} subscriptions · 15-mile editorial radius</>}
            </p>
          </div>
          <div>
            <div className="grid grid-cols-2 gap-4 mb-4">
              {[
                ["15,679", "Recorded sponsored-placement impressions to date"],
                ["272", "Clicks on sponsored placements to date"],
                ["3.5%", "Historical click-through rate for Presenting placements"],
                ["10 AM", "Daily delivery, Sunday through Saturday"],
              ].map(([num, label]) => (
                <div key={label} className="rounded-2xl bg-white border p-7 shadow-sm" style={{ borderColor: BORDER }}>
                  <p className="text-3xl font-extrabold tracking-tight" style={{ color: PINE }}>{num}</p>
                  <p className="text-[13px] mt-1" style={{ color: MUTED }}>{label}</p>
                </div>
              ))}
            </div>
            <div className="rounded-2xl p-6 text-white" style={{ background: PINE_DARK }}>
              <p className="text-[11px] font-bold tracking-[0.18em] mb-2 text-green-400">REAL HISTORICAL EXAMPLE</p>
              <h3 className="font-extrabold text-lg leading-snug mb-2">Recent five-issue Presenting runs delivered roughly 1,200 impressions and over 30 clicks each.</h3>
              <p className="text-[13px] leading-relaxed text-green-200">
                These results reflect the previous five-issue format, not a forecast for the new seven-issue campaign.
                Sponsorship results vary by offer, creative and business.
              </p>
            </div>
            <p className="text-[11px] leading-relaxed mt-3" style={{ color: MUTED }}>
              Source: The Gist&apos;s own historical reporting. Open rates and email impressions can be affected by mail
              privacy features; customer actions are more useful when measuring return on investment. No clicks or leads are guaranteed.
            </p>
          </div>
        </div>
      </section>

      {/* WHY */}
      <section className="max-w-6xl mx-auto px-6 py-14 sm:py-20">
        <Eyebrow>Why local businesses choose The Gist</Eyebrow>
        <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight mb-3">More than a banner ad.</h2>
        <p className="leading-relaxed mb-8 max-w-2xl" style={{ color: MUTED }}>
          When you&apos;re sponsoring local information people seek out, you&apos;re buying a different kind of opportunity
          than a general social-media impression.
        </p>
        <div className="grid md:grid-cols-3 gap-4 mb-4">
          {[
            ["Geographic relevance", `Designed around the community near ${workspace.area}, with local editorial coverage rather than broad national reach.`],
            ["Repeated visibility", "Readers can encounter your brand over successive daily issues instead of only during an isolated campaign impression."],
            ["Something to measure", "Track clicks to an offer, registration, quote request or product page. Connect follow-through tracking to assess genuine business results."],
          ].map(([title, body]) => (
            <div key={title} className="rounded-2xl border bg-white p-7 shadow-sm" style={{ borderColor: BORDER }}>
              <h3 className="font-extrabold mb-2">{title}</h3>
              <p className="text-sm leading-relaxed" style={{ color: MUTED }}>{body}</p>
            </div>
          ))}
        </div>
        <div className="rounded-2xl p-5 sm:p-6 border-l-4" style={{ background: MINT_BG, borderColor: PINE }}>
          <p className="text-sm leading-relaxed">
            <strong>&ldquo;Wouldn&apos;t Facebook or Instagram ads be cheaper?&rdquo;</strong> They may be, especially if your
            goal is high-volume, low-cost website traffic. The Gist is different: a consistent local-news context and
            recurring brand visibility. Businesses can use both; compare actual leads or customers, not only clicks.
          </p>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="scroll-mt-16" style={{ background: MINT_BG }}>
        <div className="max-w-6xl mx-auto px-6 py-14 sm:py-20 grid lg:grid-cols-[1fr_1.4fr] gap-10">
          <div>
            <Eyebrow>Straight answers</Eyebrow>
            <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight mb-3">Good questions, answered.</h2>
            <p style={{ color: MUTED }}>No confusing packages or fine-print surprises. Here&apos;s how the opportunities work.</p>
            <p className="mt-5 text-sm" style={{ color: MUTED }}>
              Questions first?{" "}
              <Link href="/book" className="font-semibold underline hover:opacity-80" style={{ color: PINE }}>
                Book a 30-minute call with Chad
              </Link>
            </p>
          </div>
          <div className="space-y-3">
            {FAQS.map((f, i) => (
              <div key={f.q} className="rounded-2xl bg-white border overflow-hidden" style={{ borderColor: BORDER }}>
                <button onClick={() => setOpenFaq(openFaq === i ? null : i)} className="w-full flex items-center justify-between gap-4 text-left px-5 py-4 font-semibold text-sm sm:text-[15px]">
                  {f.q}
                  <span className="text-lg leading-none shrink-0" style={{ color: PINE }}>{openFaq === i ? "−" : "+"}</span>
                </button>
                {openFaq === i && (
                  <p className="px-5 pb-5 text-sm leading-relaxed" style={{ color: MUTED }}>{f.a}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* BOTTOM FORM */}
      <section id="get-started" className="scroll-mt-16" style={{ background: PINE_DEEP }}>
        <div className="max-w-6xl mx-auto px-6 py-14 sm:py-20 grid lg:grid-cols-2 gap-10 items-start">
          <div className="text-white">
            <Eyebrow light>Let&apos;s get your business seen</Eyebrow>
            <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight mb-4">Start free. Stand out when you&apos;re ready.</h2>
            <p className="leading-relaxed mb-6 text-green-200">
              Tell us a little about your business. Start with your free listing, apply for a monthly package, or plan a seven-issue promotion.
            </p>
            <ul className="space-y-2.5 text-sm">
              {["One place for free listings and paid sponsorship", workspace.slug === "effingham" ? "Effingham options, kept separate from Decatur packages" : "Decatur packages, priced for the Decatur audience", "Local promotion with clear deliverables"].map((item) => (
                <li key={item} className="flex gap-2.5"><span className="mt-0.5 shrink-0" style={{ color: "#4ade80" }}><Check /></span>{item}</li>
              ))}
            </ul>
          </div>
          <div className="rounded-3xl bg-white p-6 sm:p-8 shadow-xl shadow-gray-900/10">
            {leadDone ? (
              <div className="text-center py-8">
                <div className="w-12 h-12 rounded-full mx-auto mb-4 flex items-center justify-center" style={{ background: MINT_BG, color: PINE }}>
                  <Check className="w-6 h-6" />
                </div>
                <h3 className="text-xl font-extrabold mb-2">
                  {leadDone === "partner" || leadDone === "package" ? "Thanks, we'll be in touch." : "You're on your way."}
                </h3>
                <p className="text-sm leading-relaxed" style={{ color: MUTED }}>
                  {leadDone === "package"
                    ? "Your application is in. Chad checks the placement calendar and category first, then replies by email. Nothing has been charged."
                    : leadDone === "partner"
                      ? "Your inquiry is in Chad's inbox and your sponsor portal link is on its way to your email. He'll reach out to talk through the partnership."
                      : "Your sponsor portal link is on its way to your email. Use it to finish your free directory listing and submit events."}
                </p>
                <Link href="/partners" className="inline-block mt-5 px-4 py-2.5 rounded-xl text-white font-semibold text-sm" style={{ background: PINE_DARK }}>
                  Browse the Business Directory
                </Link>
              </div>
            ) : (
              <>
                <h3 className="text-lg font-extrabold mb-1">What would you like to do?</h3>
                <p className="text-[13px] mb-4" style={{ color: MUTED }}>Choose an option, then start with your email. Already listed? You&apos;ll get your portal link instead of a form.</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-5">
                  {([
                    ["free", "Free listing"],
                    ["package", "Package"],
                    ["campaign", "7-issue ad"],
                    ["partner", "Partnership"],
                  ] as [Interest, string][]).filter(([value]) => workspace.slug === "decatur" || value !== "package").map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setInterest(value)}
                      className="px-2 py-2.5 rounded-xl border text-[13px] font-semibold transition-colors"
                      style={interest === value ? { background: PINE_DARK, color: "#fff", borderColor: PINE_DARK } : { borderColor: BORDER, color: MUTED }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {leadGate === "email" ? (
                  <form onSubmit={submitLeadGate} className="space-y-3">
                    <div>
                      <label className="block text-xs font-semibold mb-1" style={{ color: MUTED }}>Email address *</label>
                      <input required type="email" placeholder="name@business.com" value={leadGateEmail} onChange={(e) => setLeadGateEmail(e.target.value)} className={inputCls} style={inputStyle} />
                    </div>
                    <p className="text-xs leading-relaxed" style={{ color: MUTED }}>
                      Already listed with us? We&apos;ll send your sponsor portal link instead of asking for everything again.
                    </p>
                    {leadGateError && <p className="text-sm text-red-600">{leadGateError}</p>}
                    <button type="submit" disabled={leadGateBusy} className="w-full py-3.5 rounded-xl text-white font-semibold text-sm disabled:opacity-50 hover:opacity-90" style={{ background: PINE }}>
                      {leadGateBusy ? "Checking\u2026" : "Continue"}
                    </button>
                  </form>
                ) : leadGate === "found" ? (
                  <div className="text-center py-6">
                    <h4 className="text-base font-extrabold mb-2">Welcome back{leadGateBusinesses.length ? `, ${leadGateBusinesses[0]}` : ""}!</h4>
                    <p className="text-sm leading-relaxed mb-5" style={{ color: MUTED }}>
                      {leadGateEmailed ? (
                        <>Your sponsor portal link is on its way to <strong style={{ color: INK }}>{leadGateEmail}</strong>. Your listing, details, and booking are all saved there.</>
                      ) : (
                        <>We found your business, but the portal email didn&apos;t go through. Email chad@thegistdecatur.com and we&apos;ll send your link by hand.</>
                      )}
                    </p>
                    <div className="flex flex-wrap justify-center gap-4">
                      <button onClick={() => { setLead((l) => ({ ...l, email: leadGateEmail })); setLeadGate("new"); }} className="text-sm font-semibold hover:underline" style={{ color: PINE_DARK }}>
                        Still send this inquiry
                      </button>
                      <button onClick={() => { setLeadGate("email"); setLeadGateEmail(""); }} className="text-sm font-semibold hover:underline" style={{ color: MUTED }}>
                        Use a different email
                      </button>
                    </div>
                  </div>
                ) : (
                <form onSubmit={submitLead} className="space-y-3">
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold mb-1" style={{ color: MUTED }}>Business name *</label>
                      <input required placeholder="Your business" value={lead.businessName} onChange={(e) => setLead({ ...lead, businessName: e.target.value })} className={inputCls} style={inputStyle} />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1" style={{ color: MUTED }}>Your name *</label>
                      <input required placeholder="Your name" value={lead.contactName} onChange={(e) => setLead({ ...lead, contactName: e.target.value })} className={inputCls} style={inputStyle} />
                    </div>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold mb-1" style={{ color: MUTED }}>Email address *</label>
                      <input required type="email" placeholder="name@business.com" value={lead.email} onChange={(e) => setLead({ ...lead, email: e.target.value })} className={inputCls} style={inputStyle} />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1" style={{ color: MUTED }}>Where do you serve? *</label>
                      <select value={market} onChange={(e) => setMarket(e.target.value as Market)} className={inputCls} style={inputStyle}>
                        <option value="decatur">Decatur area</option>
                        <option value="effingham">Effingham area</option>
                      </select>
                    </div>
                  </div>
                  {interest === "package" && (
                    <>
                      <div>
                        <label className="block text-xs font-semibold mb-1" style={{ color: MUTED }}>Package</label>
                        <select value={selectedPackage} onChange={(e) => setSelectedPackage(e.target.value)} className={inputCls} style={inputStyle}>
                          {PACKAGES.map((pkg) => (
                            <option key={pkg.key} value={pkg.key}>{pkg.name}, ${pkg.priceCents / 100}/month, Decatur</option>
                          ))}
                          <option value="compact_single">Solo Community Partner Spotlight, $10 per issue</option>
                          <option value="featured_single">Single Featured Ad, $25 per issue</option>
                          <option value="offer_wall">Welcome Offer Wall, $20/month</option>
                        </select>
                      </div>
                      <div className="grid sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-semibold mb-1" style={{ color: MUTED }}>Business category</label>
                          <input placeholder="Restaurant, salon, contractor..." value={lead.category} onChange={(e) => setLead({ ...lead, category: e.target.value })} className={inputCls} style={inputStyle} />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold mb-1" style={{ color: MUTED }}>Desired start month</label>
                          <input placeholder="January 2027" value={lead.desiredStart} onChange={(e) => setLead({ ...lead, desiredStart: e.target.value })} className={inputCls} style={inputStyle} />
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold mb-1" style={{ color: MUTED }}>Your offer or main message</label>
                        <textarea rows={2} placeholder="What should readers do, book, buy, or remember?" value={lead.offer} onChange={(e) => setLead({ ...lead, offer: e.target.value })} className={`${inputCls} resize-none`} style={inputStyle} />
                      </div>
                      <label className="flex items-start gap-2.5 rounded-xl p-1 cursor-pointer">
                        <input type="checkbox" checked={lead.assetsReady} onChange={(e) => setLead({ ...lead, assetsReady: e.target.checked })} className="mt-0.5 h-4 w-4" style={{ accentColor: PINE }} />
                        <span className="text-sm" style={{ color: INK }}>My logo, image, and destination link are ready to send</span>
                      </label>
                    </>
                  )}
                  <div>
                    <label className="block text-xs font-semibold mb-1" style={{ color: MUTED }}>What would you like people to know? <span className="font-normal">(optional)</span></label>
                    <textarea rows={3} placeholder="Tell us about your business, event, offer or marketing goal." value={lead.goal} onChange={(e) => setLead({ ...lead, goal: e.target.value })} className={`${inputCls} resize-none`} style={inputStyle} />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1" style={{ color: MUTED }}>Personal cell for text updates <span className="font-normal">(optional, private)</span></label>
                    <input type="tel" autoComplete="tel" placeholder="(217) 555-0123" value={lead.personalCell} onChange={(e) => setLead({ ...lead, personalCell: e.target.value })} className={inputCls} style={inputStyle} />
                    <p className="text-[11px] mt-1" style={{ color: MUTED }}>Never shown on your listing. This is separate from your public phone.</p>
                    <label className="flex items-start gap-2.5 rounded-xl p-1 mt-1 cursor-pointer">
                      <input type="checkbox" checked={lead.textingOptIn} onChange={(e) => setLead({ ...lead, textingOptIn: e.target.checked })}
                        className="mt-0.5 h-4 w-4" style={{ accentColor: PINE }} />
                      <span className="text-sm" style={{ color: INK }}>
                        <span className="font-semibold">Yes, text me updates about my listing</span>
                        <br />
                        <span className="text-xs" style={{ color: MUTED }}>Optional. Leave this unchecked and we won&apos;t text you.</span>
                      </span>
                    </label>
                  </div>
                  <p className="text-xs leading-relaxed" style={{ color: MUTED }}>
                    {interest === "free"
                      ? "A free listing does not require a purchase. Free profiles and event submissions are subject to local eligibility and review."
                      : interest === "package"
                        ? "Packages are Decatur only and start by application. We check the placement calendar and category before accepting payment. Paid in advance per calendar month; cancel before renewal."
                        : interest === "campaign"
                          ? "A 7-issue campaign includes seven consecutive daily newsletters, weekends included. Placement availability and creative are confirmed before purchase."
                          : "Partnerships are billed monthly. Category exclusivity and placement guarantees will be confirmed in your agreement."}
                  </p>
                  {leadError && <p className="text-sm text-red-600">{leadError}</p>}
                  <button type="submit" disabled={leadBusy} className="w-full py-3.5 rounded-xl text-white font-semibold text-sm disabled:opacity-50 hover:opacity-90 inline-flex items-center justify-center gap-2" style={{ background: PINE }}>
                    {leadBusy
                      ? "One moment…"
                      : interest === "free"
                        ? <>Start my free listing <Arrow /></>
                        : interest === "package"
                        ? <>Send my application <Arrow /></>
                        : interest === "campaign"
                          ? <>Plan my 7-issue campaign <Arrow /></>
                          : <>Ask about a partnership <Arrow /></>}
                  </button>
                </form>
                )}
              </>
            )}
          </div>
        </div>
        <div className="border-t" style={{ borderColor: "rgba(255,255,255,0.14)" }}>
          <div className="max-w-6xl mx-auto px-6 py-6 flex flex-wrap items-center justify-between gap-4">
            <p className="text-white font-extrabold text-lg">The Gist <span className="block text-xs font-normal text-green-200/70">Local news, events and businesses in {workspace.area}.</span></p>
            <div className="flex gap-5 text-sm text-green-200">
              <button onClick={() => scrollToId("free")} className="hover:underline">Free marketing</button>
              <button onClick={() => scrollToId("sponsorships")} className="hover:underline">Sponsorships</button>
              <button onClick={() => scrollToId("proof")} className="hover:underline">Audience</button>
              <button onClick={() => scrollToId("faq")} className="hover:underline">FAQs</button>
            </div>
            <p className="text-xs text-green-200/60">© 2026 The Gist.</p>
          </div>
        </div>
      </section>
    </div>
  );
}
