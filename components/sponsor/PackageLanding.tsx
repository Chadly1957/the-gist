"use client";

import { useState } from "react";
import Link from "@/components/workspace/WorkspaceLink";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { workspaceFetch } from "@/lib/workspace-client";
import { PACKAGES, PACKAGE_TERMS, packageByKey, type PackageKey } from "@/lib/packages";
import type { AudienceCounts } from "@/lib/audience-counts";

// One landing page per Decatur package (/sponsor/local-visibility,
// /sponsor/customer-action, /sponsor/presenting-partner). Same design
// language as /sponsor: pale green page, white cards, green-700/900,
// sticker badges, marker highlights, polaroid photos, stats as plain
// sentences, live Decatur count only. Packages are Decatur only, so
// the Effingham domain gets the launching-in-Decatur-first state with
// no Decatur package prices, deliverables, or application form.
// Application posts to the existing package-application endpoint with
// this package preselected. Nothing is charged on apply.

const PINE = "#15803d";
const PINE_DARK = "#14532d";
const MINT = "#dcfce7";
const CREAM = "#f2f6f1";
const INK = "#111827";
const MUTED = "#6b7280";
const BORDER = "#e7eee6";
const MINT_BG = "#f0fdf4";
const FALLBACK_DECATUR = 1000;
const FALLBACK_EFFINGHAM = 400;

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

interface PackagePageCopy {
  quote: string;
  headline: React.ReactNode;
  intro: string;
  sticker: string;
  photo: string;
  photoAlt: string;
  photoCaption: string;
  gets: string[];
  notIncluded: string;
  sampleNote: string;
  faqs: { q: string; a: string }[];
}

