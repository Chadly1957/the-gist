// Gist Decatur advertising packages (Phase 1, Dec 2026).
// Client-safe constants and copy shared by the sales page, application
// API, admin placement calendar, and newsletter renderer. Packages are
// Decatur only in Phase 1 and are sold by application, never by
// self-serve checkout, so placement capacity is checked before payment.

export type PackageKey = "local_visibility" | "customer_action" | "presenting_partner";

export interface PackageDef {
  key: PackageKey;
  // Public landing page slug under /sponsor/<slug>.
  slug: string;
  name: string;
  priceCents: number;
  goal: string;
  tagline: string;
  featuredPerMonth: number;
  compactPerMonth: number;
  starred: boolean;
  // Fulfillment automation entitlements (Dec 2026).
  refreshesPerMonth: number;
  campaignCount: number; // creative campaigns included
  variationsPerCampaign: number;
  monthlyReview: boolean;
  creative: string;
  refreshes: string;
  reporting: string;
  badge?: string;
  recommended?: boolean;
}

export const PACKAGES: PackageDef[] = [
  {
    key: "local_visibility",
    slug: "local-visibility",
    name: "Local Visibility",
    priceCents: 5900,
    goal: "Stay recognizable and easy to find.",
    tagline: "Stay on the local radar. Your listing spotlighted on its own in the newsletter each week, a premium directory listing, and an offer for new subscribers, all in one affordable monthly plan.",
    featuredPerMonth: 0,
    compactPerMonth: 4,
    starred: false,
    refreshesPerMonth: 1,
    campaignCount: 1,
    variationsPerCampaign: 1,
    monthlyReview: false,
    creative: "We lightly edit and format one message you supply.",
    refreshes: "One message update per month.",
    reporting: "Delivery dates and recorded advertiser-link clicks.",
  },
  {
    key: "customer_action",
    slug: "customer-action",
    name: "Customer Action",
    priceCents: 14900,
    goal: "Promote one offer, service, booking, or purchase.",
    tagline: "Give locals a reason to choose your business. We help shape one clear offer, promote it throughout the month, and track the response.",
    featuredPerMonth: 4,
    compactPerMonth: 4,
    starred: false,
    refreshesPerMonth: 1,
    campaignCount: 1,
    variationsPerCampaign: 2,
    monthlyReview: false,
    creative: "One campaign developed with you, with two message variations.",
    refreshes: "One campaign refresh per month.",
    reporting: "Delivery, recorded clicks, and agreed action tracking with one tracked link and/or redemption code.",
    badge: "Most popular",
    recommended: true,
  },
  {
    key: "presenting_partner",
    slug: "presenting-partner",
    name: "Presenting Partner",
    priceCents: 29900,
    goal: "Sustained prominence with recurring promotions.",
    tagline: "Become a familiar Gist partner. Regular featured promotions, daily recognition in the Community Partners block, and a protected category within the Presenting Partner program.",
    featuredPerMonth: 8,
    compactPerMonth: 4,
    starred: true,
    refreshesPerMonth: 2,
    campaignCount: 2,
    variationsPerCampaign: 2,
    monthlyReview: true,
    creative: "Up to two campaigns, with two message variations each.",
    refreshes: "Two campaign refreshes per month.",
    reporting: "Delivery, recorded clicks, agreed action tracking, and a 20-minute monthly review.",
    badge: "Two positions",
  },
];

export function packageByKey(key: string): PackageDef | null {
  return PACKAGES.find((p) => p.key === key) ?? null;
}

export function packageBySlug(slug: string): PackageDef | null {
  return PACKAGES.find((p) => p.slug === slug) ?? null;
}

// Inventory rules (Phase 1 defaults, Dec 14, 2026):
// - Calendar-month cycle. Package counts are per calendar month.
// - At most one featured ad and one solo spotlight listing per issue.
//   A solo spotlight listing is the client's Community Partner listing
//   spotlighted on its own in the newsletter (internal format: compact).
// - A client's featured and compact appearances land on different dates.
// - Starred Community Partners cap is 5 per city; a Presenting Partner
//   consumes one of the five. Presenting Partners cap at two initially.
export const PRESENTING_PACKAGE_CAP = 2;
// Welcome Offer Wall bonus queue: at most this many approved offers run
// at once (internal default, Chad can change it). One active offer per
// business; offers expire when the package ends.
export const OFFER_WALL_ACTIVE_CAP = 12;
// Creative assets are due this many business days before the first
// placement of the cycle.
export const ASSET_LEAD_BUSINESS_DAYS = 3;
// A pending package invoice holds its Presenting position, category, and
// Starred pool spot for this many days (invoices are due in 7).
export const PACKAGE_HOLD_DAYS = 10;
export const PACKAGE_REVIEW_BOOKING_URL =
  "https://calendar.app.google/wmKY9DkDbZxFk2Ah8";
export const FEATURED_WORD_LIMIT = 70;
export const COMPACT_WORD_LIMIT = 30;

export const PACKAGE_TERMS: string[] = [
  "Packages are Decatur only and start by application. We check the placement calendar and category before accepting payment, so we never sell inventory we do not have.",
  "Paid in advance for one calendar month. Cancel before the next renewal and benefits run through the paid period. A three-month working relationship is recommended, not required.",
  "Placement counts are exact: featured ads and solo spotlight listings are scheduled on separate dates, at most one of each per issue. Unused placements do not roll over.",
  "We guarantee the agreed placements, and correct or credit any placement we miss. We do not guarantee clicks, leads, customers, or return on investment.",
  "Creative includes one approval round per variation. Assets are due three business days before the first placement; a refresh is an offer or copy swap in the same format, not a rebuild.",
  "Action tracking uses one tracked link and/or one redemption code agreed at setup. Custom websites, funnels, photography, and video are not included.",
  "Every package keeps the free business listing and Premium Directory placement. A Welcome Offer Wall listing is included as a bonus when you have a suitable offer; it is shown to new subscribers after signup, not to the whole list.",
  "Category exclusivity applies only within the Presenting Partner program. Competitors may still buy other advertising, and paid placement never buys news coverage or endorsement.",
];

export function wordCount(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}
