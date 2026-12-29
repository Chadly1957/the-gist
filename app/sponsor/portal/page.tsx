"use client";
import { WorkspaceAnchor } from "@/components/workspace/WorkspaceLink";

import { workspaceFetch } from "@/lib/workspace-client";

import { useEffect, useState, useRef, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Logo from "@/components/Logo";
import SponsorPreview from "@/components/SponsorPreview";
import UrlInput from "@/components/UrlInput";
import WeekBookingFlow, { WeekTier, WeekBookingPrefill } from "@/components/sponsor/WeekBookingFlow";
import BoardBoostPrompt from "@/components/BoardBoostPrompt";
import PortalPackage, { PortalPackageState } from "@/components/sponsor/PortalPackage";
import SiteHeader from "@/components/SiteHeader";
import { PARTNER_CATEGORIES } from "@/lib/partner-categories";
import { DIRECTORY_BADGES } from "@/lib/directory-profile";

interface Spotlight {
  id: string;
  businessName: string;
  logoUrl: string | null;
  description: string;
  ctaLabel: string;
  ctaUrl: string;
  category: string | null;
  status: string;
  createdAt: string;
}

interface StarredSubscription {
  id: string;
  spotlightId: string;
  businessName: string;
  status: string;
  startedAt: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  monthlyAmountCents?: number;
}

interface StarredAvailability {
  spotsTotal: number;
  spotsTaken: number;
  spotsLeft: number;
}

interface PremiumSubscription {
  id: string;
  spotlightId: string;
  businessName: string;
  status: string;
  startedAt: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  monthlyAmountCents?: number;
}

interface Booking {
  id: string;
  type: string;
  date: string;
  status: string;
  isPaid: boolean;
  headline: string;
  body: string;
  ctaUrl: string;
  imageUrl: string | null;
  presentingBlurb: string | null;
}

interface WeekBookingStats {
  sends: number;
  opens: number;
  clicks: number;
}

interface WeekBooking {
  id: string;
  tier: WeekTier;
  weekStart: string;
  weekLabel: string;
  status: string;
  amountCents: number;
  paidAt: string | null;
  businessName: string;
  logoUrl: string;
  website: string | null;
  aboutText: string;
  chadWritesCopy: boolean;
  finalAdCopy: string | null;
  creativeLocked: boolean;
  stats: WeekBookingStats;
}

interface Payment {
  id: string;
  paidAt: string;
  weekLabel: string;
  tierLabel: string;
  amountCents: number;
  receiptUrl: string | null;
}

interface PortalCoupon {
  id: string;
  businessName: string;
  title: string;
  description: string;
  terms: string;
  maxRedemptions: number | null;
  refreshInterval: string | null;
  active: boolean;
  createdAt: string;
}

interface Profile {
  id: string;
  businessName: string;
  contactName: string;
  email: string;
  website: string | null;
  logoUrl: string | null;
  description: string | null;
  category: string | null;
  slug: string | null;
  coverUrl: string | null;
  gallery: string | null;
  aboutLong: string | null;
  offerings: string | null;
  hours: string | null;
  address: string | null;
  publicPhone: string | null;
  personalCell: string | null;
  textingOptInAt: string | null;
  facebookUrl: string | null;
  instagramUrl: string | null;
  badges: string | null;
  currentOffer: string | null;
  spotlights: Spotlight[];
  bookings: Booking[];
}

interface Analytics {
  spotlightClicks: number;
  spotlightImpressions: number;
  adClicks: number;
  adImpressions: number;
  bookingClicks: Record<string, number>;
  bookingImpressions: Record<string, number>;
  bookingGameStats: Record<string, { wordyImpressions: number; wordyClicks: number; matchImpressions: number; matchClicks: number }>;
}

type View = "overview" | "spotlight" | "booking" | "profile" | "event" | "billing" | "editWeek" | "coupons" | "deals";

const STATUS_LABELS: Record<string, { label: string; color: string }> = {
  pending: { label: "Pending Review", color: "bg-yellow-50 text-yellow-700" },
  approved: { label: "Approved", color: "bg-green-50 text-green-700" },
  expired: { label: "Expired", color: "bg-gray-100 text-gray-500" },
  pending_review: { label: "Pending Review", color: "bg-yellow-50 text-yellow-700" },
  pending_payment: { label: "Awaiting Payment", color: "bg-orange-50 text-orange-700" },
  rejected: { label: "Not Approved", color: "bg-red-50 text-red-600" },
  completed: { label: "Completed", color: "bg-gray-100 text-gray-500" },
  paid: { label: "Paid", color: "bg-green-50 text-green-700" },
};

function StatusBadge({ status }: { status: string }) {
  const s = STATUS_LABELS[status] || { label: status, color: "bg-gray-100 text-gray-500" };
  return (
    <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${s.color}`}>
      {s.label}
    </span>
  );
}

/** Legacy day-based bookings are read-only history: neutral badges, no dangling actions. */
function LegacyStatusBadge({ status, isPaid }: { status: string; isPaid: boolean }) {
  if (!isPaid) {
    return (
      <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-gray-100 text-gray-500">
        Unpaid (previous system)
      </span>
    );
  }
  const s = STATUS_LABELS[status] || { label: status, color: "bg-gray-100 text-gray-500" };
  return (
    <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${s.color}`}>
      {s.label}
    </span>
  );
}

/** Truncate at a word boundary so blurbs never cut mid-word. */
function truncateWords(s: string, max: number): string {
  if (!s || s.length <= max) return s || "";
  const cut = s.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > 0 ? cut.slice(0, lastSpace) : cut) + "…";
}

function formatMoney(cents: number): string {
  return `$${(cents / 100).toFixed(0)}`;
}

function ctr(clicks: number, impressions: number): string {
  if (impressions <= 0) return "—";
  return `${((clicks / impressions) * 100).toFixed(1)}%`;
}

const BOOK_TIER_META: Record<WeekTier, { label: string; price: string; blurb: string }> = {
  presenting: { label: "Presenting Sponsor", price: "$150/week", blurb: "Top of the email · 1 slot per week" },
  standard: { label: "7-Issue Featured Campaign", price: "7 consecutive daily issues, you pick the start day", blurb: "Featured placement in every issue · one featured ad per issue · price by city at checkout" },
};

function PortalContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") || "";

  const [profile, setProfile] = useState<Profile | null>(null);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [weekBookings, setWeekBookings] = useState<WeekBooking[]>([]);
  const [packageState, setPackageState] = useState<PortalPackageState | null>(null);

  // Premium Directory Placement ($20/mo, unlimited spots)
  const [premiumSubs, setPremiumSubs] = useState<PremiumSubscription[]>([]);
  const [premiumBusy, setPremiumBusy] = useState(false);
  const [premiumError, setPremiumError] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [view, setView] = useState<View>("overview");

  // Spotlight form
  const [editingSpotlight, setEditingSpotlight] = useState<Spotlight | null>(null);
  const [sForm, setSForm] = useState({ businessName: "", logoUrl: "", description: "", ctaLabel: "Visit Website", ctaUrl: "", category: "", slug: "", coverUrl: "", gallery: "", aboutLong: "", offerings: "", hours: "", address: "", publicPhone: "", facebookUrl: "", instagramUrl: "", badges: "", currentOffer: "" });
  const [sUploading, setSUploading] = useState(false);
  function listingFormFrom(existing: Spotlight, prof: Profile) {
    let gallery = "";
    try { const g = JSON.parse(prof.gallery || "[]"); gallery = Array.isArray(g) ? g.join("\n") : ""; } catch { gallery = prof.gallery || ""; }
    return { businessName: prof.businessName, logoUrl: prof.logoUrl || existing.logoUrl || "", description: prof.description || existing.description, ctaLabel: existing.ctaLabel, ctaUrl: prof.website || existing.ctaUrl, category: prof.category || existing.category || "", slug: prof.slug || "", coverUrl: prof.coverUrl || "", gallery, aboutLong: prof.aboutLong || "", offerings: prof.offerings || "", hours: prof.hours || "", address: prof.address || "", publicPhone: prof.publicPhone || "", facebookUrl: prof.facebookUrl || "", instagramUrl: prof.instagramUrl || "", badges: prof.badges || "", currentOffer: prof.currentOffer || "" };
  }
  const [sSubmitting, setSSubmitting] = useState(false);
  const [sError, setSError] = useState("");
  const [sNotice, setSNotice] = useState("");
  const [sSuccess, setSSuccess] = useState(false);
  const [sShowPreview, setSShowPreview] = useState(false);
  const [autoUrl, setAutoUrl] = useState("");
  const [autoBusy, setAutoBusy] = useState(false);
  const [autoError, setAutoError] = useState("");
  const [autoNotice, setAutoNotice] = useState("");
  const sFileRef = useRef<HTMLInputElement>(null);

  // Profile edit form
  const [pForm, setPForm] = useState({ businessName: "", contactName: "", personalCell: "", textingOptIn: false });
  const [pSaving, setPSaving] = useState(false);
  const [pSaved, setPSaved] = useState(false);
  const [pError, setPError] = useState("");

  // Week booking (new flow)
  const [bookTier, setBookTier] = useState<WeekTier>("standard");
  const [suggestedWeek, setSuggestedWeek] = useState<string | null>(null);
  // Stripe return banners
  const [bookingBanner, setBookingBanner] = useState<"success" | "cancelled" | null>(null);

  // Creative editing for an upcoming week
  const [editingWeek, setEditingWeek] = useState<WeekBooking | null>(null);
  const [wForm, setWForm] = useState({ logoUrl: "", aboutText: "", website: "" });
  const [wUploading, setWUploading] = useState(false);
  const [wSaving, setWSaving] = useState(false);
  const [wError, setWError] = useState("");
  const [wSaved, setWSaved] = useState(false);
  const [wShowPreview, setWShowPreview] = useState(false);
  const wFileRef = useRef<HTMLInputElement>(null);

  // Starred Community Partners ($40/mo, max 5 per city)
  const [starredSubs, setStarredSubs] = useState<StarredSubscription[]>([]);
  const [starredAvail, setStarredAvail] = useState<StarredAvailability | null>(null);
  const [starredBusy, setStarredBusy] = useState(false);
  const [starredError, setStarredError] = useState("");

  // Billing
  const [payments, setPayments] = useState<Payment[] | null>(null);
  const [billingLoading, setBillingLoading] = useState(false);
  const [billingError, setBillingError] = useState("");

  // Event form
  const [eForm, setEForm] = useState({ title: "", description: "", eventDate: "", startTime: "", endTime: "", location: "", url: "", cost: "" });
  const [eSubmitting, setESubmitting] = useState(false);
  const [eError, setEError] = useState("");
  const [eSuccess, setESuccess] = useState(false);
  // Snapshot of the just-submitted event, for the optional Board boost
  // prompt. Null once declined (plain success box) or after navigating away.
  const [eBoost, setEBoost] = useState<null | { title: string; description: string; url: string }>(null);

  // Coupons (self-serve, live immediately)
  const [coupons, setCoupons] = useState<PortalCoupon[] | null>(null);
  const [couponRedemptions, setCouponRedemptions] = useState<Array<{ id: string; couponTitle: string; buyerEmail: string; redeemedAt: string; notes: string }> | null>(null);
  const [cForm, setCForm] = useState({ title: "", description: "", terms: "", refreshInterval: "weekly" as "daily" | "weekly" | "monthly" });
  const [cSubmitting, setCSubmitting] = useState(false);
  const [cError, setCError] = useState("");
  const [cSuccess, setCSuccess] = useState(false);
  const [cToggling, setCToggling] = useState<string | null>(null);
  const [sDeals, setSDeals] = useState<Array<{ id: string; title: string; price: string | null; summary: string; expiresAt: string | null }> | null>(null);
  const [sDealsRetailer, setSDealsRetailer] = useState<{ displayName: string; logoUrl: string | null } | null>(null);
  const [dForm, setDForm] = useState({ title: "", price: "", description: "", cadence: "weekly" as "weekly" | "monthly" });
  const [dSubmitting, setDSubmitting] = useState(false);
  const [dError, setDError] = useState("");
  const [dSuccess, setDSuccess] = useState(false);
  const [dLogo, setDLogo] = useState("");
  const [dLogoSaved, setDLogoSaved] = useState(false);

  function loadCoupons() {
    if (!token) return;
    workspaceFetch(`/api/sponsor/coupons?token=${encodeURIComponent(token)}`)
      .then((r) => r.json())
      .then((data) => { if (!data.error) setCoupons(data.coupons); })
      .catch(() => {});
    workspaceFetch(`/api/sponsor/coupons/redemptions?token=${encodeURIComponent(token)}`)
      .then((r) => r.json())
      .then((data) => { if (!data.error) setCouponRedemptions(data.redemptions); })
      .catch(() => {});
  }

  function loadSDeals() {
    if (!token) return;
    workspaceFetch(`/api/sponsor/deals?token=${encodeURIComponent(token)}`)
      .then((r) => r.json())
      .then((data) => {
        if (!data.error) {
          setSDeals(data.deals);
          setSDealsRetailer(data.retailer);
          setDLogo(data.retailer?.logoUrl || "");
        }
      })
      .catch(() => {});
  }

  function openSDeals() {
    setDSuccess(false); setDError("");
    loadSDeals();
    setView("deals");
  }

  async function submitSDeal(e: React.FormEvent) {
    e.preventDefault();
    setDSubmitting(true); setDError("");
    try {
      const res = await workspaceFetch("/api/sponsor/deals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, title: dForm.title, price: dForm.price, description: dForm.description, cadence: dForm.cadence }),
      });
      const data = await res.json();
      if (res.ok) {
        setDSuccess(true);
        setDForm({ title: "", price: "", description: "", cadence: "weekly" });
        loadSDeals();
      } else setDError(data.error || "Submission failed.");
    } catch (_e) { setDError("Connection error."); }
    setDSubmitting(false);
  }

  async function deleteSDeal(id: string) {
    if (!confirm("Remove this deal from the Deals Book?")) return;
    try {
      const res = await workspaceFetch(`/api/sponsor/deals/${id}?token=${encodeURIComponent(token)}`, { method: "DELETE" });
      const data = await res.json();
      if (res.ok) loadSDeals();
      else setDError(data.error || "Delete failed.");
    } catch (_e) { setDError("Connection error."); }
  }

  async function saveDLogo() {
    setDLogoSaved(false); setDError("");
    try {
      const res = await workspaceFetch("/api/sponsor/deals", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, logoUrl: dLogo }),
      });
      const data = await res.json();
      if (res.ok) setDLogoSaved(true);
      else setDError(data.error || "Could not save the logo.");
    } catch (_e) { setDError("Connection error."); }
  }

  function refreshPortalData() {
    if (!token) return;
    workspaceFetch(`/api/sponsor/portal?token=${encodeURIComponent(token)}`)
      .then((r) => r.json())
      .then((data) => {
        if (!data.error) {
          setProfile(data.profile);
          setAnalytics(data.analytics ?? null);
          setWeekBookings(data.weekBookings ?? []);
          setStarredSubs(data.starredSubscriptions ?? []);
          setStarredAvail(data.starredAvailability ?? null);
          setPremiumSubs(data.premiumSubscriptions ?? []);
          setPackageState(data.packageState ?? null);
        }
      })
      .catch(() => {});
  }

  // Live Starred subscription for a listing, if it has one.
  function starredFor(spotlightId: string): StarredSubscription | undefined {
    return starredSubs.find(
      (s) => s.spotlightId === spotlightId && ["pending_payment", "active", "past_due"].includes(s.status)
    );
  }

  function formatStarredDate(iso: string | null): string {
    if (!iso) return "";
    return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  }

  // Star a listing: same pattern as WeekBookingFlow — POST to the
  // checkout route, then send the buyer to the Stripe Checkout URL.
  async function starListing(spotlightId: string) {
    if (!token) return;
    setStarredBusy(true);
    setStarredError("");
    try {
      const res = await workspaceFetch("/api/sponsor/starred/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, spotlightId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Checkout failed.");
      window.location.href = data.url;
    } catch (err) {
      setStarredError(err instanceof Error ? err.message : "Checkout failed.");
    } finally {
      setStarredBusy(false);
    }
  }

  // Live Premium subscription for a listing, if it has one.
  function premiumFor(spotlightId: string): PremiumSubscription | undefined {
    return premiumSubs.find(
      (s) => s.spotlightId === spotlightId && ["pending_payment", "active", "past_due"].includes(s.status)
    );
  }

  function formatPremiumDate(iso: string | null): string {
    if (!iso) return "";
    return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  }

  // Make a listing premium: same pattern as WeekBookingFlow — POST to the
  // checkout route, then send the buyer to the Stripe Checkout URL.
  async function makePremium(spotlightId: string) {
    if (!token) return;
    setPremiumBusy(true);
    setPremiumError("");
    try {
      const res = await workspaceFetch("/api/sponsor/premium/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, spotlightId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Checkout failed.");
      window.location.href = data.url;
    } catch (err) {
      setPremiumError(err instanceof Error ? err.message : "Checkout failed.");
    } finally {
      setPremiumBusy(false);
    }
  }

  // Starred + Premium upgrade boxes for one listing, shared by the
  // overview and the Community Partners (spotlight) view so the two
  // can't drift apart. Same rules in both places: a pending listing
  // can't buy yet, sold-out Starred shows sold out, an active
  // subscription shows its status instead of a buy button.
  function renderUpgradeBoxes(target: Spotlight | null | undefined) {
    if (!target) return null;
    const st = starredFor(target.id);
    const pm = premiumFor(target.id);
    const canStar = target.status === "approved" || target.status === "active";
    const canGoPremium = target.status === "approved" || target.status === "active";
    const soldOut = starredAvail !== null && starredAvail.spotsLeft === 0;
    // Package inclusion (Dec 2026 audit): Premium is in every package,
    // Starred in Presenting. Included benefits show as included, never
    // as another buy button. Checkout routes enforce the same guard.
    const livePackage = packageState?.clients.find((c) =>
      ["pending_payment", "active", "past_due", "cancelled"].includes(c.status)
    );
    const premiumIncluded = !!livePackage;
    const starredIncluded = !!livePackage?.starredIncluded;
    return (
      <>
    {/* Starred Community Partners: pin this listing at the top of the
        Community Partners block in every issue ($40/mo). */}
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 mb-4">
          <p className="text-sm font-semibold text-amber-900">Starred Community Partners{starredIncluded ? " — included in your package" : " — $40/month"}</p>
          <p className="text-xs text-amber-800 mt-0.5">Pinned at the top of the Community Partners block in every daily issue, instead of the free rotating pool where appearances are not guaranteed.</p>
          {starredIncluded ? (
            <p className="text-xs font-medium text-amber-900 mt-2">
              Included with {livePackage?.packageName}. Managed with your package, nothing extra to buy or cancel.
            </p>
          ) : st ? (
            <p className="text-xs font-medium text-amber-900 mt-2">
              {st.status === "past_due"
                ? "Starred — payment past due. Update payment via your Stripe invoice email; your spot keeps showing while Stripe retries."
                : st.cancelAtPeriodEnd
                  ? `Starred — active since ${formatStarredDate(st.startedAt)}, cancelling, runs to ${formatStarredDate(st.currentPeriodEnd)}.`
                  : st.monthlyAmountCents === 0 ? `Starred — included free since ${formatStarredDate(st.startedAt)}. Nothing to pay.` : `Starred — active since ${formatStarredDate(st.startedAt)}${st.currentPeriodEnd ? `, renews ${formatStarredDate(st.currentPeriodEnd)}` : ""}.`}
            </p>
          ) : !canStar ? (
            <p className="text-xs text-amber-800 mt-2">Once your listing is approved you can star it here.</p>
          ) : soldOut ? (
            <p className="text-xs font-medium text-amber-900 mt-2">Sold out — all 5 starred spots are taken.</p>
          ) : (
            <>
              <button type="button" onClick={() => starListing(target.id)} disabled={starredBusy} className="mt-2 px-3 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg">
                {starredBusy ? "Starting checkout…" : "Star this listing — $40/mo"}
              </button>
              {starredAvail && (
                <p className="text-xs text-amber-800 mt-1.5">{starredAvail.spotsLeft} of {starredAvail.spotsTotal} starred spots left in this city.</p>
              )}
            </>
          )}
          {st && !starredIncluded && st.monthlyAmountCents !== 0 && <p className="text-xs text-amber-700 mt-1.5">To cancel, reply to any Gist email or contact Chad. Your spot keeps showing through the end of your paid month.</p>}
          {starredError && <p className="text-xs text-red-600 mt-2">{starredError}</p>}
        </div>
    {/* Premium Directory Placement: pin this listing at the top of
        the Partners directory (/partners) for $20/mo. */}
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 mb-4">
          <p className="text-sm font-semibold text-amber-900">Premium Directory Placement{premiumIncluded ? " — included in your package" : " — $20/month"}</p>
          <p className="text-xs text-amber-800 mt-0.5">Pinned at the top of the Partners directory so neighbors find you first, instead of listed alphabetically in your category.</p>
          {premiumIncluded ? (
            <p className="text-xs font-medium text-amber-900 mt-2">
              Included with {livePackage?.packageName}. Managed with your package, nothing extra to buy or cancel.
            </p>
          ) : pm ? (
            <p className="text-xs font-medium text-amber-900 mt-2">
              {pm.status === "past_due"
                ? "Premium — payment past due. Update payment via your Stripe invoice email; your spot keeps showing while Stripe retries."
                : pm.cancelAtPeriodEnd
                  ? `Premium — active since ${formatPremiumDate(pm.startedAt)}, cancelling, runs to ${formatPremiumDate(pm.currentPeriodEnd)}.`
                  : pm.monthlyAmountCents === 0 ? `Premium — included free since ${formatPremiumDate(pm.startedAt)}. Nothing to pay.` : `Premium — active since ${formatPremiumDate(pm.startedAt)}${pm.currentPeriodEnd ? `, renews ${formatPremiumDate(pm.currentPeriodEnd)}` : ""}.`}
            </p>
          ) : !canGoPremium ? (
            <p className="text-xs text-amber-800 mt-2">Once your listing is approved you can go premium here.</p>
          ) : (
            <button type="button" onClick={() => makePremium(target.id)} disabled={premiumBusy} className="mt-2 px-3 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg">
              {premiumBusy ? "Starting checkout…" : "Make premium — $20/mo"}
            </button>
          )}
          {pm && !premiumIncluded && pm.monthlyAmountCents !== 0 && <p className="text-xs text-amber-700 mt-1.5">To cancel, reply to any Gist email or contact Chad. Your spot keeps showing through the end of your paid month.</p>}
          {premiumError && <p className="text-xs text-red-600 mt-2">{premiumError}</p>}
        </div>
      </>
    );
  }

  useEffect(() => {
    if (!token) { setError("No portal link provided."); setLoading(false); return; }
    workspaceFetch(`/api/sponsor/portal?token=${encodeURIComponent(token)}`)
      .then((r) => r.json())
      .then((data) => {
        if (data.error) { setError(data.error); }
        else {
          setProfile(data.profile);
          setAnalytics(data.analytics ?? null);
          setWeekBookings(data.weekBookings ?? []);
          setStarredSubs(data.starredSubscriptions ?? []);
          setStarredAvail(data.starredAvailability ?? null);
          setPremiumSubs(data.premiumSubscriptions ?? []);
          setPackageState(data.packageState ?? null);
          setSForm((f) => ({ ...f, businessName: data.profile.businessName }));
        }
      })
      .catch(() => setError("Failed to load. Please try again."))
      .finally(() => setLoading(false));

    // Deep link into a portal section, e.g. the listing editor after
    // signup (?view=spotlight). Unknown values are ignored. bookWeek
    // below wins when both are present.
    const viewParam = searchParams.get("view");
    if (
      viewParam &&
      ["overview", "spotlight", "booking", "profile", "event", "billing", "editWeek", "coupons", "deals"].includes(viewParam)
    ) {
      setView(viewParam as View);
    }

    // Renewal deep link: jump straight into booking with the suggested week.
    const bookWeek = searchParams.get("bookWeek");
    if (bookWeek) {
      setSuggestedWeek(bookWeek);
      setView("booking");
    }
    // Stripe return
    const bookingParam = searchParams.get("booking");
    if (bookingParam === "success" || bookingParam === "cancelled") {
      setBookingBanner(bookingParam);
    }
  }, [token, searchParams]);

  async function handleImageUpload(
    file: File,
    setUploading: (v: boolean) => void,
    onSuccess: (url: string) => void,
    setError: (e: string) => void
  ) {
    setUploading(true);
    const fd = new FormData();
    fd.append("file", file);
    fd.append("token", token);
    try {
      const res = await workspaceFetch("/api/sponsor/upload", { method: "POST", body: fd });
      const data = await res.json();
      if (res.ok) onSuccess(data.url);
      else setError(data.error || "Upload failed.");
    } catch (_e) { setError("Upload failed."); }
    finally { setUploading(false); }
  }

  async function runAutofill() {
    const website = (autoUrl || sForm.ctaUrl || "").trim();
    if (!website) { setAutoError("Enter your website first."); return; }
    setAutoBusy(true); setAutoError(""); setAutoNotice("");
    try {
      const res = await workspaceFetch("/api/sponsor/listing-autofill", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, website, facebookUrl: sForm.facebookUrl || "" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) throw new Error(data.error || "Auto-fill could not read that website.");
      const labels: Record<string, string> = { businessName: "business name", description: "short about", aboutLong: "long about", offerings: "offerings", hours: "hours", address: "address", publicPhone: "public phone", facebookUrl: "Facebook", instagramUrl: "Instagram", category: "category", badges: "badges", currentOffer: "current offer", coverUrl: "cover photo", logoUrl: "logo", ctaUrl: "website link" };
      const filledNow: string[] = [];
      const kept: string[] = [];
      setSForm((f) => {
        const next = { ...f } as Record<string, string>;
        for (const key of Object.keys(data.fields || {})) {
          if (!(key in next)) continue;
          const value = String(data.fields[key] || "").trim();
          if (!value) continue;
          if (!next[key]) { next[key] = value; filledNow.push(labels[key] || key); }
          else if (next[key] !== value) kept.push(labels[key] || key);
        }
        return next as typeof f;
      });
      setAutoNotice(
        (data.aiUsed
          ? "AI-polished copy from your website. "
          : "Filled from your website. ") +
        (filledNow.length ? `Filled ${filledNow.join(", ")}. ` : "Nothing new to fill. ") +
        (kept.length ? `Kept your existing ${kept.join(", ")}. ` : "") +
        (filledNow.indexOf("logo") >= 0 && data.fields && data.fields.logoSource
          ? `Logo found from your ${data.fields.logoSource === "facebook" ? "Facebook profile picture" : "website"}. `
          : "") +
        "Review everything below, adjust the copy, then save. Nothing is saved yet."
      );
    } catch (err) {
      setAutoError(err instanceof Error ? err.message : "Auto-fill could not read that website.");
    } finally {
      setAutoBusy(false);
    }
  }

  async function submitSpotlight(e: React.FormEvent) {
    e.preventDefault();
    setSSubmitting(true); setSError(""); setSNotice("");
    try {
      if (editingSpotlight) {
        const res = await workspaceFetch("/api/sponsor/spotlight", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token, id: editingSpotlight.id, ...sForm }),
        });
        const data = await res.json();
        if (res.ok) {
          setProfile((p) => p ? { ...p, spotlights: p.spotlights.map((s) => s.id === editingSpotlight.id ? data.listing : s) } : p);
          setEditingSpotlight(null);
          setView("overview");
        } else setSError(data.error || "Update failed.");
      } else {
        const res = await workspaceFetch("/api/sponsor/spotlight", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token, ...sForm }),
        });
        const data = await res.json();
        if (res.ok) { setSSuccess(true); setProfile((p) => p ? { ...p, spotlights: [data.listing, ...p.spotlights] } : p); }
        else if (data.code === "existing_listing" && data.listing) {
          const existing = data.listing as Spotlight;
          setProfile((p) => p ? { ...p, spotlights: p.spotlights.some((s) => s.id === existing.id) ? p.spotlights : [existing, ...p.spotlights] } : p);
          setEditingSpotlight(existing);
          setSForm(profile ? listingFormFrom(existing, profile) : sForm);
          setSNotice("You already have a business listing, so we didn't create a second one. You're editing your existing listing now: make your changes and hit save.");
        }
        else setSError(data.error || "Submission failed.");
      }
    } catch (_e) { setSError("Connection error."); }
    finally { setSSubmitting(false); }
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setPSaving(true); setPError(""); setPSaved(false);
    try {
      const res = await workspaceFetch("/api/sponsor/portal", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, ...pForm }),
      });
      const data = await res.json();
      if (res.ok) {
        setProfile((p) => p ? { ...p, businessName: data.profile.businessName, contactName: data.profile.contactName, personalCell: data.profile.personalCell, textingOptInAt: data.profile.textingOptInAt } : p);
        setPSaved(true);
        setTimeout(() => { setPSaved(false); setView("overview"); }, 1500);
      } else setPError(data.error || "Update failed.");
    } catch (_e) { setPError("Connection error."); }
    finally { setPSaving(false); }
  }

  function openCreativeEditor(wb: WeekBooking) {
    setEditingWeek(wb);
    setWForm({ logoUrl: wb.logoUrl || "", aboutText: wb.aboutText || "", website: wb.website || "" });
    setWError(""); setWSaved(false); setWShowPreview(false);
    setView("editWeek");
  }

  async function saveCreative(e: React.FormEvent) {
    e.preventDefault();
    if (!editingWeek) return;
    setWSaving(true); setWError(""); setWSaved(false);
    try {
      const res = await workspaceFetch("/api/sponsor/portal/week-booking", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          bookingId: editingWeek.id,
          logoUrl: wForm.logoUrl,
          aboutText: wForm.aboutText,
          website: wForm.website,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setWSaved(true);
        setWeekBookings((prev) => prev.map((w) => w.id === editingWeek.id ? { ...w, ...data.booking } : w));
        setEditingWeek((prev) => prev ? { ...prev, ...data.booking } : prev);
      } else {
        setWError(data.error || "Could not save changes.");
      }
    } catch (_e) { setWError("Connection error."); }
    finally { setWSaving(false); }
  }

  function openBilling() {
    setView("billing");
    if (payments !== null || billingLoading) return;
    setBillingLoading(true); setBillingError("");
    workspaceFetch(`/api/sponsor/portal/billing?token=${encodeURIComponent(token)}`)
      .then((r) => r.json())
      .then((data) => {
        if (data.error) setBillingError(data.error);
        else setPayments(data.payments ?? []);
      })
      .catch(() => setBillingError("Could not load payment history."))
      .finally(() => setBillingLoading(false));
  }

  async function submitEvent(e: React.FormEvent) {
    e.preventDefault();
    setESubmitting(true); setEError("");
    try {
      const res = await workspaceFetch("/api/sponsor/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, ...eForm }),
      });
      const data = await res.json();
      if (res.ok) {
        setEBoost({ title: eForm.title, description: eForm.description, url: eForm.url });
        setESuccess(true);
        setEForm({ title: "", description: "", eventDate: "", startTime: "", endTime: "", location: "", url: "", cost: "" });
      }
      else setEError(data.error || "Submission failed.");
    } catch (_e) { setEError("Connection error."); }
    setESubmitting(false);
  }

  async function submitCoupon(e: React.FormEvent) {
    e.preventDefault();
    setCSubmitting(true); setCError("");
    try {
      const res = await workspaceFetch("/api/sponsor/coupons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          title: cForm.title,
          description: cForm.description,
          terms: cForm.terms,
          refreshInterval: cForm.refreshInterval,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setCSuccess(true);
        setCForm({ title: "", description: "", terms: "", refreshInterval: "weekly" });
        loadCoupons();
      } else setCError(data.error || "Submission failed.");
    } catch (_e) { setCError("Connection error."); }
    setCSubmitting(false);
  }

  async function toggleCouponActive(c: PortalCoupon) {
    setCToggling(c.id);
    try {
      const res = await workspaceFetch(`/api/sponsor/coupons/${c.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, active: !c.active }),
      });
      const data = await res.json();
      if (res.ok) setCoupons((list) => list ? list.map((x) => x.id === c.id ? data.coupon : x) : list);
      else setCError(data.error || "Update failed.");
    } catch (_e) { setCError("Connection error."); }
    setCToggling(null);
  }

  async function deleteCoupon(c: PortalCoupon) {
    if (!confirm(`Delete the coupon "${c.title}"? This cannot be undone.`)) return;
    try {
      const res = await workspaceFetch(`/api/sponsor/coupons/${c.id}?token=${encodeURIComponent(token)}`, { method: "DELETE" });
      const data = await res.json();
      if (res.ok) setCoupons((list) => list ? list.filter((x) => x.id !== c.id) : list);
      else setCError(data.error || "Delete failed.");
    } catch (_e) { setCError("Connection error."); }
  }

  // Open the listing editor straight into the sponsor's own listing when
  // they have one (2026-12-03): the quick-action button used to open the
  // blank submit form, and sponsors had to find the "Edit my existing
  // listing" link. No listing yet: the blank form, unchanged.
  function openListingEditor() {
    if (!profile) return;
    const existing = profile.spotlights.find((s) => ["pending", "approved", "active"].includes(s.status));
    if (existing) {
      setEditingSpotlight(existing);
      setSForm(listingFormFrom(existing, profile));
    }
    setSError("");
    setSSuccess(false);
    setView("spotlight");
  }

  function openCoupons() {
    setCSuccess(false); setCError("");
    loadCoupons();
    setView("coupons");
  }

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="w-6 h-6 border-2 border-green-600 border-t-transparent rounded-full animate-spin" />
    </div>
  );

  if (error) return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="text-center">
        <p className="text-gray-500 text-sm mb-2">{error}</p>
        <WorkspaceAnchor href="/sponsor/apply" className="text-sm text-green-700 underline">Resend my portal link or apply for a new one</WorkspaceAnchor>
      </div>
    </div>
  );

  if (!profile) return null;

  const prefill: WeekBookingPrefill = {
    businessName: profile.businessName || "",
    contactName: profile.contactName || "",
    email: profile.email || "",
    website: profile.website || "",
    // The profile is the single source of truth for the business's
    // logo and description (unified 2026-11-12); a listing snapshot
    // is only a fallback for profiles created before the unification.
    logoUrl: profile.logoUrl || profile.spotlights.find((s) => s.logoUrl)?.logoUrl || "",
    aboutText: profile.description || profile.spotlights.find((s) => s.description)?.description || "",
  };

  const upcomingWeeks = weekBookings.filter((w) => w.status === "paid" || w.status === "pending_payment");
  const pastWeeks = weekBookings.filter((w) => w.status !== "paid" && w.status !== "pending_payment");

  return (
    <div className="min-h-screen bg-gray-50">
      <SiteHeader />
      {/* Header */}
      <div className="bg-white border-b border-gray-200 px-4 sm:px-6 py-3 sm:py-4">
        <div className="max-w-3xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Logo className="h-12 w-auto" />
            <span className="text-gray-300 mx-2">|</span>
            <span className="text-sm text-gray-600">{profile.businessName}</span>
          </div>
          <WorkspaceAnchor href="/sponsor" target="_blank" rel="noopener noreferrer" className="text-xs text-gray-400 hover:text-gray-600">
            Sponsorship Info ↗
          </WorkspaceAnchor>
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {/* Navigation */}
        {view !== "overview" && (
          <button onClick={() => { setView("overview"); setSSuccess(false); setEditingSpotlight(null); setEditingWeek(null); }} className="text-sm text-green-700 hover:underline mb-6 inline-block">
            ← Back to overview
          </button>
        )}

        {/* OVERVIEW */}
        {view === "overview" && (
          <div className="space-y-6">
            {bookingBanner === "success" && (
              <div className="bg-green-50 border border-green-200 rounded-xl p-4 flex items-start gap-3">
                <svg className="w-5 h-5 text-green-600 mt-0.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <div>
                  <p className="text-sm font-semibold text-green-800">Payment received — week booked!</p>
                  <p className="text-xs text-green-700 mt-0.5">Your sponsorship week is locked in. You&apos;ll see it below.</p>
                </div>
                <button onClick={() => { setBookingBanner(null); refreshPortalData(); }} className="ml-auto text-green-500 hover:text-green-700">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                </button>
              </div>
            )}
            {bookingBanner === "cancelled" && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3">
                <svg className="w-5 h-5 text-amber-600 mt-0.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <div>
                  <p className="text-sm font-semibold text-amber-800">Payment cancelled</p>
                  <p className="text-xs text-amber-700 mt-0.5">Your week was not booked. You can try again anytime.</p>
                </div>
                <button onClick={() => setBookingBanner(null)} className="ml-auto text-amber-500 hover:text-amber-700">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                </button>
              </div>
            )}
            <div className="flex items-start justify-between">
              <div>
                <h1 className="text-2xl font-bold text-gray-900">Sponsor Portal</h1>
                <p className="text-gray-500 text-sm mt-1">Welcome back, {profile.contactName}.</p>
              </div>
              <button
                onClick={() => { setPForm({ businessName: profile.businessName, contactName: profile.contactName, personalCell: profile.personalCell || "", textingOptIn: !!profile.textingOptInAt }); setPError(""); setPSaved(false); setView("profile"); }}
                className="flex items-center gap-1 text-xs text-gray-400 hover:text-gray-700 mt-1"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                </svg>
                Edit Profile
              </button>
            </div>

            {/* Analytics summary — only shown once there's data */}
            {analytics && (analytics.spotlightImpressions > 0 || analytics.adImpressions > 0 || analytics.spotlightClicks > 0 || analytics.adClicks > 0) && (
              <div className="bg-green-50 border border-green-100 rounded-xl p-4">
                <p className="text-xs font-semibold text-green-800 uppercase tracking-wide mb-3">Your Performance</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(analytics.spotlightImpressions > 0 || analytics.spotlightClicks > 0) && (
                    <div className="bg-white rounded-lg p-3 border border-green-100 text-center">
                      <p className="text-2xl font-bold text-green-700">{analytics.spotlightImpressions.toLocaleString()}</p>
                      <p className="text-xs text-gray-500 mt-0.5">Community Partner impressions</p>
                      {analytics.spotlightClicks > 0 && (
                        <p className="text-xs text-green-600 font-medium mt-1">
                          {analytics.spotlightClicks} clicks
                          {analytics.spotlightImpressions > 0 && ` · ${ctr(analytics.spotlightClicks, analytics.spotlightImpressions)} CTR`}
                        </p>
                      )}
                    </div>
                  )}
                  {(analytics.adImpressions > 0 || analytics.adClicks > 0) && (
                    <div className="bg-white rounded-lg p-3 border border-green-100 text-center">
                      <p className="text-2xl font-bold text-green-700">{analytics.adImpressions.toLocaleString()}</p>
                      <p className="text-xs text-gray-500 mt-0.5">Ad impressions</p>
                      {analytics.adClicks > 0 && (
                        <p className="text-xs text-green-600 font-medium mt-1">
                          {analytics.adClicks} clicks
                          {analytics.adImpressions > 0 && ` · ${ctr(analytics.adClicks, analytics.adImpressions)} CTR`}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Monthly packages: status, assigned ads, apply (Dec 2026) */}
            {packageState && (
              <PortalPackage state={packageState} token={token} onRefresh={refreshPortalData} />
            )}

            {/* Quick actions */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                onClick={openListingEditor}
                className="flex items-center gap-3 p-4 bg-white rounded-xl border border-gray-200 hover:border-green-400 hover:shadow-sm transition-all text-left"
              >
                <div className="w-9 h-9 rounded-lg bg-green-100 flex items-center justify-center shrink-0">
                  <svg className="w-5 h-5 text-green-700" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" />
                  </svg>
                </div>
                <div>
                  <p className="text-sm font-semibold text-gray-800">Free Partner &amp; Directory Listing</p>
                  <p className="text-xs text-gray-400">{profile.spotlights.some((s) => ["pending", "approved", "active"].includes(s.status)) ? "Edit your free listing" : "Submit your free listing"}</p>
                </div>
              </button>
              <button
                onClick={() => { setSuggestedWeek(null); setView("booking"); }}
                className="flex items-center gap-3 p-4 bg-white rounded-xl border border-gray-200 hover:border-green-400 hover:shadow-sm transition-all text-left"
              >
                <div className="w-9 h-9 rounded-lg bg-blue-50 flex items-center justify-center shrink-0">
                  <svg className="w-5 h-5 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                </div>
                <div>
                  <p className="text-sm font-semibold text-gray-800">Book a Campaign</p>
                  <p className="text-xs text-gray-400">7-Issue Featured Campaign · 7 consecutive issues</p>
                </div>
              </button>
              <button
                onClick={() => { setView("event"); setESuccess(false); setEError(""); }}
                className="flex items-center gap-3 p-4 bg-white rounded-xl border border-gray-200 hover:border-green-400 hover:shadow-sm transition-all text-left"
              >
                <div className="w-9 h-9 rounded-lg bg-purple-50 flex items-center justify-center shrink-0">
                  <svg className="w-5 h-5 text-purple-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                </div>
                <div>
                  <p className="text-sm font-semibold text-gray-800">Submit an Event</p>
                  <p className="text-xs text-gray-400">Free — appears in the newsletter calendar</p>
                </div>
              </button>
              <WorkspaceAnchor
                href={`/board/post?token=${encodeURIComponent(token)}`}
                className="flex items-center gap-3 p-4 bg-white rounded-xl border border-gray-200 hover:border-green-400 hover:shadow-sm transition-all text-left"
              >
                <div className="w-9 h-9 rounded-lg bg-rose-50 flex items-center justify-center shrink-0">
                  <svg className="w-5 h-5 text-rose-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                  </svg>
                </div>
                <div>
                  <p className="text-sm font-semibold text-gray-800">Post on the Board</p>
                  <p className="text-xs text-gray-400">Promote an event, a job opening, a deal, and more for $5/week</p>
                </div>
              </WorkspaceAnchor>
              <button
                onClick={openCoupons}
                className="relative flex items-center gap-3 p-4 bg-white rounded-xl border border-gray-200 hover:border-green-400 hover:shadow-sm transition-all text-left"
              >
                <span className="absolute -top-2 -right-2 bg-red-500 text-white text-[10px] font-bold px-2 py-0.5 rounded-full shadow animate-bounce">NEW</span>
                <div className="w-9 h-9 rounded-lg bg-amber-50 flex items-center justify-center shrink-0">
                  <svg className="w-5 h-5 text-amber-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 5v2m0 4v2m0 4v2M5 5a2 2 0 00-2 2v3a2 2 0 110 4v3a2 2 0 002 2h14a2 2 0 002-2v-3a2 2 0 110-4V7a2 2 0 00-2-2H5z" />
                  </svg>
                </div>
                <div>
                  <p className="text-sm font-semibold text-gray-800">Coupons</p>
                  <p className="text-xs text-gray-400">Free — goes live in The Gist Deals instantly</p>
                </div>
              </button>
              <button
                onClick={openSDeals}
                className="relative flex items-center gap-3 p-4 bg-white rounded-xl border border-gray-200 hover:border-green-400 hover:shadow-sm transition-all text-left"
              >
                <span className="absolute -top-2 -right-2 bg-red-500 text-white text-[10px] font-bold px-2 py-0.5 rounded-full shadow animate-bounce">NEW</span>
                <div className="w-9 h-9 rounded-lg bg-teal-50 flex items-center justify-center shrink-0">
                  <svg className="w-5 h-5 text-teal-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z" />
                  </svg>
                </div>
                <div>
                  <p className="text-sm font-semibold text-gray-800">Your Deals</p>
                  <p className="text-xs text-gray-400">Post weekly deals in the Deals Book</p>
                </div>
              </button>
              <button
                onClick={openBilling}
                className="flex items-center gap-3 p-4 bg-white rounded-xl border border-gray-200 hover:border-green-400 hover:shadow-sm transition-all text-left"
              >
                <div className="w-9 h-9 rounded-lg bg-amber-50 flex items-center justify-center shrink-0">
                  <svg className="w-5 h-5 text-amber-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                </div>
                <div>
                  <p className="text-sm font-semibold text-gray-800">Payment History</p>
                  <p className="text-xs text-gray-400">Receipts for your sponsorships</p>
                </div>
              </button>
            </div>

            {/* YOUR WEEKS */}
            {weekBookings.length > 0 && (
              <div>
                <h2 className="text-sm font-bold text-gray-700 mb-3 uppercase tracking-wide">Your Weeks</h2>
                <div className="space-y-2">
                  {upcomingWeeks.map((w) => (
                    <div key={w.id} className="bg-white rounded-xl border border-gray-200 p-4">
                      <div className="flex items-center gap-4">
                        {w.logoUrl && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={w.logoUrl} alt="" className="w-10 h-10 rounded-lg object-contain border border-gray-100 shrink-0" />
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                            <p className="text-sm font-semibold text-gray-800">{w.weekLabel}</p>
                            <span className="text-xs text-gray-400">{w.tier === "presenting" ? "Presenting Sponsor (legacy week)" : "7-Issue Featured Campaign"}</span>
                          </div>
                          <p className="text-xs text-gray-400" title={w.aboutText}>{truncateWords(w.aboutText, 90)}</p>
                        </div>
                        <div className="flex flex-col items-end gap-1.5 shrink-0">
                          <StatusBadge status={w.status} />
                          {w.status === "pending_payment" ? (
                            <span className="text-xs text-gray-400 text-right" title="If checkout wasn't completed, this reservation releases on its own.">
                              Finish checkout in your<br />open tab, or book again.
                            </span>
                          ) : !w.creativeLocked ? (
                            <button onClick={() => openCreativeEditor(w)} className="text-xs text-green-700 hover:underline font-medium">
                              Edit creative
                            </button>
                          ) : (
                            <span className="text-xs text-gray-400" title="Creative locks 24 hours before your week starts">Creative locked</span>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                  {pastWeeks.map((w) => {
                    const s = w.stats;
                    return (
                      <div key={w.id} className="bg-white rounded-xl border border-gray-200 p-4">
                        <div className="flex items-center gap-4">
                          {w.logoUrl && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={w.logoUrl} alt="" className="w-10 h-10 rounded-lg object-contain border border-gray-100 shrink-0" />
                          )}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                              <p className="text-sm font-semibold text-gray-800">{w.weekLabel}</p>
                              <span className="text-xs text-gray-400">{w.tier === "presenting" ? "Presenting Sponsor (legacy week)" : "7-Issue Featured Campaign"}</span>
                            </div>
                            {(s.sends > 0 || s.clicks > 0) ? (
                              <p className="text-xs text-green-700 font-medium">
                                {s.sends.toLocaleString()} sends · {s.opens.toLocaleString()} opens · {s.clicks} clicks · {ctr(s.clicks, s.opens)} CTR
                              </p>
                            ) : (
                              <p className="text-xs text-gray-400">Results coming after your week runs.</p>
                            )}
                          </div>
                          <div className="flex flex-col items-end gap-1.5 shrink-0">
                            <StatusBadge status={w.status} />
                            <button
                              onClick={() => { setSuggestedWeek(null); setBookTier(w.tier); setView("booking"); }}
                              className="text-xs text-green-700 hover:underline font-medium"
                            >
                              Book again
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {renderUpgradeBoxes(profile.spotlights.find((x) => ["pending", "approved", "active"].includes(x.status)))}

            {/* Spotlights */}
            {profile.spotlights.length > 0 && (
              <div>
                <h2 className="text-sm font-bold text-gray-700 mb-3 uppercase tracking-wide">Free Partner &amp; Directory Listings</h2>
                <div className="space-y-2">
                  {profile.spotlights.map((s) => (
                    <div key={s.id} className="bg-white rounded-xl border border-gray-200 p-4 flex items-center gap-4">
                      {s.logoUrl && <img src={s.logoUrl} alt="" className="w-10 h-10 rounded-lg object-contain border border-gray-100" />}
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-gray-800">{s.businessName}</p>
                        <p className="text-xs text-gray-400" title={s.description}>{truncateWords(s.description, 90)}</p>
                        {(() => {
                          const st = starredFor(s.id);
                          if (!st) return null;
                          return (
                            <p className="text-xs font-medium text-amber-700 mt-0.5">
                              {st.status === "past_due"
                                ? "Starred · payment past due — update payment via your Stripe invoice email"
                                : st.cancelAtPeriodEnd
                                  ? `Starred · cancelling, runs to ${formatStarredDate(st.currentPeriodEnd)}`
                                  : `Starred · Active — renews ${formatStarredDate(st.currentPeriodEnd)}`}
                            </p>
                          );
                        })()}
                        {(() => {
                          const pm = premiumFor(s.id);
                          if (!pm) return null;
                          return (
                            <p className="text-xs font-medium text-amber-700 mt-0.5">
                              {pm.status === "past_due"
                                ? "Premium · payment past due — update payment via your Stripe invoice email"
                                : pm.cancelAtPeriodEnd
                                  ? `Premium · cancelling, runs to ${formatPremiumDate(pm.currentPeriodEnd)}`
                                  : `Premium · Active — renews ${formatPremiumDate(pm.currentPeriodEnd)}`}
                            </p>
                          );
                        })()}
                      </div>
                      <div className="flex flex-col items-end gap-1.5 shrink-0">
                        <StatusBadge status={s.status} />
                        <button
                          onClick={() => { setEditingSpotlight(s); setSForm(listingFormFrom(s, profile)); setSError(""); setSSuccess(false); setView("spotlight"); }}
                          className="text-xs text-green-700 hover:underline"
                        >
                          Edit
                        </button>
                        {analytics && analytics.spotlightImpressions > 0 && (
                          <span className="text-xs text-green-700 font-medium">
                            {analytics.spotlightImpressions.toLocaleString()} impressions
                          </span>
                        )}
                        {analytics && analytics.spotlightClicks > 0 && (
                          <span className="text-xs text-green-700 font-medium">
                            {analytics.spotlightClicks} click{analytics.spotlightClicks !== 1 ? "s" : ""}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Legacy day-based bookings: read-only history */}
            {profile.bookings.length > 0 && (
              <div>
                <h2 className="text-sm font-bold text-gray-700 mb-1 uppercase tracking-wide">Past Ad Bookings</h2>
                <p className="text-xs text-gray-400 mb-3">Booked under our previous daily system — kept here for your records.</p>
                <div className="space-y-2">
                  {profile.bookings.map((b) => {
                    const clicks = analytics?.bookingClicks?.[b.id] ?? 0;
                    const impressions = analytics?.bookingImpressions?.[b.id] ?? 0;
                    const gameStats = b.type === "presenting" ? analytics?.bookingGameStats?.[b.id] : undefined;
                    const gameImpressions = gameStats ? gameStats.wordyImpressions + gameStats.matchImpressions : 0;
                    const gameClicks = gameStats ? gameStats.wordyClicks + gameStats.matchClicks : 0;
                    return (
                      <div key={b.id} className="bg-white rounded-xl border border-gray-200 p-4 flex items-center gap-4">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-0.5">
                            <p className="text-sm font-semibold text-gray-800">{b.date}</p>
                            <span className="text-xs text-gray-400 capitalize">{b.type === "in_article" ? "Standard" : b.type === "callout" ? "Callout" : "Presenting"}</span>
                          </div>
                          <p className="text-xs text-gray-400" title={b.headline}>{truncateWords(b.headline, 80)}</p>
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <LegacyStatusBadge status={b.status} isPaid={b.isPaid} />
                          {impressions > 0 && (
                            <span className="text-xs text-green-700 font-medium">
                              {impressions.toLocaleString()} newsletter impressions
                            </span>
                          )}
                          {clicks > 0 && (
                            <span className="text-xs text-green-700 font-medium">
                              {clicks} newsletter click{clicks !== 1 ? "s" : ""} · {ctr(clicks, impressions)} CTR
                            </span>
                          )}
                          {gameImpressions > 0 && (
                            <span className="text-xs text-blue-700 font-medium">
                              {gameImpressions.toLocaleString()} game impressions
                            </span>
                          )}
                          {gameClicks > 0 && (
                            <span className="text-xs text-blue-700 font-medium">
                              {gameClicks} game click{gameClicks !== 1 ? "s" : ""}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* SPOTLIGHT FORM */}
        {view === "spotlight" && (
          <div>
            <h1 className="text-2xl font-bold text-gray-900 mb-1">{editingSpotlight ? "Edit Listing" : "Community Partners"}</h1>
            <p className="text-sm text-gray-500 mb-6">{editingSpotlight ? "Update your listing details below." : "Free listing in the rotating Community Partner pool; appearances are not guaranteed. Guaranteed dates come with a package or campaign. Your logo also feeds the homepage marquee, upload a good one."}</p>

            {renderUpgradeBoxes(editingSpotlight ?? profile.spotlights.find((x) => ["pending", "approved", "active"].includes(x.status)))}

            {sSuccess ? (
              <div className="bg-green-50 border border-green-100 rounded-xl p-6 text-center">
                <p className="text-green-800 font-semibold mb-1">Listing submitted!</p>
                <p className="text-sm text-green-600">It&apos;s live in the rotation now.</p>
                <button onClick={() => { setSSuccess(false); setView("overview"); }} className="mt-4 text-sm text-green-700 underline">
                  Back to portal
                </button>
              </div>
            ) : (
              <form onSubmit={submitSpotlight} className="space-y-4 bg-white rounded-xl border border-gray-200 p-6">
                {!editingSpotlight && profile.spotlights.some((s) => ["pending", "approved", "active"].includes(s.status)) && (
                  <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
                    <p className="text-sm text-amber-800 font-semibold">You already have a business listing.</p>
                    <p className="text-xs text-amber-700 mt-0.5">Submitting this form will not create a second one. To change your listing, edit the one you have:</p>
                    <button
                      type="button"
                      onClick={() => {
                        const s = profile.spotlights.find((x) => ["pending", "approved", "active"].includes(x.status));
                        if (s) {
                          setEditingSpotlight(s);
                          setSForm(listingFormFrom(s, profile));
                          setSError(""); setSNotice("");
                        }
                      }}
                      className="mt-2 text-xs font-semibold text-amber-800 underline"
                    >
                      Edit my existing listing
                    </button>
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Business Name *</label>
                  <input type="text" value={sForm.businessName} onChange={(e) => setSForm((f) => ({ ...f, businessName: e.target.value }))} required
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">
                    Logo <span className="font-normal text-gray-400">(shows in the newsletter and the homepage marquee)</span>
                  </label>
                  <div className="flex gap-2">
                    <UrlInput value={sForm.logoUrl} onChange={(val) => setSForm((f) => ({ ...f, logoUrl: val }))} placeholder="https://... or upload below"
                      className="flex-1 px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                    <input ref={sFileRef} type="file" accept="image/*" className="hidden"
                      onChange={(e) => { const f = e.target.files?.[0]; if (f) handleImageUpload(f, setSUploading, (url) => setSForm((fm) => ({ ...fm, logoUrl: url })), setSError); }} />
                    <label onClick={() => sFileRef.current?.click()}
                      className={`cursor-pointer flex items-center gap-1 px-3 py-2 border border-gray-200 rounded-lg text-xs font-medium text-gray-600 hover:bg-gray-50 whitespace-nowrap ${sUploading ? "opacity-60 pointer-events-none" : ""}`}>
                      {sUploading ? "Uploading…" : "Upload"}
                    </label>
                  </div>
                  {sForm.logoUrl && (
                    <div className="mt-2 flex items-center gap-3">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={sForm.logoUrl} alt="Logo preview" className="h-14 w-14 object-contain rounded-lg bg-gray-50 border border-gray-100" />
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">About Your Business * <span className="font-normal text-gray-400">({sForm.description.length}/300)</span></label>
                  <textarea value={sForm.description} onChange={(e) => setSForm((f) => ({ ...f, description: e.target.value }))} required rows={3} maxLength={300}
                    placeholder="1-2 sentences about what you do and why readers should visit."
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500 resize-none" />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Directory Category</label>
                  <select value={sForm.category} onChange={(e) => setSForm((f) => ({ ...f, category: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500 bg-white">
                    <option value="">No category yet</option>
                    {PARTNER_CATEGORIES.map((c) => (
                      <option key={c.slug} value={c.slug}>{c.label}</option>
                    ))}
                  </select>
                  <p className="text-xs text-gray-400 mt-1">Where your business appears in the Community Partners directory.</p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1">Button Label</label>
                    <input type="text" value={sForm.ctaLabel} onChange={(e) => setSForm((f) => ({ ...f, ctaLabel: e.target.value }))}
                      className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1">Website / CTA Link *</label>
                    <UrlInput value={sForm.ctaUrl} onChange={(val) => setSForm((f) => ({ ...f, ctaUrl: val }))} required placeholder="https://"
                      className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                  </div>
                </div>

                <div className="border-t border-gray-100 pt-4 space-y-4">
                  <p className="text-sm font-bold text-gray-900">Your directory page <span className="font-normal text-gray-400">(all optional, free)</span></p>
                  <div className="border border-green-100 bg-green-50 rounded-xl px-4 py-3">
                    <p className="text-sm font-semibold text-gray-900">Fill this in from your website</p>
                    <p className="text-xs text-gray-600 mt-0.5 mb-2">We will read your site and fill the blank fields below. You review and edit before saving.</p>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input value={autoUrl} onChange={(e) => setAutoUrl(e.target.value)} placeholder={sForm.ctaUrl || "yourbusiness.com"} className="flex-1 px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white" />
                      <button type="button" onClick={runAutofill} disabled={autoBusy} className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-green-700 hover:bg-green-800 disabled:opacity-50 text-white rounded-lg font-semibold text-sm">
                        <svg className={`w-4 h-4 ${autoBusy ? "animate-spin" : ""}`} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l1.8 5.6L19 9l-5.2 1.4L12 16l-1.8-5.6L5 9l5.2-1.4L12 2zM19 14l.9 2.6L22.5 17.5l-2.6.9L19 21l-.9-2.6-2.6-.9 2.6-.9L19 14zM5 15l.7 2 2 .7-2 .7L5 20.5l-.7-2.1-2-.7 2-.7L5 15z"/></svg>
                        {autoBusy ? "Reading your website..." : "Auto-fill"}
                      </button>
                    </div>
                    {autoError && <p className="text-sm text-red-600 mt-2">{autoError}</p>}
                    {autoNotice && <p className="text-sm text-green-800 mt-2">{autoNotice}</p>}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div><label className="block text-xs font-semibold text-gray-600 mb-1">Listing URL slug</label>
                      <input value={sForm.slug} onChange={(e) => setSForm((f) => ({ ...f, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-") }))} placeholder="your-business-name" className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm" /></div>
                    <div><label className="block text-xs font-semibold text-gray-600 mb-1">Public phone</label>
                      <input value={sForm.publicPhone} onChange={(e) => setSForm((f) => ({ ...f, publicPhone: e.target.value }))} placeholder="Shown on your listing" className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm" /></div>
                  </div>
                  <div><label className="block text-xs font-semibold text-gray-600 mb-1">Cover photo</label>
                    <div className="flex gap-2"><UrlInput value={sForm.coverUrl} onChange={(val) => setSForm((f) => ({ ...f, coverUrl: val }))} placeholder="https://... or upload" className="flex-1 px-3 py-2 border border-gray-200 rounded-lg text-sm" />
                    <label className="cursor-pointer px-3 py-2 border border-gray-200 rounded-lg text-xs font-medium text-gray-600 hover:bg-gray-50">Upload<input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleImageUpload(f, setSUploading, (url) => setSForm((fm) => ({ ...fm, coverUrl: url })), setSError); }} /></label></div>
                    {sForm.coverUrl && <img src={sForm.coverUrl} alt="Cover preview" className="mt-2 h-24 w-full object-cover rounded-lg" />}</div>
                  <div><label className="block text-xs font-semibold text-gray-600 mb-1">Gallery photos <span className="font-normal text-gray-400">(one image link per line, up to 8)</span></label>
                    <textarea value={sForm.gallery} onChange={(e) => setSForm((f) => ({ ...f, gallery: e.target.value }))} rows={3} className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm" />
                    <label className="inline-block mt-1 cursor-pointer px-3 py-2 border border-gray-200 rounded-lg text-xs font-medium text-gray-600 hover:bg-gray-50">Upload a gallery photo<input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleImageUpload(f, setSUploading, (url) => setSForm((fm) => ({ ...fm, gallery: [fm.gallery, url].filter(Boolean).join("\n") })), setSError); }} /></label></div>
                  <div><label className="block text-xs font-semibold text-gray-600 mb-1">Long about</label>
                    <textarea value={sForm.aboutLong} onChange={(e) => setSForm((f) => ({ ...f, aboutLong: e.target.value }))} rows={5} maxLength={4000} placeholder="Tell your story. This is the main text on your directory page." className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm" /></div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div><label className="block text-xs font-semibold text-gray-600 mb-1">Offerings <span className="font-normal text-gray-400">(one per line)</span></label>
                      <textarea value={sForm.offerings} onChange={(e) => setSForm((f) => ({ ...f, offerings: e.target.value }))} rows={4} className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm" /></div>
                    <div><label className="block text-xs font-semibold text-gray-600 mb-1">Hours <span className="font-normal text-gray-400">(one per line)</span></label>
                      <textarea value={sForm.hours} onChange={(e) => setSForm((f) => ({ ...f, hours: e.target.value }))} rows={4} placeholder={"Monday: 9 AM - 5 PM"} className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm" /></div>
                  </div>
                  <div><label className="block text-xs font-semibold text-gray-600 mb-1">Address</label>
                    <input value={sForm.address} onChange={(e) => setSForm((f) => ({ ...f, address: e.target.value }))} className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm" /></div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div><label className="block text-xs font-semibold text-gray-600 mb-1">Facebook link</label>
                      <UrlInput value={sForm.facebookUrl} onChange={(val) => setSForm((f) => ({ ...f, facebookUrl: val }))} placeholder="https://" className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm" /></div>
                    <div><label className="block text-xs font-semibold text-gray-600 mb-1">Instagram link</label>
                      <UrlInput value={sForm.instagramUrl} onChange={(val) => setSForm((f) => ({ ...f, instagramUrl: val }))} placeholder="https://" className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm" /></div>
                  </div>
                  <div><label className="block text-xs font-semibold text-gray-600 mb-1">Current offer</label>
                    <input value={sForm.currentOffer} onChange={(e) => setSForm((f) => ({ ...f, currentOffer: e.target.value }))} placeholder="e.g. Free estimates this month" className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm" /></div>
                  <div><label className="block text-xs font-semibold text-gray-600 mb-2">Badges</label>
                    <div className="flex flex-wrap gap-3">{DIRECTORY_BADGES.map((b) => {
                      const active = sForm.badges.split(",").indexOf(b.slug) >= 0;
                      return <label key={b.slug} className="flex items-center gap-1.5 text-sm text-gray-700"><input type="checkbox" checked={active} onChange={() => setSForm((f) => { const cur = f.badges.split(",").filter(Boolean); const next = active ? cur.filter((x) => x !== b.slug) : cur.concat([b.slug]); return { ...f, badges: next.join(",") }; })} />{b.label}</label>;
                    })}</div></div>
                </div>

                {sNotice && <p className="text-sm text-green-700 bg-green-50 border border-green-100 rounded-lg px-3 py-2">{sNotice}</p>}
                {sError && <p className="text-sm text-red-600">{sError}</p>}

                <div className="border-t border-gray-100 pt-4">
                  <button type="button" onClick={() => setSShowPreview((v) => !v)}
                    className="flex items-center gap-1.5 text-sm font-medium text-green-700 hover:text-green-800 mb-3">
                    <svg className={`w-4 h-4 transition-transform ${sShowPreview ? "rotate-90" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                    </svg>
                    {sShowPreview ? "Hide preview" : "Preview how it looks in the newsletter"}
                  </button>
                  {sShowPreview && (
                    <div className="mb-4">
                      <SponsorPreview data={{ type: "spotlight", businessName: sForm.businessName, logoUrl: sForm.logoUrl || undefined, description: sForm.description, ctaLabel: sForm.ctaLabel, ctaUrl: sForm.ctaUrl }} />
                    </div>
                  )}
                </div>

                <button type="submit" disabled={sSubmitting}
                  className="w-full bg-green-700 hover:bg-green-800 disabled:opacity-50 text-white font-semibold py-2.5 rounded-xl text-sm transition-colors">
                  {sSubmitting ? (editingSpotlight ? "Saving…" : "Submitting…") : (editingSpotlight ? "Save Changes" : "Submit Listing")}
                </button>
              </form>
            )}
          </div>
        )}

        {/* BOOK A WEEK */}
        {view === "booking" && (
          <div>
            <h1 className="text-2xl font-bold text-gray-900 mb-1">Book a Campaign</h1>
            <p className="text-sm text-gray-500 mb-6">Your details are pre-filled from your profile. Pick a week and check out — under a minute.</p>

            <div className="mb-5">
              <label className="block text-xs font-semibold text-gray-600 mb-2">Campaign</label>
              <div className="grid grid-cols-1 gap-2">
                {(["standard"] as WeekTier[]).map((t) => (
                  <button key={t} type="button" onClick={() => setBookTier(t)}
                    className={`p-3 rounded-xl border text-left transition-colors ${bookTier === t ? "border-green-500 bg-green-50" : "border-gray-200 hover:border-gray-300 bg-white"}`}>
                    <p className="text-sm font-semibold text-gray-800">{BOOK_TIER_META[t].label}</p>
                    <p className="text-xs text-gray-500 mt-0.5">{BOOK_TIER_META[t].price}</p>
                    <p className="text-xs text-gray-400 mt-0.5">{BOOK_TIER_META[t].blurb}</p>
                  </button>
                ))}
              </div>
            </div>

            <WeekBookingFlow
              key={bookTier}
              tier={bookTier}
              prefill={prefill}
              portalToken={token}
              suggestedWeek={suggestedWeek}
              onBack={() => { setView("overview"); setSuggestedWeek(null); }}
            />
          </div>
        )}

        {/* EDIT WEEK CREATIVE */}
        {view === "editWeek" && editingWeek && (
          <div>
            <h1 className="text-2xl font-bold text-gray-900 mb-1">Edit Your Ad</h1>
            <p className="text-sm text-gray-500 mb-6">
              {editingWeek.tier === "presenting" ? "Presenting Sponsor (legacy week)" : "7-Issue Featured Campaign"} · {editingWeek.weekLabel}
              {editingWeek.chadWritesCopy && !editingWeek.finalAdCopy && (
                <span className="block mt-1 text-xs text-amber-700">Chad is writing your ad copy — you can update the logo, description, and website below.</span>
              )}
            </p>

            {wSaved && (
              <div className="bg-green-50 border border-green-200 rounded-xl p-3 mb-5 text-sm text-green-800">
                Saved! Your updated creative will run that week.
              </div>
            )}

            <form onSubmit={saveCreative} className="space-y-4 bg-white rounded-xl border border-gray-200 p-6">
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">Logo</label>
                <div className="flex gap-2 items-center">
                  <input ref={wFileRef} type="file" accept="image/png,image/jpeg" className="hidden"
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) handleImageUpload(f, setWUploading, (url) => setWForm((fm) => ({ ...fm, logoUrl: url })), setWError); }} />
                  {wForm.logoUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={wForm.logoUrl} alt="Logo preview" className="h-12 w-12 object-contain rounded-lg bg-gray-50 border border-gray-100" />
                  )}
                  <button type="button" onClick={() => wFileRef.current?.click()} disabled={wUploading}
                    className="px-3 py-2 border border-gray-200 rounded-lg text-xs font-medium text-gray-600 hover:bg-gray-50">
                    {wUploading ? "Uploading…" : wForm.logoUrl ? "Replace logo" : "Upload logo"}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">What should readers know about your business?</label>
                <textarea value={wForm.aboutText} onChange={(e) => setWForm((f) => ({ ...f, aboutText: e.target.value }))} rows={4}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500 resize-none" />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">Website <span className="text-gray-400 font-normal">(optional)</span></label>
                <UrlInput value={wForm.website} onChange={(val) => setWForm((f) => ({ ...f, website: val }))} placeholder="https://"
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
              </div>

              {wError && <p className="text-sm text-red-600">{wError}</p>}

              <div className="border-t border-gray-100 pt-4">
                <button type="button" onClick={() => setWShowPreview((v) => !v)}
                  className="flex items-center gap-1.5 text-sm font-medium text-green-700 hover:text-green-800 mb-3">
                  <svg className={`w-4 h-4 transition-transform ${wShowPreview ? "rotate-90" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                  </svg>
                  {wShowPreview ? "Hide preview" : "Preview how it looks in the newsletter"}
                </button>
                {wShowPreview && (
                  <div className="mb-4">
                    <SponsorPreview data={
                      editingWeek.tier === "presenting"
                        ? { type: "presenting", businessName: editingWeek.businessName, imageUrl: wForm.logoUrl || undefined, headline: editingWeek.businessName, body: editingWeek.finalAdCopy || wForm.aboutText, ctaLabel: "Learn More", ctaUrl: wForm.website || undefined }
                        : { type: "in_article", imageUrl: wForm.logoUrl || undefined, headline: editingWeek.businessName, body: editingWeek.finalAdCopy || wForm.aboutText, ctaLabel: "Learn More", ctaUrl: wForm.website || undefined }
                    } />
                  </div>
                )}
              </div>

              <button type="submit" disabled={wSaving || wUploading}
                className="w-full bg-green-700 hover:bg-green-800 disabled:opacity-50 text-white font-semibold py-2.5 rounded-xl text-sm transition-colors">
                {wSaving ? "Saving…" : "Save Changes"}
              </button>
              <p className="text-xs text-gray-400 text-center">Creative locks 24 hours before your week starts.</p>
            </form>
          </div>
        )}

        {/* BILLING */}
        {view === "billing" && (
          <div>
            <h1 className="text-2xl font-bold text-gray-900 mb-1">Payment History</h1>
            <p className="text-sm text-gray-500 mb-6">Every payment for your sponsorships, with receipts.</p>

            {billingLoading && <p className="text-sm text-gray-500 py-8 text-center">Loading payments…</p>}
            {billingError && <p className="text-sm text-red-600 py-4">{billingError}</p>}
            {!billingLoading && !billingError && payments && payments.length === 0 && (
              <p className="text-sm text-gray-500 py-8 text-center">No payments yet. Package invoices and campaign receipts will show here.</p>
            )}
            {!billingLoading && !billingError && payments && payments.length > 0 && (
              <div className="bg-white rounded-xl border border-gray-200 divide-y divide-gray-100">
                {payments.map((p) => (
                  <div key={p.id} className="p-4 flex items-center gap-4">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-gray-800">{p.weekLabel}</p>
                      <p className="text-xs text-gray-400">
                        {p.tierLabel} · {new Date(p.paidAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}
                      </p>
                    </div>
                    <p className="text-sm font-semibold text-gray-800">{formatMoney(p.amountCents)}</p>
                    {p.receiptUrl ? (
                      <a href={p.receiptUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-green-700 hover:underline font-medium shrink-0">
                        Receipt ↗
                      </a>
                    ) : (
                      <span className="text-xs text-gray-300 shrink-0">Paid</span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* PROFILE EDIT */}
        {view === "profile" && (
          <div>
            <h1 className="text-2xl font-bold text-gray-900 mb-1">Edit Profile</h1>
            <p className="text-sm text-gray-500 mb-6">Update your business name and contact information.</p>
            <form onSubmit={saveProfile} className="space-y-4 bg-white rounded-xl border border-gray-200 p-6">
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">Business Name *</label>
                <input
                  type="text"
                  value={pForm.businessName}
                  onChange={(e) => setPForm((f) => ({ ...f, businessName: e.target.value }))}
                  required
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">Contact Name *</label>
                <input
                  type="text"
                  value={pForm.contactName}
                  onChange={(e) => setPForm((f) => ({ ...f, contactName: e.target.value }))}
                  required
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">Personal cell for text updates <span className="font-normal text-gray-400">(optional, private)</span></label>
                <input
                  type="tel"
                  autoComplete="tel"
                  placeholder="(217) 555-0123"
                  value={pForm.personalCell}
                  onChange={(e) => setPForm((f) => ({ ...f, personalCell: e.target.value }))}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                />
                <p className="text-[11px] text-gray-400 mt-1">Never shown on your listing. This is separate from your public phone.</p>
                <label className="flex items-start gap-2.5 mt-2 cursor-pointer">
                  <input type="checkbox" checked={pForm.textingOptIn} onChange={(e) => setPForm((f) => ({ ...f, textingOptIn: e.target.checked }))}
                    className="mt-0.5 h-4 w-4 accent-green-700" />
                  <span className="text-sm text-gray-800">
                    <span className="font-semibold">Yes, text me updates about my listing</span>
                    <br />
                    <span className="text-xs text-gray-500">Optional. Uncheck this and we won&apos;t text you.</span>
                  </span>
                </label>
              </div>
              {pError && <p className="text-sm text-red-600">{pError}</p>}
              <div className="flex items-center gap-3">
                <button
                  type="submit"
                  disabled={pSaving}
                  className="bg-green-700 hover:bg-green-800 disabled:opacity-50 text-white font-semibold px-6 py-2.5 rounded-xl text-sm transition-colors"
                >
                  {pSaving ? "Saving…" : "Save Changes"}
                </button>
                {pSaved && <span className="text-sm text-green-600 font-medium">Saved!</span>}
              </div>
            </form>
          </div>
        )}

        {/* EVENT SUBMISSION FORM */}
        {view === "coupons" && (
          <div>
            <h1 className="text-2xl font-bold text-gray-900 mb-1">Coupons</h1>
            <p className="text-sm text-gray-500 mb-6">Free for Community Partners. Your coupon goes live in The Gist Deals immediately — no review, no waiting.</p>

            {cSuccess ? (
              <div className="bg-green-50 border border-green-100 rounded-xl p-6 text-center mb-6">
                <p className="text-green-800 font-semibold mb-1">Coupon is live!</p>
                <p className="text-sm text-green-600">Book holders can redeem it right now.</p>
                <div className="flex gap-3 justify-center mt-4">
                  <button onClick={() => setCSuccess(false)} className="text-sm text-green-700 underline">Add another coupon</button>
                  <button onClick={() => { setCSuccess(false); setView("overview"); }} className="text-sm text-gray-500 underline">Back to portal</button>
                </div>
              </div>
            ) : (
              <form onSubmit={submitCoupon} className="space-y-4 bg-white rounded-xl border border-gray-200 p-6 mb-6">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Coupon Title * <span className="font-normal text-gray-400">(80 characters max)</span></label>
                  <input type="text" required maxLength={80} value={cForm.title} onChange={(e) => setCForm((f) => ({ ...f, title: e.target.value }))}
                    placeholder="e.g. 10% off any sandwich"
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Description <span className="font-normal text-gray-400">(optional)</span></label>
                  <textarea value={cForm.description} onChange={(e) => setCForm((f) => ({ ...f, description: e.target.value }))} rows={2}
                    placeholder="What does the customer get?"
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500 resize-none" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Terms <span className="font-normal text-gray-400">(optional — exclusions, expiry, fine print)</span></label>
                  <textarea value={cForm.terms} onChange={(e) => setCForm((f) => ({ ...f, terms: e.target.value }))} rows={2}
                    placeholder="e.g. One per visit. Expires 12/31/2026. Not valid with other offers."
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500 resize-none" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-2">How often can each customer use it?</label>
                  <div className="inline-flex rounded-lg border border-gray-200 overflow-hidden">
                    {(["daily", "weekly", "monthly"] as const).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setCForm((f) => ({ ...f, refreshInterval: opt }))}
                        className={`px-4 py-2 text-sm capitalize ${cForm.refreshInterval === opt ? "bg-green-700 text-white font-semibold" : "bg-white text-gray-600"}`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                  <p className="text-xs text-gray-400 mt-1">Refreshes automatically — one use per customer per {cForm.refreshInterval === "daily" ? "day" : cForm.refreshInterval === "weekly" ? "week" : "month"}.</p>
                </div>
                {cError && <p className="text-sm text-red-600">{cError}</p>}
                <button type="submit" disabled={cSubmitting}
                  className="w-full bg-green-700 hover:bg-green-800 disabled:opacity-50 text-white font-semibold py-2.5 rounded-xl text-sm transition-colors">
                  {cSubmitting ? "Publishing…" : "Publish Coupon"}
                </button>
              </form>
            )}

            <h2 className="text-lg font-bold text-gray-900 mb-3">Your coupons</h2>
            {coupons === null ? (
              <p className="text-sm text-gray-400">Loading…</p>
            ) : coupons.length === 0 ? (
              <p className="text-sm text-gray-400">No coupons yet. Publish your first one above.</p>
            ) : (
              <div className="space-y-3">
                {coupons.map((c) => (
                  <div key={c.id} className={`bg-white rounded-xl border p-4 flex items-start justify-between gap-4 ${c.active ? "border-gray-200" : "border-gray-200 opacity-60"}`}>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-sm font-semibold text-gray-800">{c.title}</p>
                        <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${c.active ? "bg-green-50 text-green-700" : "bg-gray-100 text-gray-500"}`}>
                          {c.active ? "Live" : "Paused"}
                        </span>
                        <span className="text-xs text-gray-400">{c.refreshInterval ? `Refreshes ${c.refreshInterval}` : c.maxRedemptions ? `${c.maxRedemptions} redemptions` : "Unlimited"}</span>
                      </div>
                      {c.description && <p className="text-sm text-gray-500 mt-1">{truncateWords(c.description, 140)}</p>}
                    </div>
                    <div className="flex gap-2 shrink-0">
                      <button onClick={() => toggleCouponActive(c)} disabled={cToggling === c.id}
                        className="text-sm px-3 py-1 border rounded-lg disabled:opacity-50">
                        {cToggling === c.id ? "…" : c.active ? "Pause" : "Activate"}
                      </button>
                      <button onClick={() => deleteCoupon(c)} className="text-sm px-3 py-1 border border-red-200 text-red-600 rounded-lg">
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <h2 className="text-lg font-bold text-gray-900 mb-3 mt-8">Recent redemptions</h2>
            {couponRedemptions === null ? (
              <p className="text-sm text-gray-400">Loading…</p>
            ) : couponRedemptions.length === 0 ? (
              <p className="text-sm text-gray-400">No redemptions yet. When someone redeems one of your coupons, it shows up here.</p>
            ) : (
              <div className="space-y-2">
                {couponRedemptions.map((r) => (
                  <div key={r.id} className="bg-white rounded-xl border border-gray-200 p-3 text-sm">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="font-semibold text-gray-800">{r.couponTitle}</p>
                      <p className="text-xs text-gray-400 shrink-0">{new Date(r.redeemedAt).toLocaleString()}</p>
                    </div>
                    <p className="text-xs text-gray-500 mt-0.5">{r.buyerEmail}</p>
                    {r.notes && <p className="text-xs text-gray-600 mt-1 italic">“{r.notes}”</p>}
                  </div>
                ))}
              </div>
            )}
            <button onClick={() => { setCSuccess(false); setView("overview"); }} className="mt-6 text-sm text-gray-500 underline">Back to portal</button>
          </div>
        )}

        {view === "deals" && (
          <div>
            <h1 className="text-2xl font-bold text-gray-900 mb-1">Your Deals</h1>
            <p className="text-sm text-gray-500 mb-6">Post weekly or monthly deals — they show up in the Deals Book under your own business section, just like Target or Aldi. Goes live immediately.</p>

            {dSuccess ? (
              <div className="bg-green-50 border border-green-100 rounded-xl p-6 text-center mb-6">
                <p className="text-green-800 font-semibold mb-1">Deal is live!</p>
                <p className="text-sm text-green-600">Book holders can see it right now.</p>
                <div className="flex gap-3 justify-center mt-4">
                  <button onClick={() => setDSuccess(false)} className="text-sm text-green-700 underline">Post another deal</button>
                  <button onClick={() => { setDSuccess(false); setView("overview"); }} className="text-sm text-gray-500 underline">Back to portal</button>
                </div>
              </div>
            ) : (
              <form onSubmit={submitSDeal} className="space-y-4 bg-white rounded-xl border border-gray-200 p-6 mb-6">
                {dError && <p className="text-sm text-red-600">{dError}</p>}
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Deal title * <span className="font-normal text-gray-400">(120 characters max)</span></label>
                  <input type="text" required maxLength={120} value={dForm.title} onChange={(e) => setDForm((f) => ({ ...f, title: e.target.value }))}
                    placeholder="e.g. 20% off all pizzas this week"
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Price <span className="font-normal text-gray-400">(optional)</span></label>
                  <input type="text" maxLength={40} value={dForm.price} onChange={(e) => setDForm((f) => ({ ...f, price: e.target.value }))}
                    placeholder="e.g. $9.99"
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Details <span className="font-normal text-gray-400">(optional)</span></label>
                  <textarea value={dForm.description} onChange={(e) => setDForm((f) => ({ ...f, description: e.target.value }))} rows={2}
                    placeholder="Anything shoppers should know — exclusions, fine print…"
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500 resize-none" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-2">How long should it run?</label>
                  <div className="inline-flex rounded-lg border border-gray-200 overflow-hidden">
                    {(["weekly", "monthly"] as const).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setDForm((f) => ({ ...f, cadence: opt }))}
                        className={`px-4 py-2 text-sm capitalize ${dForm.cadence === opt ? "bg-green-700 text-white font-semibold" : "bg-white text-gray-600"}`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                  <p className="text-xs text-gray-400 mt-1">
                    {dForm.cadence === "weekly" ? "Stays live for 7 days." : "Stays live for 30 days."} You can remove it anytime.
                  </p>
                </div>
                <button type="submit" disabled={dSubmitting} className="px-5 py-2 rounded-lg bg-green-700 text-white font-bold text-sm disabled:opacity-50">
                  {dSubmitting ? "Posting…" : "Post deal"}
                </button>
              </form>
            )}

            <h2 className="text-lg font-bold text-gray-900 mb-3">Your live deals</h2>
            {sDeals === null ? (
              <p className="text-sm text-gray-400">Loading…</p>
            ) : sDeals.length === 0 ? (
              <p className="text-sm text-gray-400">No live deals yet. Post your first one above.</p>
            ) : (
              <div className="space-y-2 mb-6">
                {sDeals.map((d) => (
                  <div key={d.id} className="bg-white rounded-xl border border-gray-200 p-4 flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-gray-800">{d.title}
                        {d.price && <span className="font-bold"> · {d.price}</span>}
                      </p>
                      {d.summary && <p className="text-sm text-gray-500 mt-0.5">{d.summary}</p>}
                      {d.expiresAt && <p className="text-xs text-gray-400 mt-1">Runs until {new Date(d.expiresAt).toLocaleDateString()}</p>}
                    </div>
                    <button onClick={() => deleteSDeal(d.id)} className="text-sm px-3 py-1 border border-red-200 text-red-600 rounded-lg shrink-0">
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}

            <h2 className="text-lg font-bold text-gray-900 mb-3">Business logo</h2>
            <div className="bg-white rounded-xl border border-gray-200 p-4 mb-6">
              <p className="text-xs text-gray-500 mb-2">Shown next to your deals section in the Deals Book. Paste an image URL, or leave blank.</p>
              <div className="flex gap-2">
                <input type="url" value={dLogo} onChange={(e) => { setDLogo(e.target.value); setDLogoSaved(false); }}
                  placeholder="https://…"
                  className="flex-1 px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                <button onClick={saveDLogo} className="px-4 py-2 text-sm bg-green-700 text-white rounded-lg font-semibold">Save</button>
              </div>
              {dLogoSaved && <p className="text-xs text-green-600 mt-1">Logo saved.</p>}
            </div>

            <button onClick={() => { setDSuccess(false); setView("overview"); }} className="mt-2 text-sm text-gray-500 underline">Back to portal</button>
          </div>
        )}

        {view === "event" && (
          <div>
            <h1 className="text-2xl font-bold text-gray-900 mb-1">Submit an Event</h1>
            <p className="text-sm text-gray-500 mb-6">Free for Community Partners. We&apos;ll review and include it in an upcoming newsletter calendar block.</p>

            {eSuccess && eBoost ? (
              <BoardBoostPrompt
                title={eBoost.title}
                description={eBoost.description}
                linkUrl={eBoost.url}
                onDecline={() => setEBoost(null)}
              />
            ) : eSuccess ? (
              <div className="bg-green-50 border border-green-100 rounded-xl p-6 text-center">
                <p className="text-green-800 font-semibold mb-1">Event submitted!</p>
                <p className="text-sm text-green-600">We&apos;ll review it within 1-2 business days.</p>
                <div className="flex gap-3 justify-center mt-4">
                  <button onClick={() => setESuccess(false)} className="text-sm text-green-700 underline">Submit another event</button>
                  <button onClick={() => { setESuccess(false); setView("overview"); }} className="text-sm text-gray-500 underline">Back to portal</button>
                </div>
              </div>
            ) : (
              <form onSubmit={submitEvent} className="space-y-4 bg-white rounded-xl border border-gray-200 p-6">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Event Name *</label>
                  <input type="text" required value={eForm.title} onChange={(e) => setEForm((f) => ({ ...f, title: e.target.value }))}
                    placeholder="e.g. Decatur Farmers Market"
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1">Date *</label>
                    <input type="date" required value={eForm.eventDate} onChange={(e) => setEForm((f) => ({ ...f, eventDate: e.target.value }))}
                      className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">Start Time</label>
                      <input type="text" placeholder="7:00 PM" value={eForm.startTime} onChange={(e) => setEForm((f) => ({ ...f, startTime: e.target.value }))}
                        className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">End Time</label>
                      <input type="text" placeholder="9:00 PM" value={eForm.endTime} onChange={(e) => setEForm((f) => ({ ...f, endTime: e.target.value }))}
                        className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1">Location</label>
                    <input type="text" placeholder="Address or venue name" value={eForm.location} onChange={(e) => setEForm((f) => ({ ...f, location: e.target.value }))}
                      className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1">Cost</label>
                    <input type="text" placeholder="Free, $10, etc." value={eForm.cost} onChange={(e) => setEForm((f) => ({ ...f, cost: e.target.value }))}
                      className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Description <span className="font-normal text-gray-400">(optional)</span></label>
                  <textarea value={eForm.description} onChange={(e) => setEForm((f) => ({ ...f, description: e.target.value }))} rows={2}
                    placeholder="1-2 sentences about the event."
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500 resize-none" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Link <span className="font-normal text-gray-400">(more info / tickets, optional)</span></label>
                  <UrlInput placeholder="https://" value={eForm.url} onChange={(val) => setEForm((f) => ({ ...f, url: val }))}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                </div>
                {eError && <p className="text-sm text-red-600">{eError}</p>}
                <button type="submit" disabled={eSubmitting}
                  className="w-full bg-green-700 hover:bg-green-800 disabled:opacity-50 text-white font-semibold py-2.5 rounded-xl text-sm transition-colors">
                  {eSubmitting ? "Submitting…" : "Submit Event for Review"}
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function SponsorPortalPage() {
  return (
    <Suspense>
      <PortalContent />
    </Suspense>
  );
}