const COPY: Record<PackageKey, PackagePageCopy> = {
  local_visibility: {
    quote: "I want people to remember we exist.",
    headline: <>Stay <Highlight>recognizable</Highlight>. Stay easy to find.</>,
    intro:
      "Local Visibility is the steady drumbeat. Your Community Partner listing spotlighted on its own in the newsletter each week, a premium spot in the directory, and a welcome offer for new subscribers. No big campaign to run. Just your name, showing up where Decatur starts its day.",
    sticker: "The steady one",
    photo: "/partner/lake-decatur.jpg",
    photoAlt: "The Gist Decatur daily news graphic over Lake Decatur",
    photoCaption: "Decatur mornings start with The Gist. This plan keeps your name in that routine.",
    gets: [
      "Your Community Partner listing spotlighted on its own in the newsletter, 4 times a month, with your message (up to 30 words) and one tracked link",
      "A Premium Directory spot in the featured group at the top of the directory, above the standard listings",
      "Your free business listing, kept and current, with your own directory page and event submissions",
      "Bonus: a Welcome Offer Wall listing when you have a suitable offer, shown to new subscribers after signup, not to the whole list",
      "We lightly edit and format one message you supply, with one message update each month",
      "A plain report each month: the dates you ran and the recorded clicks on your link",
    ],
    notIncluded:
      "This plan has no featured ads and no Starred spot, and it does not include a monthly strategy call. It is built to keep you familiar, not to push one big offer. If you want that push, Customer Action is the next step up.",
    sampleNote:
      "Your solo spotlight runs on its own in the issue, not buried in a shared block. One business, one message, one tracked link.",
    faqs: [
      {
        q: "What exactly is the solo spotlight?",
        a: "It is your Community Partner listing spotlighted on its own in the newsletter, with your message of up to 30 words and one tracked link. Local Visibility runs it 4 times a month. At most one solo spotlight runs per issue, so yours is never sharing the moment with another one.",
      },
      {
        q: "What do I need to supply?",
        a: "One short message, your destination link, and your listing details. We lightly edit and format the message, and you get one message update each month if your offer or hours change. Assets are due three business days before your first placement.",
      },
      {
        q: "Is the Welcome Offer Wall counted in the 4 appearances?",
        a: "No. The offer wall listing is a bonus when you have a suitable offer. It is shown to new subscribers right after they sign up, not sent to the whole list, and it never replaces one of your 4 solo spotlights.",
      },
      {
        q: "Will this bring me customers?",
        a: "We guarantee the placements: 4 solo spotlights a month on confirmed dates, your Premium Directory spot, and a report of delivery dates and recorded clicks. We do not guarantee clicks, leads, or sales, and anyone who does is guessing with your money.",
      },
      {
        q: "Can I move up later?",
        a: "Yes. Plenty of businesses start here to stay familiar, then move to Customer Action when they have an offer worth pushing. Tell us on the application or by email and we will sort out timing before your next renewal.",
      },
    ],
  },
  customer_action: {
    quote: "I want people to book, buy, or stop in.",
    headline: <>Give locals a reason to <Highlight>choose you</Highlight> this month.</>,
    intro:
      "Customer Action is where most businesses should start. We help you shape one clear offer, put it in front of Decatur readers all month in two different spots, and track the response with a link or code we agree on up front. One goal, handled.",
    sticker: "Start here",
    photo: "/partner/dinner-club.jpg",
    photoAlt: "Neighbors at the first Gist Dinner Club in Decatur",
    photoCaption: "The first Gist Dinner Club, December 2026. Real neighbors, the same folks reading every morning.",
    gets: [
      "4 featured ads a month, right after the morning hello and before the news, up to 70 words with one image or logo and one call to action, labeled as advertising",
      "Your Community Partner listing spotlighted on its own in the newsletter, 4 times a month, always on different dates from your featured ads",
      "A Premium Directory spot in the featured group at the top of the directory, plus your free business listing kept current",
      "Bonus: a Welcome Offer Wall listing when you have a suitable offer, shown to new subscribers after signup, not to the whole list",
      "One campaign developed with you, in two message variations, with one campaign refresh each month",
      "Reporting you can actually use: delivery dates, recorded clicks, and agreed action tracking with one tracked link and/or one redemption code",
    ],
    notIncluded:
      "This plan does not include a Starred spot in every issue, a custom website or funnel, photography, or unlimited revisions. We use your existing booking, purchase, or inquiry page when it works, and each variation gets one approval round.",
    sampleNote:
      "Your featured ad sits right after the intro, before the news, and only one runs per issue. Your solo spotlight lands on a different date, so readers see you twice in two different ways.",
    faqs: [
      {
        q: "What counts as an action, and how do we track it?",
        a: "Whatever fits your goal: a booking, a purchase, a call page visit, a redeemed code at the register. At setup we agree on one objective, one main offer, one destination, and one tracked link and/or redemption code, then report delivery, recorded clicks, and the agreed actions each month.",
      },
      {
        q: "How do the two message variations work?",
        a: "We develop one campaign with two versions of the message, so the same offer can speak to readers in two ways across the month. You approve each variation once, and you get one campaign refresh a month to swap the offer or copy in the same format.",
      },
      {
        q: "When do my 8 appearances run?",
        a: "Spread across the calendar month on 8 separate dates: 4 featured ads and 4 solo spotlights, never both on the same date, and at most one featured ad and one solo spotlight per issue. We confirm your dates before you pay, and unused placements do not roll over.",
      },
      {
        q: "Do you guarantee bookings or sales?",
        a: "No. We guarantee the agreed placements and correct or credit any placement we miss. The tracking tells you honestly what readers did. It does not promise a number of customers, and be careful with anyone who promises that.",
      },
      {
        q: "Why is this the recommended starting point?",
        a: "Because it is built around one clear goal with enough appearances to learn what works: featured ads to make the offer, solo spotlights to stay familiar, and tracking to see the response. If you only need to stay recognizable, Local Visibility costs less. If you want to be in every issue, look at Presenting Partner.",
      },
    ],
  },
  presenting_partner: {
    quote: "I want to be part of the morning routine.",
    headline: <>Become part of Decatur&apos;s <Highlight>morning routine</Highlight>.</>,
    intro:
      "Presenting Partner is the top spot, and there are only two of them. Regular featured promotions, your listing spotlighted on its own, a Starred spot in every single issue, and a protected category within the Presenting Partner program. This is the plan for businesses that want Decatur to think of them first.",
    sticker: "Two positions",
    photo: "/partner/dinner-club.jpg",
    photoAlt: "Neighbors at the first Gist Dinner Club in Decatur",
    photoCaption: "The first Gist Dinner Club, December 2026. Presenting Partners show up where the community gathers, in print and in person.",
    gets: [
      "8 featured ads a month, right after the morning hello and before the news, up to 70 words each with one image or logo and one call to action, labeled as advertising",
      "Your Community Partner listing spotlighted on its own in the newsletter, 4 times a month, always on different dates from your featured ads",
      "A Starred Community Partners spot in the Community Partners block in every issue, one of only five Starred spots in Decatur",
      "A Premium Directory spot in the featured group at the top of the directory, plus your free business listing kept current",
      "Bonus: a Welcome Offer Wall listing when you have a suitable offer, shown to new subscribers after signup, not to the whole list",
      "Up to two campaigns, with two message variations each, and two campaign refreshes each month",
      "Reporting with agreed action tracking, plus a 20 minute review with Chad every month to plan what is next",
      "Category exclusivity within the Presenting Partner program, with only two Presenting Partner positions to start",
    ],
    notIncluded:
      "Category exclusivity covers the Presenting Partner program only. Competitors can still buy other advertising, and paid placement never buys news coverage or endorsement. Dinner Club sponsorship, postcard ads, and long-form sponsored articles are separate products, not part of this package.",
    sampleNote:
      "All three spots work together: featured ads make the offer, the solo spotlight keeps your listing front and center, and your Starred spot is there in every issue, even on the days between campaigns.",
    faqs: [
      {
        q: "What does category exclusivity actually cover?",
        a: "Within the Presenting Partner program, your category is yours: we will not sell the other Presenting Partner position to a direct competitor in your category. It does not block competitors from buying ordinary advertising, and it never buys news coverage. We define your category narrowly, in writing, before you pay.",
      },
      {
        q: "How many Presenting Partners are there?",
        a: "Two positions to start. That cap is real, because the plan uses 8 featured ads, 4 solo spotlights, and one of the five Starred Community Partners spots in Decatur. If both positions are taken, we will tell you plainly and talk about what else fits.",
      },
      {
        q: "What happens in the monthly review?",
        a: "Twenty minutes with Chad to look at what ran, the recorded clicks and agreed actions, and what to promote next. It is where the two campaigns and two monthly refreshes get planned, so the plan keeps moving instead of running on autopilot.",
      },
      {
        q: "When do my appearances run?",
        a: "Your 8 featured ads and 4 solo spotlights spread across the calendar month on separate dates, at most one featured ad and one solo spotlight per issue. Your Starred spot runs in every issue on top of that. We confirm dates and category before accepting payment.",
      },
      {
        q: "Do you guarantee leads or return on investment?",
        a: "No. We guarantee the agreed placements and correct or credit any placement we miss, and we report delivery, recorded clicks, and agreed actions honestly. No package guarantees clicks, leads, customers, or return on investment.",
      },
    ],
  },
};

