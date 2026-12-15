"use client";

import { useEffect, useRef, useState } from "react";
import Link from "@/components/workspace/WorkspaceLink";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { workspaceFetch } from "@/lib/workspace-client";
import { PARTNER_CATEGORIES } from "@/lib/partner-categories";
import { DIRECTORY_BADGES, slugifyBusiness } from "@/lib/directory-profile";
import { PACKAGES, PACKAGE_TERMS } from "@/lib/packages";
import type { AudienceCounts } from "@/lib/audience-counts";

// Partner pages (redesign Dec 14, 2026, Chad feedback: the old page
// looked AI generated). Two variants share all the mechanics:
// variant "paid" is /sponsor (Decatur goal packages first, Effingham
// a la carte, application lead form), variant "free" is /free-listing
// (free Community Partner signup with gate, website auto-fill,
// personal cell opt-in, Starred and Premium add-ons). Human local
// voice, big plain headlines, real photos, one idea per section.
type Market = "decatur" | "effingham";
type Interest = "free" | "campaign" | "partner" | "package";

const CAMPAIGN_PRICE: Record<Market, number> = { decatur: 150, effingham: 99 };
export type { AudienceCounts };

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

// Hand-drawn-feel touches: marker highlight and rotated sticker badges.
function Highlight({ children }: { children: React.ReactNode }) {
  return (
    <span style={{ backgroundImage: "linear-gradient(transparent 58%, #fde68a 58%, #fde68a 94%, transparent 94%)", padding: "0 0.08em" }}>
      {children}
    </span>
  );
}
function Sticker({ children, rotate = "-2deg", tone = "green" }: { children: React.ReactNode; rotate?: string; tone?: "green" | "amber" | "light" }) {
  const styles = {
    green: { background: MINT, color: "#166534", border: "1px solid #86efac" },
    amber: { background: "#fef3c7", color: "#92400e", border: "1px solid #fcd34d" },
    light: { background: "rgba(255,255,255,0.14)", color: "#bbf7d0", border: "1px solid rgba(255,255,255,0.35)" },
  } as const;
  return (
    <span className="inline-block text-[11px] font-extrabold tracking-[0.14em] uppercase px-3 py-1.5 rounded-full shadow-sm"
      style={{ ...styles[tone], transform: `rotate(${rotate})` }}>
      {children}
    </span>
  );
}

const PAID_FAQS: { q: string; a: string }[] = [
  {
    q: "How do the monthly packages work?",
    a: "Pick the goal that sounds like you: stay recognizable, promote one offer, or be part of the morning routine. Apply in two minutes, we check the placement calendar and your category, then reply by email. You pay only after we confirm your dates. Placement counts are exact per calendar month, at most one featured ad and one solo spotlight listing per issue, never both for you on the same date. A solo spotlight listing is your Community Partner listing spotlighted on its own in the newsletter.",
  },
  {
    q: "Do you guarantee clicks, leads, or sales?",
    a: "No, and be careful with anyone who does. We guarantee the placements we agreed on, and we correct or credit any placement we miss. You get delivery dates and recorded advertiser-link clicks, and Customer Action and Presenting Partner add agreed action tracking with one tracked link and/or redemption code.",
  },
  {
    q: "What makes Presenting Partner different?",
    a: "It is the top package: eight featured ads and four solo spotlight listings a month, a Premium Directory spot, a welcome offer for new subscribers, Starred placement in every issue, up to two campaigns, and a 20 minute check-in with Chad every month. Two positions to start, and category exclusivity applies only within the Presenting Partner program. Competitors can still buy other advertising, and paid placement never buys news coverage.",
  },
  {
    q: "Are packages available in Effingham?",
    a: "Not yet. Packages are launching in Decatur first, priced for the Decatur audience, with Effingham pricing kept separate. Effingham businesses can start free and use Premium Directory Placement, Starred Community Partners, and the 7-Issue Featured Campaign at Effingham prices.",
  },
  {
    q: "Can I cancel?",
    a: "Yes. Packages are paid in advance for one calendar month. Cancel before the next renewal and your benefits run through the paid period. We recommend giving it three months to work, but that is a recommendation, not a contract.",
  },
];

const FREE_FAQS: { q: string; a: string }[] = [
  {
    q: "Is the listing really free?",
    a: "Yes. Eligible local businesses get a free Community Partner listing, their own directory page, and event submissions. No credit card to join, and no paid upgrade required, ever.",
  },
  {
    q: "What do I actually get?",
    a: "A page in the public directory with your photos, hours, offerings, and current offer, organized by category so neighbors can find you. You also join the pool for the rotating Spotlight in the newsletter.",
  },
  {
    q: "Will I definitely appear in the newsletter?",
    a: "Not guaranteed. Free listings rotate through the Spotlight, so appearances come and go. If you need a guaranteed spot on a specific date, that is what the paid options are for.",
  },
  {
    q: "Can I share events for free?",
    a: "Yes. Eligible community events can be submitted for free and considered for the calendar and newsletter. When a ticketed event or deadline needs guaranteed placement, a 7-Issue Featured Campaign is the upgrade.",
  },
  {
    q: "I am already listed. Do I sign up again?",
    a: "No. Start with your email above and we will send your sponsor portal link instead, so you can update your listing without redoing anything.",
  },
];