const GOAL_LINES: Record<PackageKey, string> = {
  local_visibility: "I want people to remember we exist.",
  customer_action: "I want people to book, buy, or stop in.",
  presenting_partner: "I want to be part of the morning routine.",
};

export default function PackageLanding({
  packageKey,
  audienceCounts = null,
}: {
  packageKey: PackageKey;
  audienceCounts?: AudienceCounts | null;
}) {
  const { workspace } = useWorkspace();
  const pkg = packageByKey(packageKey) ?? PACKAGES[1];
  const copy = COPY[pkg.key];
  const isEffinghamSite = workspace.slug === "effingham";
  const countsExact = audienceCounts !== null;
  const decaturCount = audienceCounts?.decatur ?? FALLBACK_DECATUR;
  const effinghamCount = audienceCounts?.effingham ?? FALLBACK_EFFINGHAM;
  const decaturCountText = countsExact ? decaturCount.toLocaleString() : `${decaturCount.toLocaleString()}+`;
  const effinghamCountText = countsExact ? effinghamCount.toLocaleString() : `${effinghamCount.toLocaleString()}+`;
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  // Application form. Same email-first gate and endpoint as /sponsor:
  // a returning business gets its portal link instead of a duplicate
  // form, and this package starts preselected.
  const [selectedPackage, setSelectedPackage] = useState<string>(pkg.key);
  const [lead, setLead] = useState({
    businessName: "",
    contactName: "",
    email: "",
    category: "",
    offer: "",
    desiredStart: "",
    assetsReady: false,
    goal: "",
  });
  const [leadBusy, setLeadBusy] = useState(false);
  const [leadError, setLeadError] = useState("");
  const [leadDone, setLeadDone] = useState(false);
  const [gate, setGate] = useState<"email" | "found" | "new">("email");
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
        setLead((l) => ({ ...l, email: gateEmail }));
        setGate("new");
      }
    } catch (err) {
      setGateError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setGateBusy(false);
    }
  }

  async function submitLead(e: React.FormEvent) {
    e.preventDefault();
    setLeadBusy(true);
    setLeadError("");
    try {
      const res = await workspaceFetch("/api/sponsor/package-application", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ packageKey: selectedPackage, ...lead }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Something went wrong.");
      setLeadDone(true);
    } catch (err) {
      setLeadError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setLeadBusy(false);
    }
  }

  function scrollToId(id: string) {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const inputCls =
    "w-full px-4 py-3.5 border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent placeholder:text-gray-400 bg-white";
  const inputStyle = { borderColor: BORDER, color: INK } as const;

  const footer = (
    <div className="border-t" style={{ borderColor: "rgba(255,255,255,0.14)" }}>
      <div className="max-w-6xl mx-auto px-6 py-6 flex flex-wrap items-center justify-between gap-4">
        <p className="text-white font-extrabold text-lg">
          The Gist{" "}
          <span className="block text-xs font-normal text-green-200/70">
            Local news, events and businesses in {workspace.area}.
          </span>
        </p>
        <div className="flex flex-wrap gap-5 text-sm text-green-200">
          <Link href="/free-listing" className="hover:underline">Free listing</Link>
          <Link href="/sponsor" className="hover:underline">Paid packages</Link>
          <Link href="/partners" className="hover:underline">Directory</Link>
        </div>
        <p className="text-xs text-green-200/60">© 2026 The Gist.</p>
      </div>
    </div>
  );

  // Effingham-safe state: packages launch in Decatur first, Effingham
  // pricing stays separate, and no Decatur package price, deliverable
  // list, or application form renders on the Effingham domain.
  if (isEffinghamSite) {
    return (
      <div style={{ background: CREAM, color: INK }} className="font-sans">
        <div className="text-center px-4 py-2.5 text-[13px]" style={{ background: PINE_DARK, color: "#f0fdf4" }}>
          Just want the free listing?{" "}
          <Link href="/free-listing" className="font-bold underline underline-offset-2" style={{ color: "#86efac" }}>
            Get listed for free
          </Link>
        </div>
        <section className="max-w-6xl mx-auto px-6 pt-12 sm:pt-20 pb-16">
          <div className="max-w-3xl">
            <Sticker rotate="-2deg">For Effingham businesses</Sticker>
            <h1 className="text-4xl sm:text-6xl font-extrabold tracking-tight leading-[1.02] mt-6 mb-6">
              Packages start in Decatur. <Highlight>Effingham, you are up next.</Highlight>
            </h1>
            <p className="text-lg leading-relaxed mb-8" style={{ color: MUTED }}>
              Monthly advertising packages are launching in Decatur first, priced for the Decatur audience,
              with Effingham pricing kept separate. They are not open in Effingham yet, and we would rather
              say that plainly than sell you a Decatur plan at a Decatur price.
            </p>
            <div className="space-y-3 text-base leading-relaxed mb-10">
              <p><strong>{effinghamCountText} Effingham neighbors</strong> subscribe to The Gist.</p>
              <p>About <strong>36 out of every 100</strong> open a typical issue. That is a habit, not a scroll-by.</p>
              <p>Until packages open here, Effingham businesses can start free and grab guaranteed spots priced for Effingham.</p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Link href="/free-listing" className="px-6 py-3.5 rounded-xl text-white font-bold text-sm inline-flex items-center gap-2 hover:opacity-90" style={{ background: PINE_DARK }}>
                Start with the free listing <Arrow />
              </Link>
              <Link href="/sponsor" className="px-5 py-3.5 rounded-xl font-bold text-sm border bg-white hover:opacity-80" style={{ borderColor: BORDER }}>
                See Effingham options
              </Link>
            </div>
          </div>
        </section>
        <section style={{ background: PINE_DARK }}>
          <div className="max-w-6xl mx-auto px-6 py-14">
            <p className="text-white text-2xl sm:text-3xl font-extrabold leading-snug max-w-2xl">
              Want Effingham packages when they open? Start free today, and you will be first to know.
            </p>
          </div>
          {footer}
        </section>
      </div>
    );
  }

  const others = PACKAGES.filter((p) => p.key !== pkg.key);
  const showFeatured = pkg.featuredPerMonth > 0;
  const showStarred = pkg.starred;
  // Short plain terms: the shared package terms that matter on a
  // single-package page, plus the exclusivity term for Presenting.
  const terms = [
    PACKAGE_TERMS[0],
    PACKAGE_TERMS[1],
    PACKAGE_TERMS[2],
    PACKAGE_TERMS[3],
    PACKAGE_TERMS[4],
    PACKAGE_TERMS[6],
    ...(pkg.key === "presenting_partner" ? [PACKAGE_TERMS[7]] : []),
    ...(pkg.key === "customer_action" ? [PACKAGE_TERMS[5]] : []),
  ];

  const applicationCard = (
    <div className="rounded-3xl bg-white p-6 sm:p-8 shadow-xl shadow-gray-900/10">
      {leadDone ? (
        <div className="text-center py-8">
          <div className="w-12 h-12 rounded-full mx-auto mb-4 flex items-center justify-center" style={{ background: MINT_BG, color: PINE }}>
            <Check className="w-6 h-6" />
          </div>
          <h3 className="text-xl font-extrabold mb-2">Thanks, we will be in touch.</h3>
          <p className="text-sm leading-relaxed" style={{ color: MUTED }}>
            Your application is in. Chad checks the placement calendar and category first, then replies by
            email. Nothing has been charged.
          </p>
          <Link href="/partners" className="inline-block mt-5 px-4 py-2.5 rounded-xl text-white font-semibold text-sm" style={{ background: PINE_DARK }}>
            Browse the Business Directory
          </Link>
        </div>
      ) : (
        <>
          <h3 className="text-lg font-extrabold mb-1">Apply for {pkg.name}</h3>
          <p className="text-[13px] mb-4" style={{ color: MUTED }}>
            Start with your email. Already listed? You will get your portal link instead of a form.
          </p>
          {gate === "email" ? (
            <form onSubmit={submitGate} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold mb-1" style={{ color: MUTED }}>Email address *</label>
                <input required type="email" placeholder="name@business.com" value={gateEmail} onChange={(e) => setGateEmail(e.target.value)} className={inputCls} style={inputStyle} />
              </div>
              <p className="text-xs leading-relaxed" style={{ color: MUTED }}>
                Already listed with us? We will send your sponsor portal link instead of asking for everything again.
              </p>
              {gateError && <p className="text-sm text-red-600">{gateError}</p>}
              <button type="submit" disabled={gateBusy} className="w-full py-3.5 rounded-xl text-white font-semibold text-sm disabled:opacity-50 hover:opacity-90" style={{ background: PINE }}>
                {gateBusy ? "Checking…" : "Continue"}
              </button>
            </form>
          ) : gate === "found" ? (
            <div className="text-center py-6">
              <h4 className="text-base font-extrabold mb-2">
                Welcome back{gateBusinesses.length ? `, ${gateBusinesses[0]}` : ""}!
              </h4>
              <p className="text-sm leading-relaxed mb-5" style={{ color: MUTED }}>
                {gateEmailed ? (
                  <>Your sponsor portal link is on its way to <strong style={{ color: INK }}>{gateEmail}</strong>. Your listing and details are saved there.</>
                ) : (
                  <>We found your business, but the portal email did not go through. Email chad@thegistdecatur.com and we will send your link by hand.</>
                )}
              </p>
              <div className="flex flex-wrap justify-center gap-4">
                <button onClick={() => { setLead((l) => ({ ...l, email: gateEmail })); setGate("new"); }} className="text-sm font-semibold hover:underline" style={{ color: PINE_DARK }}>
                  Still send this application
                </button>
                <button onClick={() => { setGate("email"); setGateEmail(""); }} className="text-sm font-semibold hover:underline" style={{ color: MUTED }}>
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
              <div>
                <label className="block text-xs font-semibold mb-1" style={{ color: MUTED }}>Email address *</label>
                <input required type="email" placeholder="name@business.com" value={lead.email} onChange={(e) => setLead({ ...lead, email: e.target.value })} className={inputCls} style={inputStyle} />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1" style={{ color: MUTED }}>Package</label>
                <select value={selectedPackage} onChange={(e) => setSelectedPackage(e.target.value)} className={inputCls} style={inputStyle}>
                  {PACKAGES.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.name}, ${p.priceCents / 100}/month, Decatur
                    </option>
                  ))}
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
              <div>
                <label className="block text-xs font-semibold mb-1" style={{ color: MUTED }}>
                  Anything else we should know? <span className="font-normal">(optional)</span>
                </label>
                <textarea rows={2} placeholder="Your goal, your timing, your questions." value={lead.goal} onChange={(e) => setLead({ ...lead, goal: e.target.value })} className={`${inputCls} resize-none`} style={inputStyle} />
              </div>
              <label className="flex items-start gap-2.5 rounded-xl p-1 cursor-pointer">
                <input type="checkbox" checked={lead.assetsReady} onChange={(e) => setLead({ ...lead, assetsReady: e.target.checked })} className="mt-0.5 h-4 w-4" style={{ accentColor: PINE }} />
                <span className="text-sm" style={{ color: INK }}>My logo, image, and destination link are ready to send</span>
              </label>
              <p className="text-xs leading-relaxed" style={{ color: MUTED }}>
                Packages are Decatur only and start by application. We check the placement calendar and
                category before accepting payment. Paid in advance per calendar month; cancel before renewal.
              </p>
              {leadError && <p className="text-sm text-red-600">{leadError}</p>}
              <button type="submit" disabled={leadBusy} className="w-full py-3.5 rounded-xl text-white font-semibold text-sm disabled:opacity-50 hover:opacity-90 inline-flex items-center justify-center gap-2" style={{ background: PINE }}>
                {leadBusy ? "One moment…" : <>Send my application <Arrow /></>}
              </button>
            </form>
          )}
        </>
      )}
    </div>
  );

  return (
    <div style={{ background: CREAM, color: INK }} className="font-sans pb-24 lg:pb-0">
      <div className="text-center px-4 py-2.5 text-[13px]" style={{ background: PINE_DARK, color: "#f0fdf4" }}>
        Just want the free listing?{" "}
        <Link href="/free-listing" className="font-bold underline underline-offset-2" style={{ color: "#86efac" }}>
          Get listed for free
        </Link>
      </div>

      <section className="max-w-6xl mx-auto px-6 pt-12 sm:pt-20 pb-16">
        <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-12 items-center">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <Sticker rotate="-2deg" tone={pkg.recommended ? "amber" : "green"}>{copy.sticker}</Sticker>
              <span className="text-sm font-bold" style={{ color: PINE }}>{pkg.name}, for Decatur businesses</span>
            </div>
            <p className="text-lg font-bold leading-snug mt-6" style={{ color: PINE }}>&ldquo;{copy.quote}&rdquo;</p>
            <h1 className="text-4xl sm:text-6xl font-extrabold tracking-tight leading-[1.02] mt-3 mb-6">
              {copy.headline}
            </h1>
            <p className="text-lg leading-relaxed mb-8 max-w-xl" style={{ color: MUTED }}>{copy.intro}</p>
            <p className="mb-8">
              <span className="text-5xl sm:text-6xl font-extrabold tracking-tight">${pkg.priceCents / 100}</span>{" "}
              <span style={{ color: MUTED }}>/ month, Decatur only. Apply first, pay after we confirm your dates.</span>
            </p>
            <div className="flex flex-wrap items-center gap-3 mb-10">
              <button onClick={() => scrollToId("apply")} className="px-6 py-3.5 rounded-xl text-white font-bold text-sm inline-flex items-center gap-2 hover:opacity-90" style={{ background: PINE_DARK }}>
                Apply for {pkg.name} <Arrow />
              </button>
              <Link href="/sponsor" className="px-5 py-3.5 rounded-xl font-bold text-sm border bg-white hover:opacity-80" style={{ borderColor: BORDER }}>
                Compare all three packages
              </Link>
            </div>
            <div className="space-y-3 text-base leading-relaxed max-w-xl">
              <p><strong>{decaturCountText} Decatur neighbors</strong> subscribe to The Gist.</p>
              <p>About <strong>36 out of every 100</strong> open a typical issue. That is a habit, not a scroll-by.</p>
              <p>It lands <strong>every day at 10 AM</strong>, weekends included, so your name keeps showing up.</p>
            </div>
          </div>
          <div className="relative">
            <figure style={{ transform: "rotate(-1.5deg)" }}>
              <div className="bg-white p-3 pb-4 rounded-2xl shadow-xl shadow-gray-900/10 border" style={{ borderColor: BORDER }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={copy.photo} alt={copy.photoAlt} className="w-full rounded-xl object-cover" />
                <figcaption className="text-sm pt-3 px-1" style={{ color: MUTED }}>{copy.photoCaption}</figcaption>
              </div>
            </figure>
            <div className="absolute -top-3 -left-2">
              <Sticker rotate="-5deg" tone="amber">{decaturCountText} local readers</Sticker>
            </div>
          </div>
        </div>
      </section>

      <section className="max-w-6xl mx-auto px-6 py-16 sm:py-24">
        <div className="grid lg:grid-cols-2 gap-12 items-start">
          <div>
            <Sticker rotate="-1.5deg">What you get</Sticker>
            <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.05] mt-5 mb-8">
              Exactly this.<br />Nothing vague.
            </h2>
            <ul className="space-y-4 text-base leading-relaxed">
              {copy.gets.map((item) => (
                <li key={item} className="flex gap-3">
                  <span style={{ color: PINE }} className="mt-1 shrink-0"><Check className="w-5 h-5" /></span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
            <p className="mt-8 rounded-2xl bg-white border p-5 text-sm leading-relaxed" style={{ borderColor: BORDER, color: MUTED }}>
              <strong style={{ color: INK }}>What is not in this plan: </strong>
              {copy.notIncluded}
            </p>
          </div>

          <div className="relative max-w-xl mx-auto w-full lg:sticky lg:top-24" style={{ transform: "rotate(0.8deg)" }}>
            <div className="absolute -top-3 -right-2 z-10"><Sticker rotate="4deg" tone="amber">Sample issue</Sticker></div>
            <div className="rounded-3xl border shadow-xl shadow-gray-900/10 overflow-hidden" style={{ borderColor: BORDER, background: "#fffdf7" }}>
              <div className="px-6 sm:px-8 pt-7 pb-5 border-b" style={{ borderColor: BORDER }}>
                <p className="text-2xl font-extrabold tracking-tight">The Gist <span style={{ color: PINE }}>Decatur</span></p>
                <p className="text-xs mt-1" style={{ color: MUTED }}>Tuesday morning. Coffee first, news second.</p>
                <p className="text-sm leading-relaxed mt-4">Good morning, Decatur. Here is what is happening around town today, plus one bakery worth your detour.</p>
              </div>
              {showFeatured && (
                <div className="px-6 sm:px-8 py-5">
                  <p className="text-[10px] font-bold tracking-[0.18em] uppercase mb-2" style={{ color: MUTED }}>Advertisement</p>
                  <div className="rounded-2xl border-2 p-5" style={{ borderColor: PINE, background: MINT_BG }}>
                    <p className="font-extrabold text-lg leading-snug mb-1">Cinnamon rolls, still warm at 7 AM</p>
                    <p className="text-sm leading-relaxed mb-3" style={{ color: MUTED }}>
                      Prairie Street Bakery bakes in-house every morning. Order ahead and skip the line.
                    </p>
                    <span className="inline-block px-4 py-2 rounded-lg text-white text-sm font-bold" style={{ background: PINE }}>Order ahead</span>
                  </div>
                  <p className="text-[11px] font-bold mt-2" style={{ color: PINE }}>
                    Featured ad, right after the intro. Yours runs {pkg.featuredPerMonth} times a month.
                  </p>
                </div>
              )}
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
                    <p className="text-sm leading-relaxed" style={{ color: MUTED }}>
                      Fresh bread and custom cakes, downtown. Day-old rack half price after 4 PM.
                    </p>
                    <span className="text-sm font-bold" style={{ color: PINE }}>See the menu</span>
                  </div>
                </div>
                <p className="text-[11px] font-bold mt-2" style={{ color: PINE }}>
                  Solo spotlight: your Community Partner listing spotlighted on its own, {pkg.compactPerMonth} times a month.
                </p>
              </div>
              {showStarred ? (
                <div className="px-6 sm:px-8 py-5 border-t" style={{ borderColor: BORDER, background: MINT_BG }}>
                  <p className="text-[10px] font-bold tracking-[0.18em] uppercase mb-3" style={{ color: MUTED }}>Community Partners</p>
                  <ul className="space-y-2 text-sm">
                    <li className="flex items-center gap-2">
                      <span style={{ color: "#b45309" }}>★</span>
                      <strong>Prairie Street Bakery and Cafe</strong>
                      <span style={{ color: MUTED }}>Starred, every issue</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <span style={{ color: "#b45309" }}>★</span>
                      <span>Your business could sit here</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <span style={{ color: MUTED }}>·</span>
                      <span style={{ color: MUTED }}>Rotating free listings</span>
                    </li>
                  </ul>
                  <p className="text-[11px] font-bold mt-3" style={{ color: PINE }}>
                    Starred Community Partners: in every issue, one of five spots.
                  </p>
                </div>
              ) : (
                <div className="px-6 sm:px-8 py-5 border-t" style={{ borderColor: BORDER, background: MINT_BG }}>
                  <p className="text-[10px] font-bold tracking-[0.18em] uppercase mb-3" style={{ color: MUTED }}>Business Directory</p>
                  <ul className="space-y-2 text-sm">
                    <li className="flex items-center gap-2">
                      <span style={{ color: PINE }}><Check className="w-4 h-4" /></span>
                      <strong>Prairie Street Bakery and Cafe</strong>
                      <span style={{ color: MUTED }}>Premium group, top of the directory</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <span style={{ color: MUTED }}>·</span>
                      <span style={{ color: MUTED }}>Standard free listings below</span>
                    </li>
                  </ul>
                  <p className="text-[11px] font-bold mt-3" style={{ color: PINE }}>
                    Premium Directory: featured group above the standard listings.
                  </p>
                </div>
              )}
            </div>
            <p className="text-sm leading-relaxed mt-5" style={{ color: MUTED }}>{copy.sampleNote}</p>
            <p className="text-xs text-center mt-3" style={{ color: MUTED }}>
              Sample only. Prairie Street Bakery is fictional, the spots are real.
            </p>
          </div>
        </div>
      </section>

      <section className="bg-white border-y" style={{ borderColor: BORDER }}>
        <div className="max-w-6xl mx-auto px-6 py-16 sm:py-24">
          <Sticker rotate="1.5deg">How it works</Sticker>
          <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.05] mt-5 mb-12 max-w-2xl">
            Apply first. Pay only after we confirm.
          </h2>
          <div className="grid md:grid-cols-3 gap-10">
            {[
              ["1", "Tell us your goal", "Apply in two minutes below. No payment now, and no self-serve checkout guessing at dates."],
              ["2", "We check the calendar", "Chad checks the placement calendar and your category, then replies by email with your dates. We never sell a spot we do not have."],
              ["3", "You show up, we report", "Your placements run on the confirmed dates, and you get delivery dates and recorded clicks in a plain monthly report."],
            ].map(([num, title, body]) => (
              <div key={num}>
                <p className="text-6xl font-extrabold mb-3" style={{ color: PINE }}>{num}</p>
                <h3 className="text-xl font-extrabold mb-2">{title}</h3>
                <p className="leading-relaxed" style={{ color: MUTED }}>{body}</p>
              </div>
            ))}
          </div>
          <div className="mt-14 max-w-3xl">
            <h3 className="text-2xl font-extrabold mb-4">The fine print, in plain English</h3>
            <ul className="space-y-2.5 text-sm leading-relaxed" style={{ color: MUTED }}>
              {terms.map((term) => (
                <li key={term} className="flex gap-2.5">
                  <span className="mt-2 w-1.5 h-1.5 rounded-full shrink-0" style={{ background: PINE }} />
                  {term}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section className="max-w-6xl mx-auto px-6 py-16 sm:py-24">
        <Sticker rotate="-1.5deg">Not sure this is the one?</Sticker>
        <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.05] mt-5 mb-10">
          The other two goals, side by side.
        </h2>
        <div className="grid md:grid-cols-2 gap-6">
          {others.map((p) => (
            <Link
              key={p.key}
              href={`/sponsor/${p.slug}`}
              className="relative rounded-3xl border bg-white p-7 sm:p-8 block hover:shadow-lg transition-shadow"
              style={{
                borderColor: p.recommended ? PINE : BORDER,
                borderWidth: p.recommended ? 2 : 1,
                transform: p.recommended ? "rotate(-0.6deg)" : undefined,
              }}
            >
              {p.badge && (
                <div className="absolute -top-3 left-6">
                  <Sticker rotate="-3deg" tone={p.recommended ? "amber" : "green"}>
                    {p.recommended ? "Start here" : p.badge}
                  </Sticker>
                </div>
              )}
              <p className="text-base font-bold leading-snug mt-2 mb-3" style={{ color: PINE }}>
                &ldquo;{GOAL_LINES[p.key]}&rdquo;
              </p>
              <p className="text-2xl font-extrabold mb-1">{p.name}</p>
              <p className="mb-4">
                <span className="text-4xl font-extrabold tracking-tight">${p.priceCents / 100}</span>{" "}
                <span style={{ color: MUTED }}>/ month</span>
              </p>
              <p className="text-sm leading-relaxed mb-5" style={{ color: MUTED }}>{p.goal}</p>
              <span className="inline-flex items-center gap-2 font-bold text-sm" style={{ color: PINE_DARK }}>
                See how {p.name} works <Arrow />
              </span>
            </Link>
          ))}
        </div>
        <p className="text-base leading-relaxed mt-10 max-w-3xl" style={{ color: MUTED }}>
          Not ready for a package at all?{" "}
          <Link href="/free-listing" className="font-bold underline underline-offset-2" style={{ color: PINE }}>
            Start with the free listing
          </Link>
          . Every package keeps it anyway, so nothing you build there goes to waste.
        </p>
      </section>

      <section style={{ background: MINT_BG }}>
        <div className="max-w-6xl mx-auto px-6 py-16 sm:py-24 grid lg:grid-cols-[1fr_1.4fr] gap-10">
          <div>
            <Sticker rotate="-2deg">Straight answers</Sticker>
            <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.05] mt-5 mb-4">
              Good questions.<br />Plain answers.
            </h2>
            <p className="leading-relaxed" style={{ color: MUTED }}>
              No fine print games. If you are still unsure, ask a human.
            </p>
            <p className="mt-5 text-sm" style={{ color: MUTED }}>
              <Link href="/book" className="font-bold underline underline-offset-2 hover:opacity-80" style={{ color: PINE }}>
                Book a 30-minute call with Chad
              </Link>
            </p>
          </div>
          <div className="space-y-3">
            {copy.faqs.map((f, i) => (
              <div key={f.q} className="rounded-2xl bg-white border overflow-hidden" style={{ borderColor: BORDER }}>
                <button
                  onClick={() => setOpenFaq(openFaq === i ? null : i)}
                  className="w-full flex items-center justify-between gap-4 text-left px-5 py-4 font-bold text-sm sm:text-base"
                >
                  {f.q}
                  <span className="text-xl leading-none shrink-0" style={{ color: PINE }}>{openFaq === i ? "-" : "+"}</span>
                </button>
                {openFaq === i && (
                  <p className="px-5 pb-5 text-sm leading-relaxed" style={{ color: MUTED }}>{f.a}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="apply" className="scroll-mt-16" style={{ background: PINE_DARK }}>
        <div className="max-w-6xl mx-auto px-6 py-16 sm:py-24 grid lg:grid-cols-2 gap-12 items-start">
          <div className="text-white">
            <Sticker rotate="-2deg" tone="light">Apply in two minutes</Sticker>
            <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.05] mt-5 mb-5">
              Tell us your goal. We will check the calendar.
            </h2>
            <p className="text-lg leading-relaxed text-green-200 mb-8 max-w-lg">
              {pkg.name} is preselected below. No payment now. Chad checks the placement calendar and
              your category first, then replies by email.
            </p>
            <div className="space-y-3 text-base">
              <p>Nothing is charged when you apply.</p>
              <p>We never sell a spot we do not have.</p>
              <p>
                Rather start free?{" "}
                <Link href="/free-listing" className="font-bold underline underline-offset-2" style={{ color: "#86efac" }}>
                  Get your free listing
                </Link>
              </p>
            </div>
          </div>
          {applicationCard}
        </div>
        {footer}
      </section>

      <div className="fixed bottom-0 inset-x-0 z-40 lg:hidden px-4 pb-4 pt-2" style={{ background: "linear-gradient(to top, rgba(242,246,241,0.97) 70%, transparent)" }}>
        <div className="flex gap-3">
          <button onClick={() => scrollToId("apply")} className="flex-1 py-3.5 rounded-xl text-white font-bold text-sm shadow-lg" style={{ background: PINE_DARK }}>
            Apply for {pkg.name}
          </button>
          <Link href="/free-listing" className="flex-1 py-3.5 rounded-xl font-bold text-sm text-center border bg-white shadow-lg" style={{ borderColor: BORDER }}>
            Free listing
          </Link>
        </div>
      </div>
    </div>
  );
}