export default function SponsorshipLanding({ audienceCounts = null, variant = "paid" }: { audienceCounts?: AudienceCounts | null; variant?: "paid" | "free" }) {
  const counts = audienceCounts ?? FALLBACK_COUNTS;
  const countsExact = audienceCounts !== null;
  const marketLine: Record<Market, string> = {
    decatur: `Decatur: ${formatCount(counts.decatur, countsExact)} subscriptions · approximately 15-mile editorial coverage radius`,
    effingham: `Effingham: ${formatCount(counts.effingham, countsExact)} subscriptions · approximately 30-mile editorial coverage radius`,
  };
  const { workspace } = useWorkspace();
  const [marketChoice, setMarket] = useState<Market>(workspace.slug === "effingham" ? "effingham" : "decatur");
  // Effingham lock (Dec 2026 audit): Decatur package pricing never shows
  // on the Effingham site, so the market toggle cannot reveal it there.
  // Decatur visitors can still browse Effingham options.
  const market: Market = workspace.slug === "effingham" ? "effingham" : marketChoice;
  const [selectedPackage, setSelectedPackage] = useState<string>("customer_action");
  const [interest, setInterest] = useState<Interest>(variant === "paid" && workspace.slug === "decatur" ? "package" : variant === "paid" ? "campaign" : "free");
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
      const res = interest === "package" && market === "decatur"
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
      setLeadDone(interest === "package" && market !== "decatur" ? "campaign" : interest);
    } catch (err) {
      setLeadError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setLeadBusy(false);
    }
  }

  const inputCls = "w-full px-4 py-3.5 border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent placeholder:text-gray-400 bg-white";
  const inputStyle = { borderColor: BORDER, color: INK } as const;

  const isEffinghamSite = workspace.slug === "effingham";
  const cityCount = isEffinghamSite ? counts.effingham : counts.decatur;
  const cityName = isEffinghamSite ? "Effingham" : "Decatur";

  const freeSignupCard = (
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
                      <span style={{ color: MUTED }}>{heroMoreOpen ? "-" : "+"}</span>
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
  );

  const leadCard = (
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
                  ] as [Interest, string][]).filter(([value]) => (workspace.slug === "decatur" && market === "decatur") || value !== "package").map(([value, label]) => (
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
                  {(interest === "package" && market === "decatur") && (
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
                      : (interest === "package" && market === "decatur")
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
                        : (interest === "package" && market === "decatur")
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
  );

  const packageLines: Record<string, string[]> = {
    local_visibility: [
      "Your listing spotlighted on its own in the newsletter, 4 times a month",
      "A premium spot at the top of the directory",
      "A welcome offer shown to new subscribers",
      "We tidy up one message from you",
      "A plain report: when it ran, what got clicked",
    ],
    customer_action: [
      "4 featured ads, right after the morning hello",
      "Your listing spotlighted on its own, 4 times a month",
      "Premium directory spot and a welcome offer",
      "We help shape one clear offer, in two versions",
      "Click and action tracking, agreed up front",
    ],
    presenting_partner: [
      "8 featured ads, right after the morning hello",
      "Your listing spotlighted on its own, 4 times a month",
      "Starred in every single issue, one of five spots",
      "Up to two campaigns, refreshed twice a month",
      "A 20 minute check-in with Chad every month",
    ],
  };
  const packageGoals: Record<string, string> = {
    local_visibility: "I want people to remember we exist.",
    customer_action: "I want people to book, buy, or stop in.",
    presenting_partner: "I want to be part of the morning routine.",
  };

  const alaCarte: [string, string, string, string][] = [
    ["Free business listing", "Free", "Your own directory page, event submissions, and a place in the rotating Spotlight pool. Appearances are not guaranteed.", "free"],
    ["Gist Board post", "$5 / week", "One short post that runs in every issue while it is live, weekends included.", "board"],
    ["Premium Directory Placement", "$20 / month", "Your listing in the featured group at the top of the directory, above the standard listings.", "premium"],
    ["Starred Community Partners", "$40 / month", "Your listing pinned in the Community Partners block in every issue. Five spots per city, that is it.", "starred"],
    ["Welcome Offer Wall", "$20 / month", "One offer shown to new Decatur subscribers right after they sign up. Not sent to the whole list.", "offer_wall"],
    ["Solo Community Partner Spotlight", "$10 / issue", "Your Community Partner listing spotlighted on its own in one issue, with your message and one tracked link.", "compact_single"],
    ["Single Featured Ad", "$25 / issue", "One featured block right after the intro. Up to 70 words, one image or logo, one call to action.", "featured_single"],
    ["7-Issue Featured Campaign", market === "effingham" ? "$99" : "$150", `One featured promotion in seven straight daily ${market === "effingham" ? "Effingham" : "Decatur"} issues, weekends included.`, "campaign"],
  ];

  function alaCarteAction(action: string) {
    if (action === "board") return <Link href="/board/post" className="font-bold text-sm hover:underline whitespace-nowrap" style={{ color: PINE_DARK }}>Post to the Board</Link>;
    if (action === "campaign") return <Link href={campaignHref()} className="font-bold text-sm hover:underline whitespace-nowrap" style={{ color: PINE_DARK }}>Plan a campaign</Link>;
    if (action === "free" || action === "premium" || action === "starred")
      return <Link href="/free-listing" className="font-bold text-sm hover:underline whitespace-nowrap" style={{ color: PINE_DARK }}>Start free</Link>;
    return (
      <button onClick={() => { setInterest("package"); setSelectedPackage(action); setMarket("decatur"); scrollToId("get-started"); }} className="font-bold text-sm hover:underline whitespace-nowrap" style={{ color: PINE_DARK }}>
        Apply
      </button>
    );
  }

  const faqSection = (faqs: { q: string; a: string }[]) => (
    <section id="faq" className="scroll-mt-16" style={{ background: MINT_BG }}>
      <div className="max-w-6xl mx-auto px-6 py-16 sm:py-24 grid lg:grid-cols-[1fr_1.4fr] gap-10">
        <div>
          <Sticker rotate="-2deg">Straight answers</Sticker>
          <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.05] mt-5 mb-4">Good questions.<br />Plain answers.</h2>
          <p className="leading-relaxed" style={{ color: MUTED }}>No fine print games. If you are still unsure, ask a human.</p>
          <p className="mt-5 text-sm" style={{ color: MUTED }}>
            <Link href="/book" className="font-bold underline underline-offset-2 hover:opacity-80" style={{ color: PINE }}>
              Book a 30-minute call with Chad
            </Link>
          </p>
        </div>
        <div className="space-y-3">
          {faqs.map((f, i) => (
            <div key={f.q} className="rounded-2xl bg-white border overflow-hidden" style={{ borderColor: BORDER }}>
              <button onClick={() => setOpenFaq(openFaq === i ? null : i)} className="w-full flex items-center justify-between gap-4 text-left px-5 py-4 font-bold text-sm sm:text-base">
                {f.q}
                <span className="text-xl leading-none shrink-0" style={{ color: PINE }}>{openFaq === i ? "-" : "+"}</span>
              </button>
              {openFaq === i && <p className="px-5 pb-5 text-sm leading-relaxed" style={{ color: MUTED }}>{f.a}</p>}
            </div>
          ))}
        </div>
      </div>
    </section>
  );

  const footer = (
    <div className="border-t" style={{ borderColor: "rgba(255,255,255,0.14)" }}>
      <div className="max-w-6xl mx-auto px-6 py-6 flex flex-wrap items-center justify-between gap-4">
        <p className="text-white font-extrabold text-lg">The Gist <span className="block text-xs font-normal text-green-200/70">Local news, events and businesses in {workspace.area}.</span></p>
        <div className="flex flex-wrap gap-5 text-sm text-green-200">
          <Link href="/free-listing" className="hover:underline">Free listing</Link>
          <Link href="/sponsor" className="hover:underline">Paid packages</Link>
          <Link href="/partners" className="hover:underline">Directory</Link>
          <button onClick={() => scrollToId("faq")} className="hover:underline">FAQs</button>
        </div>
        <p className="text-xs text-green-200/60">© 2026 The Gist.</p>
      </div>
    </div>
  );

  if (variant === "free") {
    return (
      <div style={{ background: CREAM, color: INK }} className="font-sans pb-24 lg:pb-0">
        <div className="text-center px-4 py-2.5 text-[13px]" style={{ background: PINE_DEEP, color: "#f0fdf4" }}>
          Want guaranteed spots in the newsletter instead?{" "}
          <Link href="/sponsor" className="font-bold underline underline-offset-2" style={{ color: "#86efac" }}>
            {isEffinghamSite ? "See paid options" : "See the paid packages"}
          </Link>
        </div>

        <section className="max-w-6xl mx-auto px-6 pt-12 sm:pt-20 pb-16">
          <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-12 items-start">
            <div>
              <Sticker rotate="-2deg">Free for local businesses</Sticker>
              <h1 className="text-4xl sm:text-6xl font-extrabold tracking-tight leading-[1.02] mt-6 mb-6">
                Get your business in front of {cityName} neighbors. <Highlight>For free.</Highlight>
              </h1>
              <p className="text-lg leading-relaxed mb-8 max-w-xl" style={{ color: MUTED }}>
                Claim your free Community Partner listing and your own page in the {cityName} directory.
                No credit card. No catch. It takes about a minute, and we can pull most of it from your website for you.
              </p>
              <div className="space-y-4 text-base leading-relaxed max-w-xl mb-10">
                <p><strong>Your own directory page.</strong> Photos, hours, what you offer, and a link people can share.</p>
                <p><strong>A shot at the Spotlight.</strong> Free listings rotate through the newsletter Spotlight. Not guaranteed, but it is real exposure for zero dollars.</p>
                <p><strong>Share your events.</strong> Send us what is happening and we will consider it for the calendar and the newsletter.</p>
              </div>
              <p className="text-base leading-relaxed max-w-xl rounded-2xl bg-white border p-5" style={{ borderColor: BORDER }}>
                <strong>{formatCount(cityCount, countsExact)} {cityName} neighbors</strong> get The Gist in their inbox,
                and about <strong>36 out of every 100</strong> open a typical issue. Your listing puts you where they already look.
              </p>
            </div>
            <div className="lg:sticky lg:top-24">{freeSignupCard}</div>
          </div>
        </section>

        <section className="bg-white border-y" style={{ borderColor: BORDER }}>
          <div className="max-w-6xl mx-auto px-6 py-16 sm:py-24 grid lg:grid-cols-2 gap-12 items-center">
            <div className="relative max-w-md mx-auto w-full" style={{ transform: "rotate(-1.5deg)" }}>
              <div className="rounded-3xl border bg-white shadow-xl shadow-gray-900/10 overflow-hidden" style={{ borderColor: BORDER }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/sample-listing/cover.jpg" alt="Sample Community Partner listing cover photo" className="w-full h-44 object-cover" />
                <div className="p-6">
                  <p className="text-[11px] font-bold tracking-[0.16em] uppercase mb-1" style={{ color: PINE }}>Food and drink</p>
                  <h3 className="text-xl font-extrabold mb-2">Prairie Street Bakery and Cafe</h3>
                  <p className="text-sm leading-relaxed mb-4" style={{ color: MUTED }}>Fresh bread, pastries, and coffee, baked in-house every morning.</p>
                  <p className="text-sm"><span className="font-bold">Open today</span> <span style={{ color: MUTED }}>until 3 PM</span></p>
                </div>
              </div>
              <div className="absolute -top-3 -right-2"><Sticker rotate="4deg" tone="amber">Sample listing</Sticker></div>
            </div>
            <div>
              <Sticker rotate="1.5deg">See what yours could look like</Sticker>
              <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.05] mt-5 mb-5">A real page for your business, not just a name on a list.</h2>
              <p className="text-lg leading-relaxed mb-7" style={{ color: MUTED }}>
                Add photos, your story, hours, offerings, and a current offer. When a neighbor searches the directory,
                this is what they find.
              </p>
              <div className="flex flex-wrap gap-3">
                <Link href="/partners/sample-listing" className="px-5 py-3 rounded-xl text-white font-bold text-sm inline-flex items-center gap-2 hover:opacity-90" style={{ background: PINE_DARK }}>
                  See the sample listing <Arrow />
                </Link>
                <button onClick={() => scrollToId("free-signup")} className="px-5 py-3 rounded-xl font-bold text-sm border bg-white hover:opacity-80" style={{ borderColor: BORDER }}>
                  Claim mine, free
                </button>
              </div>
            </div>
          </div>
        </section>

        <section className="max-w-6xl mx-auto px-6 py-16 sm:py-24">
          <Sticker rotate="-1.5deg">What happens next</Sticker>
          <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.05] mt-5 mb-12 max-w-2xl">Three steps and you are in.</h2>
          <div className="grid md:grid-cols-3 gap-10">
            {[
              ["1", "Tell us who you are", "Start with your email. If you are already listed, we send your portal link instead of making you redo anything."],
              ["2", "We build your page", "Give us your website and we pull your details, hours, and logo. Check it over, tweak anything, done."],
              ["3", "Neighbors find you", "Your page goes live in the directory, you join the rotating Spotlight pool, and you can share events anytime."],
            ].map(([num, title, body]) => (
              <div key={num}>
                <p className="text-6xl font-extrabold mb-3" style={{ color: PINE }}>{num}</p>
                <h3 className="text-xl font-extrabold mb-2">{title}</h3>
                <p className="leading-relaxed" style={{ color: MUTED }}>{body}</p>
              </div>
            ))}
          </div>
          {!isEffinghamSite && (
            <figure className="mt-16 max-w-3xl" style={{ transform: "rotate(-1deg)" }}>
              <div className="bg-white p-3 pb-4 rounded-2xl shadow-xl shadow-gray-900/10 border" style={{ borderColor: BORDER }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/partner/dinner-club.jpg" alt="Neighbors at the first Gist Dinner Club in Decatur" className="w-full rounded-xl object-cover" />
                <figcaption className="text-sm pt-3 px-1" style={{ color: MUTED }}>
                  The first Gist Dinner Club, December 2026. These are the neighbors reading every morning.
                </figcaption>
              </div>
            </figure>
          )}
        </section>

        <section style={{ background: PINE_DEEP }}>
          <div className="max-w-6xl mx-auto px-6 py-16 sm:py-24 grid lg:grid-cols-2 gap-12 items-center">
            <div className="text-white">
              <Sticker rotate="-2deg" tone="light">Only if you want more</Sticker>
              <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.05] mt-5 mb-5">
                {isEffinghamSite ? "Want a guaranteed spot?" : "Free is the start. Packages do the heavy lifting."}
              </h2>
              <p className="text-lg leading-relaxed text-green-200 mb-8 max-w-lg">
                {isEffinghamSite
                  ? "Packages are launching in Decatur first. In Effingham you can still grab a guaranteed spot with the options on the right, priced for Effingham."
                  : "When you want guaranteed spots in the newsletter, not just a chance at the Spotlight, pick a goal and we handle the placements."}
              </p>
              <Link href="/sponsor" className="inline-flex items-center gap-2 bg-white font-bold px-6 py-3.5 rounded-xl text-sm hover:bg-green-50" style={{ color: PINE_DARK }}>
                {isEffinghamSite ? "See paid options" : "See the packages"} <Arrow />
              </Link>
            </div>
            <div className="space-y-3">
              {(isEffinghamSite
                ? [
                    ["Premium Directory Placement", "$20/mo", "Featured group at the top of the directory.", "/sponsor"],
                    ["Starred Community Partners", "$40/mo", "In every issue. Five spots per city.", "/sponsor"],
                    ["7-Issue Featured Campaign", "$99", "Seven straight daily Effingham issues.", "/sponsor"],
                  ] as [string, string, string, string][]
                : PACKAGES.map((pkg) => [pkg.name, `$${pkg.priceCents / 100}/mo`, packageGoals[pkg.key], `/sponsor/${pkg.slug}`] as [string, string, string, string])
              ).map(([name, price, desc, href]) => (
                <Link key={name} href={href || "/sponsor"} className="flex items-center gap-4 bg-green-800 border border-green-700 rounded-2xl px-5 py-4 hover:border-green-400 transition-colors">
                  <div className="flex-1 min-w-0">
                    <p className="text-white font-bold">{name}</p>
                    <p className="text-green-300 text-sm mt-0.5">{desc}</p>
                  </div>
                  <span className="text-green-300 font-extrabold shrink-0">{price}</span>
                </Link>
              ))}
            </div>
          </div>
          {footer}
        </section>

        {faqSection(FREE_FAQS)}

        <section className="max-w-6xl mx-auto px-6 py-16 sm:py-24 text-center">
          <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.05] mb-5">Your neighbors are already reading.<br />Make sure they can find you.</h2>
          <button onClick={() => scrollToId("free-signup")} className="px-6 py-3.5 rounded-xl text-white font-bold text-sm inline-flex items-center gap-2 hover:opacity-90" style={{ background: PINE_DARK }}>
            Get my free listing <Arrow />
          </button>
        </section>

        <div className="fixed bottom-0 inset-x-0 z-40 lg:hidden px-4 pb-4 pt-2" style={{ background: "linear-gradient(to top, rgba(242,246,241,0.97) 70%, transparent)" }}>
          <button onClick={() => scrollToId("free-signup")} className="w-full py-3.5 rounded-xl text-white font-bold text-sm shadow-lg" style={{ background: PINE_DARK }}>
            Get my free listing
          </button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ background: CREAM, color: INK }} className="font-sans pb-24 lg:pb-0">
      <div className="text-center px-4 py-2.5 text-[13px]" style={{ background: PINE_DEEP, color: "#f0fdf4" }}>
        Just want the free listing?{" "}
        <Link href="/free-listing" className="font-bold underline underline-offset-2" style={{ color: "#86efac" }}>
          Get listed for free
        </Link>
      </div>

      <section className="max-w-6xl mx-auto px-6 pt-12 sm:pt-20 pb-16">
        <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-12 items-center">
          <div>
            <Sticker rotate="-2deg">For {cityName} businesses</Sticker>
            <h1 className="text-4xl sm:text-6xl font-extrabold tracking-tight leading-[1.02] mt-6 mb-6">
              Your <Highlight>neighbors</Highlight> read The Gist every morning.
            </h1>
            <p className="text-lg leading-relaxed mb-8 max-w-xl" style={{ color: MUTED }}>
              {isEffinghamSite
                ? "Put your business in the email they actually open. Packages are launching in Decatur first, and Effingham has its own guaranteed spots below."
                : "Put your business in the email they actually open. Pick a goal, apply in two minutes, and we handle the placements, the creative help, and the reporting."}
            </p>
            <div className="flex flex-wrap items-center gap-3 mb-10">
              <button onClick={() => scrollToId("sponsorships")} className="px-6 py-3.5 rounded-xl text-white font-bold text-sm inline-flex items-center gap-2 hover:opacity-90" style={{ background: PINE_DARK }}>
                {isEffinghamSite ? "See your options" : "See the packages"} <Arrow />
              </button>
              <Link href="/free-listing" className="px-5 py-3.5 rounded-xl font-bold text-sm border bg-white hover:opacity-80" style={{ borderColor: BORDER }}>
                Just want the free listing?
              </Link>
            </div>
            <div className="space-y-3 text-base leading-relaxed max-w-xl">
              <p><strong>{formatCount(cityCount, countsExact)} {cityName} neighbors</strong> subscribe to The Gist.</p>
              <p>About <strong>36 out of every 100</strong> open a typical issue. That is a habit, not a scroll-by.</p>
              <p>It lands <strong>every day at 10 AM</strong>, weekends included, so your name keeps showing up.</p>
            </div>
          </div>
          <div className="relative">
            {!isEffinghamSite ? (
              <>
                <figure style={{ transform: "rotate(-1.5deg)" }}>
                  <div className="bg-white p-3 pb-4 rounded-2xl shadow-xl shadow-gray-900/10 border" style={{ borderColor: BORDER }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/partner/dinner-club.jpg" alt="Neighbors at the first Gist Dinner Club in Decatur" className="w-full rounded-xl object-cover" />
                    <figcaption className="text-sm pt-3 px-1" style={{ color: MUTED }}>
                      The first Gist Dinner Club, December 2026. Real neighbors, real tables.
                    </figcaption>
                  </div>
                </figure>
                <div className="absolute -top-3 -left-2"><Sticker rotate="-5deg" tone="amber">{formatCount(cityCount, countsExact)} local readers</Sticker></div>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/partner/lake-decatur.jpg" alt="The Gist Decatur daily news graphic over Lake Decatur" className="hidden sm:block absolute -bottom-10 -left-8 w-32 rounded-xl shadow-xl border-4 border-white" style={{ transform: "rotate(4deg)" }} />
              </>
            ) : (
              <div className="rounded-3xl text-white p-8 sm:p-10" style={{ background: PINE_DEEP, transform: "rotate(-1deg)" }}>
                <Sticker rotate="-3deg" tone="amber">{formatCount(cityCount, countsExact)} local readers</Sticker>
                <p className="text-2xl sm:text-3xl font-extrabold leading-snug mt-6 mb-4">A local email, written for {cityName}, read at kitchen tables every morning.</p>
                <p className="text-green-200 leading-relaxed">No national noise. Just the news, events, and businesses around here, including yours when you grab a spot.</p>
              </div>
            )}
          </div>
        </div>
      </section>

      <section id="sponsorships" className="max-w-6xl mx-auto px-6 py-16 sm:py-24 scroll-mt-16">
        <div className="flex flex-wrap items-end justify-between gap-6 mb-12">
          <div className="max-w-2xl">
            <Sticker rotate="-1.5deg">{market === "decatur" ? "Monthly packages" : "Effingham options"}</Sticker>
            <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.05] mt-5 mb-4">
              {market === "decatur" ? <>Pick the goal.<br />We handle the rest.</> : <>Packages start in Decatur.<br />Effingham, you are up next.</>}
            </h2>
            <p className="text-lg leading-relaxed" style={{ color: MUTED }}>
              {market === "decatur"
                ? "Three simple plans, priced for the Decatur audience. Apply first, pay only after we confirm your dates. No self-serve checkout, no surprises."
                : "Monthly packages are launching in Decatur first, with Effingham pricing kept separate. Until they open here, these guaranteed spots are yours to grab."}
            </p>
          </div>
          <div>
            {workspace.slug !== "effingham" && (
            <div className="inline-flex rounded-full border p-1 bg-white" style={{ borderColor: BORDER }}>
              {(["decatur", "effingham"] as Market[]).map((m) => (
                <button key={m} onClick={() => setMarket(m)} className="px-4 py-2 rounded-full text-sm font-bold transition-colors"
                  style={market === m ? { background: PINE_DARK, color: "#fff" } : { color: MUTED }}>
                  {m === "decatur" ? "Decatur" : "Effingham"}
                </button>
              ))}
            </div>
            )}
            <p className="text-xs mt-2 text-right" style={{ color: MUTED }}>{marketLine[market]}</p>
          </div>
        </div>

        {market !== "decatur" ? (
          <div className="rounded-3xl border bg-white p-8 sm:p-10 shadow-sm max-w-3xl" style={{ borderColor: BORDER }}>
            <h3 className="text-2xl sm:text-3xl font-extrabold mb-3">Want Effingham packages when they open?</h3>
            <p className="leading-relaxed mb-6" style={{ color: MUTED }}>
              Start with your free listing today, then tell us you want in. Effingham businesses can also use Premium
              Directory Placement at $20/month, Starred Community Partners at $40/month, or a 7-Issue Featured
              Campaign at $99 right now. See the full list below.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link href="/free-listing" className="px-5 py-3 rounded-xl text-white font-bold text-sm hover:opacity-90" style={{ background: PINE_DARK }}>Start with the free listing</Link>
              <button onClick={() => { setInterest("campaign"); scrollToId("get-started"); }} className="px-5 py-3 rounded-xl font-bold text-sm border bg-white hover:opacity-80" style={{ borderColor: BORDER }}>Talk to us about Effingham</button>
            </div>
          </div>
        ) : (
          <div className="grid lg:grid-cols-3 gap-6 items-stretch">
            {PACKAGES.map((pkg) => (
              <div key={pkg.key} className="relative rounded-3xl border bg-white p-7 sm:p-8 flex flex-col"
                style={{
                  borderColor: pkg.recommended ? PINE : BORDER,
                  borderWidth: pkg.recommended ? 2 : 1,
                  boxShadow: pkg.recommended ? "0 24px 48px rgba(20,83,45,0.14)" : "0 4px 16px rgba(17,24,39,0.05)",
                  transform: pkg.recommended ? "rotate(-0.6deg)" : undefined,
                }}>
                {pkg.badge && (
                  <div className="absolute -top-3 left-6"><Sticker rotate="-3deg" tone={pkg.recommended ? "amber" : "green"}>{pkg.recommended ? "Start here" : pkg.badge}</Sticker></div>
                )}
                <p className="text-base font-bold leading-snug mt-2 mb-4" style={{ color: PINE }}>&ldquo;{packageGoals[pkg.key]}&rdquo;</p>
                <h3 className="text-2xl font-extrabold mb-1">{pkg.name}</h3>
                <p className="mb-5"><span className="text-5xl font-extrabold tracking-tight">${pkg.priceCents / 100}</span> <span style={{ color: MUTED }}>/ month</span></p>
                <ul className="space-y-3 text-[15px] leading-relaxed flex-1 mb-8">
                  {packageLines[pkg.key].map((item) => (
                    <li key={item} className="flex gap-2.5"><span style={{ color: PINE }} className="mt-1 shrink-0"><Check className="w-4 h-4" /></span>{item}</li>
                  ))}
                </ul>
                <button onClick={() => { setInterest("package"); setSelectedPackage(pkg.key); setMarket("decatur"); scrollToId("get-started"); }}
                  className="block w-full text-center py-3.5 rounded-xl text-white font-bold text-sm hover:opacity-90"
                  style={{ background: pkg.recommended ? PINE : PINE_DARK }}>
                  Apply for {pkg.name}
                </button>
                <p className="text-xs text-center mt-3" style={{ color: MUTED }}>Apply first. Pay after we confirm your dates.</p>
                <Link href={`/sponsor/${pkg.slug}`} className="block text-center text-sm font-bold mt-3 hover:underline" style={{ color: PINE_DARK }}>
                  See how {pkg.name} works
                </Link>
              </div>
            ))}
          </div>
        )}
        {market === "decatur" && (
          <p className="text-sm mt-8 max-w-3xl leading-relaxed" style={{ color: MUTED }}>
            Every package keeps your free listing and adds a Premium Directory spot. When you have a suitable offer,
            we also add a Welcome Offer Wall listing shown to new subscribers after signup.
          </p>
        )}
      </section>

      {market === "decatur" && (
        <section className="bg-white border-y" style={{ borderColor: BORDER }}>
          <div className="max-w-6xl mx-auto px-6 py-16 sm:py-24 grid lg:grid-cols-[1fr_1.1fr] gap-12 items-start">
            <div className="lg:sticky lg:top-24">
              <Sticker rotate="1.5deg">See it in the issue</Sticker>
              <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.05] mt-5 mb-6">Here is where your business shows up.</h2>
              <div className="space-y-5 text-base leading-relaxed">
                <p><strong>1. The featured ad</strong> sits right after the morning hello, before the news. One per issue, so it never fights for attention.</p>
                <p><strong>2. The solo spotlight</strong> is your Community Partner listing spotlighted on its own, with your message and one tracked link.</p>
                <p><strong>3. Starred partners</strong> sit in the Community Partners block in every issue. Presenting Partners are always there.</p>
              </div>
              <button onClick={() => scrollToId("get-started")} className="mt-8 px-6 py-3.5 rounded-xl text-white font-bold text-sm inline-flex items-center gap-2 hover:opacity-90" style={{ background: PINE_DARK }}>
                Apply for a package <Arrow />
              </button>
            </div>
            <div className="relative max-w-xl mx-auto w-full" style={{ transform: "rotate(0.8deg)" }}>
              <div className="absolute -top-3 -right-2 z-10"><Sticker rotate="4deg" tone="amber">Sample issue</Sticker></div>
              <div className="rounded-3xl border shadow-xl shadow-gray-900/10 overflow-hidden" style={{ borderColor: BORDER, background: "#fffdf7" }}>
                <div className="px-6 sm:px-8 pt-7 pb-5 border-b" style={{ borderColor: BORDER }}>
                  <p className="text-2xl font-extrabold tracking-tight">The Gist <span style={{ color: PINE }}>Decatur</span></p>
                  <p className="text-xs mt-1" style={{ color: MUTED }}>Tuesday morning. Coffee first, news second.</p>
                  <p className="text-sm leading-relaxed mt-4">Good morning, Decatur. Here is what is happening around town today, plus one bakery worth your detour.</p>
                </div>
                <div className="px-6 sm:px-8 py-5">
                  <p className="text-[10px] font-bold tracking-[0.18em] uppercase mb-2" style={{ color: MUTED }}>Advertisement</p>
                  <div className="rounded-2xl border-2 p-5" style={{ borderColor: PINE, background: MINT_BG }}>
                    <p className="font-extrabold text-lg leading-snug mb-1">Cinnamon rolls, still warm at 7 AM</p>
                    <p className="text-sm leading-relaxed mb-3" style={{ color: MUTED }}>Prairie Street Bakery bakes in-house every morning. Order ahead and skip the line.</p>
                    <span className="inline-block px-4 py-2 rounded-lg text-white text-sm font-bold" style={{ background: PINE }}>Order ahead</span>
                  </div>
                  <p className="text-[11px] font-bold mt-2" style={{ color: PINE }}>1. Featured ad, right after the intro</p>
                </div>
                <div className="px-6 sm:px-8 py-2 space-y-2">
                  <p className="text-sm"><strong>City council</strong> <span style={{ color: MUTED }}>votes on the road plan tonight.</span></p>
                  <p className="text-sm"><strong>This weekend</strong> <span style={{ color: MUTED }}>three markets, one parade, zero excuses.</span></p>
                </div>
                <div className="px-6 sm:px-8 py-5">
                  <p className="text-[10px] font-bold tracking-[0.18em] uppercase mb-2" style={{ color: MUTED }}>Community Partner Spotlight</p>
                  <div className="rounded-2xl border p-5 flex gap-4 items-start bg-white" style={{ borderColor: BORDER }}>
                    <div className="w-12 h-12 rounded-xl shrink-0 flex items-center justify-center font-extrabold text-white" style={{ background: "#b45309" }}>PB</div>
                    <div>
                      <p className="font-extrabold">Prairie Street Bakery and Cafe</p>
                      <p className="text-sm leading-relaxed" style={{ color: MUTED }}>Fresh bread and custom cakes, downtown. Day-old rack half price after 4 PM.</p>
                      <span className="text-sm font-bold" style={{ color: PINE }}>See the menu</span>
                    </div>
                  </div>
                  <p className="text-[11px] font-bold mt-2" style={{ color: PINE }}>2. Solo spotlight: your listing on its own</p>
                </div>
                <div className="px-6 sm:px-8 py-5 border-t" style={{ borderColor: BORDER, background: MINT_BG }}>
                  <p className="text-[10px] font-bold tracking-[0.18em] uppercase mb-3" style={{ color: MUTED }}>Community Partners</p>
                  <ul className="space-y-2 text-sm">
                    <li className="flex items-center gap-2"><span style={{ color: "#b45309" }}>★</span><strong>Prairie Street Bakery and Cafe</strong><span style={{ color: MUTED }}>Starred, every issue</span></li>
                    <li className="flex items-center gap-2"><span style={{ color: "#b45309" }}>★</span><span>Your business could sit here</span></li>
                    <li className="flex items-center gap-2"><span style={{ color: MUTED }}>·</span><span style={{ color: MUTED }}>Rotating free listings</span></li>
                  </ul>
                  <p className="text-[11px] font-bold mt-3" style={{ color: PINE }}>3. Starred in the Community Partners block</p>
                </div>
              </div>
              <p className="text-xs text-center mt-4" style={{ color: MUTED }}>Sample only. Prairie Street Bakery is fictional, the spots are real.</p>
            </div>
          </div>
        </section>
      )}

      <section className="max-w-6xl mx-auto px-6 py-16 sm:py-24">
        <Sticker rotate="-1.5deg">One piece at a time</Sticker>
        <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.05] mt-5 mb-4">Or just buy the one thing you need.</h2>
        <p className="text-lg leading-relaxed mb-10 max-w-2xl" style={{ color: MUTED }}>
          Packages are the better deal when you want a goal handled month after month. These are for a single push.
        </p>
        <div className="rounded-3xl border bg-white shadow-sm divide-y" style={{ borderColor: BORDER }}>
          {alaCarte
            .filter(([, , , action]) => market !== "effingham" || !["offer_wall", "compact_single", "featured_single"].includes(action))
            .map(([name, price, desc, action]) => (
              <div key={name} className="flex flex-wrap items-center gap-x-6 gap-y-2 px-6 py-5" style={{ borderColor: BORDER }}>
                <div className="flex-1 min-w-[220px]">
                  <p className="font-extrabold">{name}</p>
                  <p className="text-sm leading-relaxed mt-0.5" style={{ color: MUTED }}>{desc}</p>
                </div>
                <p className="font-extrabold whitespace-nowrap" style={{ color: PINE }}>{price}</p>
                <div className="w-36 text-right">{alaCarteAction(action)}</div>
              </div>
            ))}
        </div>
        {starredAvail && (
          <p className="text-sm mt-4" style={{ color: MUTED }}>
            Starred spots in this city right now: <strong style={{ color: INK }}>{starredAvail.spotsLeft} of {starredAvail.spotsTotal} left.</strong>
          </p>
        )}
        <p className="text-sm leading-relaxed mt-6 max-w-3xl" style={{ color: MUTED }}>
          We guarantee the placements described here, on confirmed dates with approved creative. We do not guarantee
          clicks, leads, or customers, and anyone who does is guessing with your money.
        </p>

        {market === "decatur" && (
          <div className="mt-14 max-w-3xl">
            <h3 className="text-2xl font-extrabold mb-4">The fine print, in plain English</h3>
            <ul className="space-y-2.5 text-sm leading-relaxed" style={{ color: MUTED }}>
              {PACKAGE_TERMS.map((term) => (
                <li key={term} className="flex gap-2.5"><span className="mt-2 w-1.5 h-1.5 rounded-full shrink-0" style={{ background: PINE }} />{term}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {faqSection(PAID_FAQS)}

      <section id="get-started" className="scroll-mt-16" style={{ background: PINE_DEEP }}>
        <div className="max-w-6xl mx-auto px-6 py-16 sm:py-24 grid lg:grid-cols-2 gap-12 items-start">
          <div className="text-white">
            <Sticker rotate="-2deg" tone="light">Apply in two minutes</Sticker>
            <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.05] mt-5 mb-5">
              {isEffinghamSite ? "Tell us what you want to promote." : "Tell us your goal. We will check the calendar."}
            </h2>
            <p className="text-lg leading-relaxed text-green-200 mb-8 max-w-lg">
              {isEffinghamSite
                ? "Pick a campaign or a partnership, start with your email, and Chad replies personally. Already listed? You get your portal link instead of a form."
                : "No payment now. Chad checks the placement calendar and your category first, then replies by email. Already listed? You get your portal link instead of a form."}
            </p>
            <div className="space-y-3 text-base">
              <p>Nothing is charged when you apply.</p>
              <p>We never sell a spot we do not have.</p>
              <p>
                Rather start free?{" "}
                <Link href="/free-listing" className="font-bold underline underline-offset-2" style={{ color: "#86efac" }}>Get your free listing</Link>
              </p>
            </div>
          </div>
          {leadCard}
        </div>
        {footer}
      </section>

      <div className="fixed bottom-0 inset-x-0 z-40 lg:hidden px-4 pb-4 pt-2" style={{ background: "linear-gradient(to top, rgba(242,246,241,0.97) 70%, transparent)" }}>
        <div className="flex gap-3">
          <button onClick={() => scrollToId(market === "decatur" ? "get-started" : "sponsorships")} className="flex-1 py-3.5 rounded-xl text-white font-bold text-sm shadow-lg" style={{ background: PINE_DARK }}>
            {market === "decatur" ? "Apply for a package" : "See your options"}
          </button>
          <Link href="/free-listing" className="flex-1 py-3.5 rounded-xl font-bold text-sm text-center border bg-white shadow-lg" style={{ borderColor: BORDER }}>
            Free listing
          </Link>
        </div>
      </div>
    </div>
  );
}
