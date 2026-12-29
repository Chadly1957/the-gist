// Converts template block JSON into a full HTML email string

import { preheaderHtml } from "./preheader";

export interface Block {
  id: string;
  type: "header" | "text" | "image" | "articles" | "divider" | "footer" | "button" | "spotlight" | "presenting_sponsor" | "presenting_logo_bar" | "presenting_spotlight" | "events" | "referral" | "poll" | "wordy" | "match" | "games" | "tip_jar" | "deals_signup" | "weather" | "product_spotlight" | "board" | "guide_spotlight" | "rewards" | "crossword" | "featured_ad" | "compact_reminder" | "plus_supporters";
  content: Record<string, unknown>;
}

export interface WordyData {
  puzzleNum: number;
  wordLength: number;
  appUrl: string;
}

export interface PollOptionData {
  id: string;
  label: string;
}

export interface PollData {
  pollId: string;
  appUrl: string;
  options: PollOptionData[];
}

export interface EventItem {
  title: string;
  description?: string | null;
  eventDate: string; // YYYY-MM-DD
  startTime?: string | null;
  endTime?: string | null;
  location?: string | null;
  url?: string | null;
  cost?: string | null;
}

export interface SpotlightItem {
  businessName: string;
  logoUrl?: string | null;
  description: string;
  ctaLabel: string;
  ctaUrl: string;
  starred?: boolean; // true only for Starred Community Board rows, pinned above the rotating five
}

// A live Gist Board post for the newsletter board section. Fields arrive
// already validated, but they are untrusted reader input, so renderBoard
// escapes them before interpolating into email HTML.
export interface BoardItem {
  id: string;
  title: string;
  description: string;
  category: string;
  linkUrl: string | null;
  contactInfo: string | null;
  displayName: string | null;
}

export function boardCategoryLabel(key: string): string {
  const labels: Record<string, string> = {
    for_sale: "For Sale",
    job: "Job",
    event: "Event",
    announcement: "Announcement",
    service: "Service",
    wanted: "Wanted",
  };
  return labels[key] ?? "Announcement";
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface PresentingSponsorItem {
  businessName: string;
  logoUrl?: string | null;
  headline: string;
  body: string;
  ctaUrl: string;
  ctaLabel: string;
  imageUrl?: string | null;
  presentingBlurb?: string | null;
}

// A presenting partner for the logo bar / rotating spotlight (from PresentingPartnership rows).
export interface PresentingPartnerItem {
  businessName: string;
  logoUrl?: string | null;
  website?: string | null;
  headline?: string | null;
  body?: string | null;
  ctaUrl?: string | null;
  ctaLabel?: string | null;
  imageUrl?: string | null;
}

// A single product chosen in the template editor for a product_spotlight
// block. Resolved server-side at send time (see resolveProductSpotlightItems
// in lib/products.ts); url is the product's public page on the workspace site.
export interface ProductSpotlightItem {
  name: string;
  tagline?: string | null;
  description?: string | null;
  priceCents: number;
  compareAtCents?: number | null;
  // Optional short note rendered right after the price in smaller muted
  // text (a guide's "one time · Free with The Gist Deals", the Deals
  // book's "a year · cancel anytime"). Absent for products, whose price
  // line renders exactly as before.
  priceNote?: string | null;
  imageUrl?: string | null;
  url: string;
  soldOut: boolean;
  // Units left for capped products (cap minus paid orders, resolved at
  // send time); null when the product has no quantity cap.
  remaining?: number | null;
}

// A single Deals guide chosen in the template editor for a guide_spotlight
// block. Resolved server-side at send time (see resolveGuideSpotlightItems
// in lib/minis.ts); url is the guide's public buy page on the workspace site.
export interface GuideSpotlightItem {
  title: string;
  question: string;
  priceCents: number;
  // Optional cover image (the guide's overall image), rendered as the
  // card's top image when set; absent/null renders exactly as before.
  imageUrl?: string | null;
  url: string;
}

// Callout booking (Dec 2026): a standalone listing card woven between
// articles on its scheduled date, outside Community Partners. Booked in
// Admin > Sponsors > Bookings as AdBooking type "callout", one per issue.
export interface CalloutItem {
  bookingId: string;
  businessName: string;
  headline: string;
  body: string;
  ctaUrl: string;
  ctaLabel: string;
  logoUrl?: string | null;
}

export interface InArticleAdItem {
  businessName: string;
  headline: string;
  body: string;
  ctaUrl: string;
  ctaLabel: string;
  imageUrl?: string | null;
}

// Package placements (Decatur packages Phase 1). One featured ad and
// one solo spotlight listing per issue (the client's Community Partner
// listing spotlighted on its own; internal format name: compact),
// scheduled on the manual placement
// calendar in Admin > Packages and rendered from PlacementEntry rows.
export interface PackagePlacementItem {
  businessName: string;
  headline?: string | null;
  body: string;
  ctaLabel?: string | null;
  ctaUrl?: string | null;
  imageUrl?: string | null;
}

export interface ArticleForRender {
  title: string;
  description: string;
  imageUrl: string | null;
  articleUrl: string;
  sourceName: string;
  publishedAt: Date | string;
}

// Passed by server callers only (e.g. the send route) so this module never
// has to import a Node-only signing implementation itself — it stays safe
// to bundle into client components that render live previews.
export interface TrackingConfig {
  baseUrl: string;
  sign: (url: string) => string;
}

/** Brand colors for the email. Primary drives accents, secondary drives the header and buttons. */
export interface ThemeColors {
  primary: string;
  secondary: string;
}

const DEFAULT_THEME: ThemeColors = { primary: "#16a34a", secondary: "#166534" };

// Type-only import: erased at compile time, so this module stays safe to
// bundle into client components that render live previews.
import type { WeatherSnapshot } from "./weather";
import { weatherHeaderUrl, type WeatherHeaderContext } from "./weather-header";

// The actual recipient id is substituted in after rendering, once per
// recipient, so the template only needs to be rendered once per send.
const RECIPIENT_PLACEHOLDER = "RIDPLACEHOLDER";

function trackedUrl(
  tracking: TrackingConfig | undefined,
  url: string,
  type: string,
  label?: string,
  boardPostId?: string,
  adBookingId?: string
): string {
  if (!tracking || !url) return url;
  const params = new URLSearchParams({
    r: RECIPIENT_PLACEHOLDER,
    u: url,
    t: type,
    s: tracking.sign(url),
  });
  if (label) params.set("l", label);
  if (boardPostId) params.set("b", boardPostId);
  if (adBookingId) params.set("a", adBookingId);
  return `${tracking.baseUrl}/api/track/click?${params.toString()}`;
}

const EMAIL_STYLES = `
  body { margin: 0; padding: 0; background: #f5f5f5; font-family: Georgia, serif; }
  .wrapper { max-width: 600px; margin: 0 auto; background: #ffffff; }
  .header { background: #166534; padding: 32px 40px; text-align: center; }
  .header h1 { color: #ffffff; margin: 0; font-size: 28px; font-family: Georgia, serif; letter-spacing: -0.5px; }
  .header .subtitle { color: #bbf7d0; margin: 6px 0 0; font-size: 14px; font-family: sans-serif; }
  .header .date { color: #86efac; margin: 4px 0 0; font-size: 12px; font-family: sans-serif; }
  .block { padding: 24px 40px; }
  .text-block p { color: #1f2937; font-size: 16px; line-height: 1.7; margin: 0 0 12px; }
  .section-label { font-family: sans-serif; font-size: 11px; font-weight: 700; letter-spacing: 1.5px; text-transform: uppercase; color: #6b7280; margin-bottom: 16px; padding-bottom: 8px; border-bottom: 2px solid #e5e7eb; }
  .article-card { display: block; margin-bottom: 24px; border: 1px solid #e5e7eb; border-radius: 8px; overflow: hidden; text-decoration: none; }
  .article-img { width: 100%; height: 180px; object-fit: cover; display: block; }
  .article-img-placeholder { width: 100%; height: 120px; background: #f3f4f6; display: block; }
  .article-body { padding: 16px; }
  .article-source { font-family: sans-serif; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 1px; color: #16a34a; margin-bottom: 6px; }
  .article-title { font-size: 18px; font-weight: 700; color: #111827; margin: 0 0 8px; font-family: Georgia, serif; line-height: 1.3; }
  .article-desc { font-size: 14px; color: #4b5563; line-height: 1.6; margin: 0 0 12px; font-family: sans-serif; }
  .read-more { display: inline-block; background: #166534; color: #ffffff !important; padding: 8px 18px; border-radius: 4px; text-decoration: none; font-size: 13px; font-family: sans-serif; font-weight: 600; }
  .divider { border: none; border-top: 1px solid #e5e7eb; margin: 8px 0; }
  .image-block img { max-width: 100%; height: auto; border-radius: 6px; display: block; }
  .button-block { text-align: center; padding: 24px 40px; }
  .cta-button { display: inline-block; background: #166534; color: #ffffff !important; padding: 14px 28px; border-radius: 6px; text-decoration: none; font-size: 16px; font-family: sans-serif; font-weight: 700; }
  .footer { background: #f9fafb; padding: 24px 40px; text-align: center; }
  .footer p { color: #9ca3af; font-size: 12px; font-family: sans-serif; margin: 4px 0; }
  .footer a { color: #6b7280; }
`;

function renderHeader(content: Record<string, unknown>): string {
  const date = String(content.date || "").replace(
    "{{DATE}}",
    new Date().toLocaleDateString("en-US", {
      weekday: "long", year: "numeric", month: "long", day: "numeric",
    })
  );
  return `
    <div class="header">
      <h1>${content.title || "The Gist"}</h1>
      ${content.subtitle ? `<p class="subtitle">${content.subtitle}</p>` : ""}
      ${date ? `<p class="date">${date}</p>` : ""}
    </div>`;
}

function renderText(content: Record<string, unknown>): string {
  return `<div class="block text-block">${content.html || ""}</div>`;
}

function renderImage(
  content: Record<string, unknown>,
  weatherData?: WeatherSnapshot,
  weatherHeader?: WeatherHeaderContext
): string {
  if (!content.url) return "";
  // Weather header: swap in today's animated GIF when this block opted
  // in and the workspace has GIFs. Any miss (no weather fetch, city
  // without GIFs) keeps the image Chad set, so the header never breaks.
  const isWeatherHeader = content.weatherHeader === true || content.weatherHeader === "true";
  const weatherSrc = isWeatherHeader ? weatherHeaderUrl(weatherHeader, weatherData?.bucket) : null;
  const src = weatherSrc || String(content.url);
  const alt = String(content.alt || (weatherSrc ? "The Gist" : ""));
  const pt = Number(content.paddingTop ?? 0);
  const pr = Number(content.paddingRight ?? 0);
  const pb = Number(content.paddingBottom ?? 0);
  const pl = Number(content.paddingLeft ?? 0);
  const hasNoPadding = pt === 0 && pr === 0 && pb === 0 && pl === 0;
  const imgStyle = `width:100%;max-width:100%;height:auto;display:block;${hasNoPadding ? "" : "border-radius:6px;"}`;
  return `
    <div style="padding:${pt}px ${pr}px ${pb}px ${pl}px;">
      <img src="${src}" alt="${alt}"${weatherSrc ? ' width="600" height="161"' : ""} style="${imgStyle}" />
      ${content.caption ? `<p style="font-size:12px;color:#6b7280;margin:6px ${pl > 0 ? 0 : 4}px 0;font-family:sans-serif;">${content.caption}</p>` : ""}
    </div>`;
}

// Approved callout card: green border, CALLOUT eyebrow, logo block left,
// headline, a couple of sentences, one green CTA button. Fields are
// escaped (admin-entered copy, same as featured/compact placements).
function renderCallout(item: CalloutItem, tracking?: TrackingConfig): string {
  const ctaUrl = item.ctaUrl
    ? trackedUrl(tracking, item.ctaUrl, "callout", item.businessName, undefined, item.bookingId)
    : "";
  const name = escapeHtml(item.businessName);
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:2px solid #166534;border-radius:10px;margin-bottom:24px;background:#ffffff;">
      <tr>
        <td width="88" valign="top" style="padding:16px 0 16px 16px;">
          ${item.logoUrl
            ? `<img src="${escapeHtml(item.logoUrl)}" alt="${name}" width="72" height="72" style="display:block;width:72px;height:72px;border-radius:8px;object-fit:contain;border:1px solid #dcfce7;" />`
            : `<div style="width:72px;height:72px;border-radius:8px;background:#dcfce7;"></div>`}
        </td>
        <td valign="middle" style="padding:16px;">
          <div style="font-size:10px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#166534;font-family:sans-serif;margin-bottom:6px;">Callout</div>
          <div style="font-size:16px;font-weight:800;color:#111827;font-family:sans-serif;line-height:1.25;margin-bottom:6px;">${escapeHtml(item.headline || item.businessName)}</div>
          <div style="font-size:13px;color:#4b5563;line-height:1.55;font-family:sans-serif;margin-bottom:${ctaUrl ? "12px" : "0"};">${escapeHtml(item.body)}</div>
          ${ctaUrl ? `<a href="${ctaUrl}" style="display:inline-block;background:#166534;color:#ffffff;padding:8px 16px;border-radius:5px;text-decoration:none;font-size:13px;font-family:sans-serif;font-weight:700;">${escapeHtml(item.ctaLabel || "Learn More")}</a>` : ""}
        </td>
      </tr>
    </table>`;
}

function renderArticles(
  content: Record<string, unknown>,
  articles: ArticleForRender[],
  ads: InArticleAdItem[] = [],
  tracking?: TrackingConfig,
  callouts: CalloutItem[] = []
): string {
  if (articles.length === 0 && ads.length === 0 && callouts.length === 0) return "";

  const articleCards = articles.map((a) => {
    const cardUrl = trackedUrl(tracking, a.articleUrl, "article", a.title);
    return `
      <a href="${cardUrl}" class="article-card" style="display:block;margin-bottom:24px;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden;text-decoration:none;">
        ${a.imageUrl ? `<img src="${a.imageUrl}" alt="" class="article-img" style="width:100%;height:180px;object-fit:cover;display:block;" />` : `<div class="article-img-placeholder"></div>`}
        <div class="article-body" style="padding:16px;">
          <div class="article-source" style="font-family:sans-serif;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:1px;color:#16a34a;margin-bottom:6px;">${a.sourceName}</div>
          <div class="article-title" style="font-size:18px;font-weight:700;color:#111827;margin:0 0 8px;font-family:Georgia,serif;line-height:1.3;">${a.title}</div>
          <div class="article-desc" style="font-size:14px;color:#4b5563;line-height:1.6;margin:0 0 12px;font-family:sans-serif;">${a.description}</div>
          <a href="${cardUrl}" class="read-more" style="display:inline-block;background:#166534;color:#ffffff;padding:8px 18px;border-radius:4px;text-decoration:none;font-size:13px;font-family:sans-serif;font-weight:600;">Read More</a>
        </div>
      </a>`;
  });

  // Weave ads between articles at even intervals
  const combined: string[] = [];
  const interval = ads.length > 0 ? Math.ceil(articleCards.length / (ads.length + 1)) : articleCards.length;
  let adIdx = 0;
  // Callouts sit at a fixed spot, after the second article (or after the
  // last one in a short issue), independent of the ad interval math so
  // existing Standard ad positions never shift. One callout per issue is
  // enforced at booking time; any extras still render stacked here so a
  // paid placement is never silently dropped.
  const calloutAfter = Math.min(2, articleCards.length);
  articleCards.forEach((card, i) => {
    combined.push(card);
    if (i + 1 === calloutAfter) {
      for (const c of callouts) combined.push(renderCallout(c, tracking));
    }
    if (ads[adIdx] && (i + 1) % interval === 0) {
      combined.push(renderInArticleAd(ads[adIdx], tracking));
      adIdx++;
    }
  });
  if (articleCards.length === 0) {
    for (const c of callouts) combined.push(renderCallout(c, tracking));
  }
  while (adIdx < ads.length) { combined.push(renderInArticleAd(ads[adIdx++], tracking)); }

  return `
    <div class="block">
      ${content.label ? `<div class="section-label">${content.label}</div>` : ""}
      ${combined.join("")}
    </div>`;
}

function renderSpotlight(items: SpotlightItem[], tracking?: TrackingConfig): string {
  if (items.length === 0) return "";
  const cards = items.map((s) => {
    const ctaUrl = trackedUrl(tracking, s.ctaUrl, "spotlight", s.businessName);
    // Starred cards get a gold border and a STARRED PARTNER eyebrow so
    // readers can tell the paid pinned placement from the rotating five.
    const border = s.starred ? "#f59e0b" : "#e5e7eb";
    return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid ${border};border-radius:8px;margin-bottom:12px;">
      <tr>
        <td width="88" valign="top" style="padding:14px 0 14px 14px;">
          ${s.logoUrl
            ? `<img src="${s.logoUrl}" alt="${s.businessName}" width="72" height="72" style="display:block;width:72px;height:72px;border-radius:6px;object-fit:contain;border:1px solid #f3f4f6;" />`
            : `<div style="width:72px;height:72px;border-radius:6px;background:#f3f4f6;border:1px solid #e5e7eb;"></div>`}
        </td>
        <td valign="middle" style="padding:14px;">
          ${s.starred ? `<div style="font-size:10px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#b45309;font-family:sans-serif;margin-bottom:2px;">Starred Partner</div>` : ""}
          <div style="font-size:14px;font-weight:700;color:#111827;font-family:sans-serif;margin-bottom:4px;">${s.businessName}</div>
          <div style="font-size:13px;color:#4b5563;line-height:1.5;font-family:sans-serif;margin-bottom:10px;">${s.description}</div>
          <a href="${ctaUrl}" style="display:inline-block;background:#166534;color:#ffffff;padding:7px 14px;border-radius:4px;text-decoration:none;font-size:12px;font-family:sans-serif;font-weight:600;white-space:nowrap;">${s.ctaLabel}</a>
        </td>
      </tr>
    </table>`;
  }).join("");

  return `
    <div style="padding:20px 40px;">
      <div style="font-family:sans-serif;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#6b7280;margin-bottom:14px;padding-bottom:8px;border-bottom:2px solid #e5e7eb;">
        Community Partners
      </div>
      ${cards}
    </div>`;
}

// Gist Board: reader-posted classifieds, one compact row per live post.
// With no live posts it renders the invite instead of nothing, so every
// issue carries an easy way onto the board. The footer line advertises
// the board itself when posts exist.
function renderBoard(items: BoardItem[], tracking?: TrackingConfig): string {
  if (items.length === 0) {
    return `
    <div style="padding:20px 40px;">
      <div style="font-family:sans-serif;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#6b7280;margin-bottom:14px;padding-bottom:8px;border-bottom:2px solid #e5e7eb;">
        The Gist Board
      </div>
      <div style="font-size:13px;color:#4b5563;line-height:1.5;font-family:sans-serif;">
        Nothing on the board this week. Be the first to post.
      </div>
      <a href="{{APP_URL}}/board/post" style="display:inline-block;margin-top:12px;background:#166534;color:#ffffff;padding:10px 20px;border-radius:4px;text-decoration:none;font-size:13px;font-family:sans-serif;font-weight:600;">Post something — $5 per week</a>
    </div>`;
  }
  const rows = items.map((p) => {
    const title = escapeHtml(p.title);
    const description = escapeHtml(p.description);
    const category = escapeHtml(boardCategoryLabel(p.category));
    const byline = p.displayName ? `<div style="font-size:12px;color:#9ca3af;font-family:sans-serif;margin-top:6px;">Posted by ${escapeHtml(p.displayName)}</div>` : "";
    const contact = p.contactInfo ? `<div style="font-size:12px;color:#6b7280;font-family:sans-serif;margin-top:4px;">Contact: ${escapeHtml(p.contactInfo)}</div>` : "";
    const link = p.linkUrl
      ? `<a href="${trackedUrl(tracking, p.linkUrl, "board", p.title, p.id)}" style="display:inline-block;margin-top:8px;background:#166534;color:#ffffff;padding:6px 12px;border-radius:4px;text-decoration:none;font-size:12px;font-family:sans-serif;font-weight:600;">View →</a>`
      : "";
    return `
    <div style="border:1px solid #e5e7eb;border-radius:8px;padding:14px;margin-bottom:12px;">
      <div style="font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:#15803d;font-family:sans-serif;margin-bottom:4px;">${category}</div>
      <div style="font-size:14px;font-weight:700;color:#111827;font-family:sans-serif;">${title}</div>
      <div style="font-size:13px;color:#4b5563;line-height:1.5;font-family:sans-serif;margin-top:2px;">${description}</div>
      ${byline}
      ${contact}
      ${link}
    </div>`;
  }).join("");

  return `
    <div style="padding:20px 40px;">
      <div style="font-family:sans-serif;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#6b7280;margin-bottom:14px;padding-bottom:8px;border-bottom:2px solid #e5e7eb;">
        The Gist Board
      </div>
      ${rows}
      <div style="font-size:12px;color:#6b7280;font-family:sans-serif;margin-top:4px;">
        Got something to list? <a href="{{APP_URL}}/board/post" style="color:#15803d;font-weight:600;">Post it on the Board</a> — $5 per week.
      </div>
    </div>`;
}

function renderPresentingSponsor(item: PresentingSponsorItem, tracking?: TrackingConfig): string {
  const blurb = item.presentingBlurb ||
    `Today&rsquo;s Gist is brought to you by <strong>${item.businessName}</strong>.`;
  const ctaUrl = trackedUrl(tracking, item.ctaUrl, "presenting_sponsor", item.businessName);
  const ctaHtml = item.ctaUrl
    ? `<a href="${ctaUrl}" style="display:inline-block;background:#166534;color:#ffffff;padding:10px 20px;border-radius:4px;text-decoration:none;font-size:13px;font-family:sans-serif;font-weight:600;">${item.ctaLabel}</a>`
    : "";
  return `
    <div style="padding:20px 40px;">
      <div style="background:#fefce8;border:1px solid #fde047;border-radius:8px;padding:16px;margin-bottom:16px;">
        <div style="font-family:sans-serif;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#854d0e;margin-bottom:8px;">Presenting Sponsor</div>
        <p style="font-size:14px;color:#713f12;line-height:1.6;font-family:sans-serif;margin:0;">${blurb}</p>
      </div>
      ${item.imageUrl ? `<img src="${item.imageUrl}" alt="" style="max-width:100%;height:auto;display:block;border-radius:6px;margin-bottom:14px;" />` : ""}
      <div style="font-size:18px;font-weight:700;color:#111827;margin:0 0 8px;font-family:Georgia,serif;line-height:1.3;">${item.headline}</div>
      <div style="font-size:14px;color:#4b5563;line-height:1.6;margin:0 0 ${ctaHtml ? "14px" : "0"};font-family:sans-serif;">${item.body}</div>
      ${ctaHtml}
    </div>`;
}

// Compact logo strip: every active presenting partner, every issue.
function renderPresentingLogoBar(partners: PresentingPartnerItem[], tracking?: TrackingConfig): string {
  if (partners.length === 0) return "";
  const logos = partners
    .map((p) => {
      const url = p.website || p.ctaUrl || "#";
      const tracked = trackedUrl(tracking, url, "presenting_logo_bar", p.businessName);
      const img = p.logoUrl
        ? `<img src="${p.logoUrl}" alt="${p.businessName}" style="max-height:36px;max-width:120px;width:auto;height:auto;display:block;" />`
        : `<span style="font-family:sans-serif;font-size:13px;font-weight:600;color:#374151;">${p.businessName}</span>`;
      return `<a href="${tracked}" style="display:inline-block;padding:6px 14px;text-decoration:none;">${img}</a>`;
    })
    .join("");
  return `
    <div style="padding:14px 40px;background:#f9fafb;border-top:1px solid #e5e7eb;border-bottom:1px solid #e5e7eb;">
      <div style="font-family:sans-serif;font-size:10px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#9ca3af;margin-bottom:8px;text-align:center;">Presented by</div>
      <div style="text-align:center;">${logos}</div>
    </div>`;
}

// Rotating premium spotlight: 1-2 partners per issue, picked by rotation at send time.
function renderPresentingSpotlight(partners: PresentingPartnerItem[], tracking?: TrackingConfig): string {
  if (partners.length === 0) return "";
  const cards = partners
    .map((p) => {
      const ctaUrl = p.ctaUrl ? trackedUrl(tracking, p.ctaUrl, "presenting_spotlight", p.businessName) : "";
      const ctaHtml = ctaUrl && p.ctaLabel
        ? `<a href="${ctaUrl}" style="display:inline-block;background:#166534;color:#ffffff;padding:10px 20px;border-radius:4px;text-decoration:none;font-size:13px;font-family:sans-serif;font-weight:600;">${p.ctaLabel}</a>`
        : "";
      const logoHtml = p.logoUrl
        ? `<img src="${p.logoUrl}" alt="${p.businessName}" style="max-height:48px;max-width:180px;width:auto;height:auto;display:block;margin-bottom:12px;" />`
        : "";
      return `
      <div style="background:#fefce8;border:1px solid #fde047;border-radius:8px;padding:18px;margin-bottom:16px;">
        <div style="font-family:sans-serif;font-size:10px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#854d0e;margin-bottom:10px;">Presenting Partner</div>
        ${logoHtml}
        ${p.imageUrl ? `<img src="${p.imageUrl}" alt="" style="max-width:100%;height:auto;display:block;border-radius:6px;margin-bottom:12px;" />` : ""}
        ${p.headline ? `<div style="font-size:18px;font-weight:700;color:#111827;margin:0 0 8px;font-family:Georgia,serif;line-height:1.3;">${p.headline}</div>` : ""}
        ${p.body ? `<div style="font-size:14px;color:#4b5563;line-height:1.6;margin:0 0 ${ctaHtml ? "14px" : "0"};font-family:sans-serif;">${p.body}</div>` : ""}
        ${ctaHtml}
      </div>`;
    })
    .join("");
  return `<div style="padding:20px 40px;">${cards}</div>`;
}

// Manually selected product card. Missing/inactive products never reach
// here (the resolver omits them and the block renders empty); a sold-out
// product still renders, with the buy button swapped for a SOLD OUT note,
// matching the public product page.
function renderProductSpotlight(
  content: Record<string, unknown>,
  item: ProductSpotlightItem,
  tracking?: TrackingConfig
): string {
  const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;
  const blurb = item.tagline?.trim() || item.description?.trim().split("\n")[0] || "";
  const shortBlurb = blurb.length > 220 ? `${blurb.slice(0, 217).trimEnd()}…` : blurb;
  const ctaLabel = String(content.buttonLabel || "Shop Now");
  const ctaUrl = trackedUrl(tracking, item.url, "product_spotlight", item.name);
  const ctaHtml = item.soldOut
    ? `<span style="display:inline-block;background:#f3f4f6;color:#b91c1c;padding:10px 20px;border-radius:4px;font-size:13px;font-family:sans-serif;font-weight:700;letter-spacing:0.5px;">SOLD OUT</span>`
    : `<a href="${ctaUrl}" style="display:inline-block;background:#166534;color:#ffffff;padding:10px 20px;border-radius:4px;text-decoration:none;font-size:13px;font-family:sans-serif;font-weight:600;">${ctaLabel}</a>`;
  // Urgency line for capped products, computed from paid orders at send
  // time so the number is always current; never shown once sold out.
  const remainingHtml =
    !item.soldOut && item.remaining !== null && item.remaining !== undefined
      ? `<div style="font-size:13px;font-weight:700;color:#b91c1c;font-family:sans-serif;margin:0 0 14px;">Only ${item.remaining} left</div>`
      : "";
  return `
    <div style="padding:20px 40px;">
      <div style="border:1px solid #e5e7eb;border-radius:8px;overflow:hidden;">
        ${item.imageUrl ? `<img src="${item.imageUrl}" alt="${item.name}" style="width:100%;height:200px;object-fit:cover;display:block;" />` : ""}
        <div style="padding:16px;">
          <div style="font-size:18px;font-weight:700;color:#111827;margin:0 0 6px;font-family:Georgia,serif;line-height:1.3;">${item.name}</div>
          ${shortBlurb ? `<div style="font-size:14px;color:#4b5563;line-height:1.6;margin:0 0 10px;font-family:sans-serif;">${shortBlurb}</div>` : ""}
          <div style="font-size:16px;font-weight:700;color:#111827;font-family:sans-serif;margin:0 0 14px;">
            ${money(item.priceCents)}${item.priceNote ? ` <span style="font-size:13px;color:#6b7280;font-weight:400;">${item.priceNote}</span>` : ""}${item.compareAtCents && item.compareAtCents > item.priceCents ? ` <span style="color:#9ca3af;text-decoration:line-through;font-weight:400;">${money(item.compareAtCents)}</span>` : ""}
          </div>
          ${remainingHtml}
          ${ctaHtml}
        </div>
      </div>
    </div>`;
}

// Manually selected Deals guide card. Missing/inactive guides never reach
// here (the resolver omits them and the block renders empty). Guides are
// never sold out, so the CTA always renders.
function renderGuideSpotlight(
  content: Record<string, unknown>,
  item: GuideSpotlightItem,
  tracking?: TrackingConfig
): string {
  const price =
    item.priceCents % 100 === 0
      ? `$${item.priceCents / 100}`
      : `$${(item.priceCents / 100).toFixed(2)}`;
  const ctaLabel = String(content.buttonLabel || "Get the Guide");
  const ctaUrl = trackedUrl(tracking, item.url, "guide_spotlight", item.title);
  // Spliced onto the card's opening tag line so a guide with no cover
  // image renders byte-identical HTML to before this field existed.
  const imageHtml = item.imageUrl
    ? `<img src="${item.imageUrl}" alt="${item.title}" style="width:100%;height:200px;object-fit:cover;display:block;" />`
    : "";
  return `
    <div style="padding:20px 40px;">
      <div style="border:1px solid #e5e7eb;border-radius:8px;overflow:hidden;">${imageHtml}
        <div style="padding:16px;">
          <div style="font-size:18px;font-weight:700;color:#111827;margin:0 0 6px;font-family:Georgia,serif;line-height:1.3;">${item.title}</div>
          <div style="font-size:14px;color:#4b5563;line-height:1.6;margin:0 0 10px;font-family:sans-serif;">${item.question}</div>
          <div style="font-size:15px;font-weight:700;color:#111827;font-family:sans-serif;margin:0 0 14px;">
            ${price}, one time · Free with The Gist Deals
          </div>
          <a href="${ctaUrl}" style="display:inline-block;background:#166534;color:#ffffff;padding:10px 20px;border-radius:4px;text-decoration:none;font-size:13px;font-family:sans-serif;font-weight:600;">${ctaLabel}</a>
        </div>
      </div>
    </div>`;
}

function renderInArticleAd(ad: InArticleAdItem, tracking?: TrackingConfig): string {
  const ctaUrl = trackedUrl(tracking, ad.ctaUrl, "in_article_ad", ad.businessName);
  const ctaHtml = ad.ctaUrl
    ? `<a href="${ctaUrl}" style="display:inline-block;background:#166534;color:#ffffff;padding:8px 18px;border-radius:4px;text-decoration:none;font-size:13px;font-family:sans-serif;font-weight:600;">${ad.ctaLabel}</a>`
    : "";
  return `
    <div style="border:1px solid #e5e7eb;border-radius:8px;overflow:hidden;margin-bottom:24px;background:#fafafa;">
      <div style="padding:6px 14px;background:#f3f4f6;font-family:sans-serif;font-size:10px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:#9ca3af;">
        Advertisement
      </div>
      ${ad.imageUrl ? `<img src="${ad.imageUrl}" alt="" style="width:100%;height:200px;object-fit:cover;display:block;" />` : ""}
      <div style="padding:16px;">
        <div style="font-size:18px;font-weight:700;color:#111827;margin:0 0 8px;font-family:Georgia,serif;line-height:1.3;">${ad.headline}</div>
        <div style="font-size:14px;color:#4b5563;line-height:1.6;margin:0 0 ${ctaHtml ? "14px" : "0"};font-family:sans-serif;">${ad.body}</div>
        ${ctaHtml}
      </div>
    </div>`;
}

function renderEvents(events: EventItem[]): string {
  if (events.length === 0) return "";
  const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const DAYS = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
  function fmtDate(d: string): string {
    const [y, m, day] = d.split("-").map(Number);
    const dt = new Date(y, m - 1, day);
    return `${DAYS[dt.getDay()]}, ${MONTHS[m - 1]} ${day}`;
  }
  const items = events.map((e) => {
    const timeParts = [e.startTime, e.endTime].filter(Boolean).join(" – ");
    const meta = [timeParts, e.location, e.cost].filter(Boolean).join(" · ");
    return `
      <div style="margin-bottom:16px;padding-bottom:16px;border-bottom:1px solid #f3f4f6;">
        <div style="font-size:11px;font-weight:700;color:#166534;font-family:sans-serif;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:3px;">${fmtDate(e.eventDate)}</div>
        <div style="font-size:15px;font-weight:700;color:#111827;font-family:sans-serif;line-height:1.3;margin-bottom:4px;">${e.title}</div>
        ${meta ? `<div style="font-size:12px;color:#6b7280;font-family:sans-serif;margin-bottom:4px;">${meta}</div>` : ""}
        ${e.description ? `<div style="font-size:13px;color:#4b5563;line-height:1.5;font-family:sans-serif;margin-bottom:4px;">${e.description}</div>` : ""}
        ${e.url ? `<a href="${e.url}" style="font-size:12px;color:#166534;font-family:sans-serif;font-weight:600;text-decoration:none;">More info →</a>` : ""}
      </div>`;
  }).join("");
  return `
    <div style="padding:20px 40px;">
      <div style="font-family:sans-serif;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#6b7280;margin-bottom:14px;padding-bottom:8px;border-bottom:2px solid #e5e7eb;">
        Upcoming Events
      </div>
      ${items}
      <div style="font-size:12px;color:#6b7280;font-family:sans-serif;margin-top:4px;">
        Have an event? <a href="{{APP_URL}}/events/submit" style="color:#15803d;font-weight:600;">Submit it for free</a> — and add it to the Gist Board for $5 if you want more eyes on it.
      </div>
    </div>`;
}

// REFCODEPLACEHOLDER is substituted per-recipient in the send route
// {{APP_URL}} is substituted by the send/test route with the actual app URL
function renderReferral(content: Record<string, unknown>): string {
  const title = String(content.title || "Refer a Friend, Earn Rewards");
  const text = String(content.text || "Know someone who'd love The Gist? Share your unique link and earn a chance to win a prize!");
  const label = String(content.buttonLabel || "Share Your Referral Link →");
  const referUrl = "{{APP_URL}}/refer/REFCODEPLACEHOLDER";
  return `
    <div style="padding:20px 40px;">
      <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:24px;text-align:center;">
        <div style="font-family:sans-serif;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#166534;margin-bottom:10px;">Refer a Friend</div>
        <div style="font-size:18px;font-weight:700;color:#111827;font-family:Georgia,serif;line-height:1.3;margin-bottom:10px;">${title}</div>
        <div style="font-size:14px;color:#4b5563;line-height:1.6;font-family:sans-serif;margin-bottom:20px;">${text}</div>
        <a href="${referUrl}" style="display:inline-block;background:#166534;color:#ffffff;padding:12px 28px;border-radius:6px;text-decoration:none;font-size:14px;font-family:sans-serif;font-weight:700;">${label}</a>
      </div>
    </div>`;
}

function renderPoll(content: Record<string, unknown>, polls?: Map<string, PollData>): string {
  const question = String(content.question || "What do you think?");
  const blockId = String(content.blockId || "");
  const pollData = blockId ? polls?.get(blockId) : undefined;

  let optionsHtml: string;
  if (pollData) {
    optionsHtml = pollData.options.map((opt) => {
      const voteUrl = `${pollData.appUrl}/poll/${pollData.pollId}/${opt.id}?r=${RECIPIENT_PLACEHOLDER}`;
      return `
        <tr><td style="padding:5px 0;">
          <a href="${voteUrl}" style="display:block;width:100%;box-sizing:border-box;padding:11px 18px;border:2px solid #166534;border-radius:6px;text-decoration:none;font-size:14px;font-family:sans-serif;font-weight:600;color:#166534;text-align:center;">${opt.label}</a>
        </td></tr>`;
    }).join("");
  } else {
    // Preview mode — render static buttons for each option in content
    const rawOptions = (content.options as string[] | undefined)
      || [content.option0, content.option1, content.option2, content.option3];
    const options = (rawOptions as (string | undefined)[]).map(String).filter(Boolean);
    optionsHtml = options.map((label: string) => `
        <tr><td style="padding:5px 0;">
          <div style="display:block;padding:11px 18px;border:2px solid #d1d5db;border-radius:6px;font-size:14px;font-family:sans-serif;font-weight:600;color:#6b7280;text-align:center;">${label}</div>
        </td></tr>`).join("");
  }

  return `
    <div style="padding:20px 40px;">
      <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:24px;">
        <div style="font-family:sans-serif;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#166534;margin-bottom:12px;">Quick Poll</div>
        <div style="font-size:17px;font-weight:700;color:#111827;font-family:Georgia,serif;line-height:1.4;margin-bottom:16px;">${question}</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          ${optionsHtml}
        </table>
      </div>
    </div>`;
}

function renderWordy(content: Record<string, unknown>, wordyData?: WordyData): string {
  const buttonLabel = String(content.buttonLabel || "Play Today's Wordy →");
  const appUrl = wordyData?.appUrl || "{{APP_URL}}";
  const playUrl = `${appUrl}/wordy?r=${RECIPIENT_PLACEHOLDER}`;
  const puzzleNum = wordyData?.puzzleNum;
  const wordLength = wordyData?.wordLength;

  return `
    <div style="padding:20px 40px;">
      <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:24px;text-align:center;">
        <div style="font-family:sans-serif;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#166534;margin-bottom:10px;">
          Wordy${puzzleNum ? ` #${puzzleNum}` : ""}
        </div>
        <div style="font-size:22px;letter-spacing:4px;margin-bottom:12px;">🟩🟨⬛🟩🟨</div>
        <div style="font-size:17px;font-weight:700;color:#111827;font-family:Georgia,serif;line-height:1.4;margin-bottom:6px;">
          Today's word has ${wordLength ? `<strong>${wordLength} letters</strong>` : "a mystery number of letters"}.
        </div>
        <div style="font-size:13px;color:#4b5563;font-family:sans-serif;margin-bottom:20px;">
          All answers are local area related. Can you guess it in ${wordLength ? wordLength + 1 : "??"} tries?
        </div>
        <a href="${playUrl}" style="display:inline-block;background:#166534;color:#ffffff;padding:12px 28px;border-radius:6px;text-decoration:none;font-size:14px;font-family:sans-serif;font-weight:700;">
          ${buttonLabel}
        </a>
      </div>
    </div>`;
}

function renderMatch(content: Record<string, unknown>): string {
  const buttonLabel = String(content.buttonLabel || "Play Today's Match →");
  const playUrl = `{{APP_URL}}/match?r=${RECIPIENT_PLACEHOLDER}`;

  return `
    <div style="padding:20px 40px;">
      <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:24px;text-align:center;">
        <div style="font-family:sans-serif;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#166534;margin-bottom:10px;">
          Gist Match
        </div>
        <div style="font-size:22px;letter-spacing:4px;margin-bottom:12px;">🟨🟩🟦🟪🟥</div>
        <div style="font-size:17px;font-weight:700;color:#111827;font-family:Georgia,serif;line-height:1.4;margin-bottom:6px;">
          Today's daily match-3 puzzle is live.
        </div>
        <div style="font-size:13px;color:#4b5563;font-family:sans-serif;margin-bottom:20px;">
          Match items to score points and climb today's shared leaderboard before it resets at midnight.
        </div>
        <a href="${playUrl}" style="display:inline-block;background:#166534;color:#ffffff;padding:12px 28px;border-radius:6px;text-decoration:none;font-size:14px;font-family:sans-serif;font-weight:700;">
          ${buttonLabel}
        </a>
      </div>
    </div>`;
}

function renderGames(content: Record<string, unknown>, wordyData?: WordyData): string {
  const wordyButtonLabel = String(content.wordyButtonLabel || "Play Wordy →");
  const matchButtonLabel = String(content.matchButtonLabel || "Play Gist Match →");
  const wordyUrl = `{{APP_URL}}/wordy?r=${RECIPIENT_PLACEHOLDER}`;
  const matchUrl = `{{APP_URL}}/match?r=${RECIPIENT_PLACEHOLDER}`;
  const puzzleNum = wordyData?.puzzleNum;
  const wordLength = wordyData?.wordLength;

  return `
    <div style="padding:20px 40px;">
      <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:24px;">
        <div style="font-family:sans-serif;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#166534;margin-bottom:16px;text-align:center;">
          Today's Games
        </div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td width="50%" valign="top" style="padding-right:10px;text-align:center;">
              <div style="font-size:20px;letter-spacing:3px;margin-bottom:8px;">🟩🟨⬛</div>
              <div style="font-size:14px;font-weight:700;color:#111827;font-family:Georgia,serif;margin-bottom:4px;">
                Wordy${puzzleNum ? ` #${puzzleNum}` : ""}
              </div>
              <div style="font-size:12px;color:#4b5563;font-family:sans-serif;margin-bottom:14px;">
                ${wordLength ? `${wordLength}-letter word` : "Daily word puzzle"}
              </div>
              <a href="${wordyUrl}" style="display:inline-block;background:#166534;color:#ffffff;padding:9px 16px;border-radius:6px;text-decoration:none;font-size:12px;font-family:sans-serif;font-weight:700;">
                ${wordyButtonLabel}
              </a>
            </td>
            <td width="50%" valign="top" style="padding-left:10px;text-align:center;border-left:1px solid #bbf7d0;">
              <div style="font-size:20px;letter-spacing:3px;margin-bottom:8px;">🟨🟩🟦</div>
              <div style="font-size:14px;font-weight:700;color:#111827;font-family:Georgia,serif;margin-bottom:4px;">
                Gist Match
              </div>
              <div style="font-size:12px;color:#4b5563;font-family:sans-serif;margin-bottom:14px;">
                Daily match-3 puzzle
              </div>
              <a href="${matchUrl}" style="display:inline-block;background:#166534;color:#ffffff;padding:9px 16px;border-radius:6px;text-decoration:none;font-size:12px;font-family:sans-serif;font-weight:700;">
                ${matchButtonLabel}
              </a>
            </td>
          </tr>
        </table>
      </div>
    </div>`;
}

function renderTipJar(content: Record<string, unknown>): string {
  const headline = String(content.headline || "Like what The Gist is doing?");
  const body = String(content.body || "Support the newsletter with a cup of coffee!");
  const buttonLabel = String(content.buttonLabel || "Tip $3");
  const tipUrl = "{{APP_URL}}/tip?amount=3&source=newsletter";

  return `
    <div style="padding:20px 40px;">
      <div style="background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:24px;text-align:center;">
        <div style="font-size:28px;margin-bottom:8px;">☕</div>
        <div style="font-size:17px;font-weight:700;color:#78350f;font-family:Georgia,serif;line-height:1.4;margin-bottom:6px;">
          ${headline}
        </div>
        <div style="font-size:13px;color:#92400e;font-family:sans-serif;margin-bottom:18px;">
          ${body}
        </div>
        <a href="${tipUrl}" style="display:inline-block;background:#f59e0b;color:#ffffff;padding:12px 28px;border-radius:6px;text-decoration:none;font-size:14px;font-family:sans-serif;font-weight:700;">
          ${buttonLabel}
        </a>
      </div>
    </div>`;
}

// The deals_signup block is dual-purpose: it renders with {{DEALS_*}}
// placeholders so each send route can swap in the buyer variant ("Open Your
// Deals Book" with a personalized portal link) or the non-buyer buy-now pitch
// per recipient. See resolveDealsPlaceholders below.
function renderDealsSignup(): string {
  return `
    <div style="padding:20px 40px;">
      <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:24px;text-align:center;">
        <div style="font-size:28px;margin-bottom:8px;">&#x1F39F;&#xFE0F;</div>
        <div style="font-size:17px;font-weight:700;color:#14532d;font-family:Georgia,serif;line-height:1.4;margin-bottom:6px;">
          {{DEALS_HEADLINE}}
        </div>
        <div style="font-size:13px;color:#166534;font-family:sans-serif;margin-bottom:18px;">
          {{DEALS_BODY}}
        </div>
        <a href="{{DEALS_URL}}" style="display:inline-block;background:#15803d;color:#ffffff;padding:12px 28px;border-radius:6px;text-decoration:none;font-size:14px;font-family:sans-serif;font-weight:700;">
          {{DEALS_BUTTON}}
        </a>
      </div>
    </div>`;
}

export interface DealsCopy {
  headline: string;
  body: string;
  buttonLabel: string;
}

const DEALS_DEFAULT_COPY: DealsCopy = {
  headline: "Introducing The Gist Deals",
  body: "Hundreds of deals from local businesses and your favorite stores. $15 a year. Renews yearly, cancel anytime.",
  buttonLabel: "Get the Book",
};

export const DEALS_BUYER_COPY: DealsCopy = {
  headline: "Your Deals Book Is Ready",
  body: "Your book is stocked with this week's local deals. Open it anytime to browse and save.",
  buttonLabel: "Open Your Deals Book",
};

// Gist Plus variants of the deals_signup block (Dec 22, 2026). Send paths
// pick per recipient: Plus member, grandfathered Deals owner, or everyone
// else. The pitch only replaces the template copy after Chad launches
// Plus in that city; before that, non-buyers keep the template pitch.
export const PLUS_PITCH_COPY: DealsCopy = {
  headline: "Gist Plus Is Open",
  body: "Half-price Dinner Club, Deals included, a quarterly goodie drop from local makers, and your name in the newsletter. $10 a month, or $99 for the founding year.",
  buttonLabel: "Join Gist Plus",
};

export const PLUS_MEMBER_COPY: DealsCopy = {
  headline: "Thanks for Being Plus",
  body: "Your Deals book is included, your Dinner Club code is on your member page, and your name is in today's supporter roll.",
  buttonLabel: "Open My Member Page",
};

// Supporter roll: Plus member names in every issue, generated at send
// time from active members who did not opt out. Compact by design, since
// it runs daily. Names arrive pre-formatted (first name, last initial)
// and are escaped here because they are reader input.
export function renderPlusSupporters(names: string[]): string {
  if (names.length === 0) return "";
  const line = names.map((n) => escapeHtml(n)).join(", ");
  return `
    <div style="padding:16px 40px;">
      <div style="border-top:1px solid #e5e7eb;padding-top:14px;text-align:center;">
        <div style="font-family:sans-serif;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#24726f;margin-bottom:6px;">Gist Plus Supporters</div>
        <div style="font-size:13px;color:#4b5563;line-height:1.6;font-family:sans-serif;">${line}</div>
        <div style="font-size:12px;color:#9ca3af;font-family:sans-serif;margin-top:6px;">Plus members keep this newsletter free for everyone.</div>
      </div>
    </div>`;
}

// Non-buyer pitch copy comes from the template's deals_signup block when set,
// otherwise the defaults above.
export function getDealsBlockCopy(blocks: Block[]): DealsCopy {
  const block = blocks.find((b) => b.type === "deals_signup");
  const content = (block?.content || {}) as Record<string, unknown>;
  return {
    headline: String(content.headline || DEALS_DEFAULT_COPY.headline),
    body: String(content.body || DEALS_DEFAULT_COPY.body),
    buttonLabel: String(content.buttonLabel || DEALS_DEFAULT_COPY.buttonLabel),
  };
}

// Swap the {{DEALS_*}} placeholders for one variant of the block. Replacer
// functions are used so copy containing "$" (e.g. "$15") is inserted literally.
export function resolveDealsPlaceholders(html: string, copy: DealsCopy, url: string): string {
  return html
    .replaceAll("{{DEALS_HEADLINE}}", () => copy.headline)
    .replaceAll("{{DEALS_BODY}}", () => copy.body)
    .replaceAll("{{DEALS_BUTTON}}", () => copy.buttonLabel)
    .replaceAll("{{DEALS_URL}}", () => url);
}

// Reader Rewards CTA. The button links to the reader's own Rewards page:
// EMAILPLACEHOLDER is substituted per recipient with the recipient's email
// in every send path (send, resend, resend-unopened, send-missed,
// send-existing-issue — the same placeholder the unsubscribe URL uses),
// and /rewards opens that reader's points view from the ?email= param.
// In the editor preview and the public archive snapshot the placeholder
// stays literal, so a preview never shows a real reader's link.
function renderRewards(content: Record<string, unknown>): string {
  const title = String(content.title || "Your Reader Rewards");
  const text = String(
    content.text ||
      "You earn points for referring friends and shopping with The Gist — 100 points = $1, and 1,500 points scores a free year of The Gist Deals. Check your balance anytime."
  );
  const label = String(content.buttonLabel || "See My Points →");
  const rewardsUrl = "{{APP_URL}}/rewards?email=EMAILPLACEHOLDER";
  return `
    <div style="padding:20px 40px;">
      <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:24px;text-align:center;">
        <div style="font-family:sans-serif;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#166534;margin-bottom:10px;">Reader Rewards</div>
        <div style="font-size:18px;font-weight:700;color:#111827;font-family:Georgia,serif;line-height:1.3;margin-bottom:10px;">${title}</div>
        <div style="font-size:14px;color:#4b5563;line-height:1.6;font-family:sans-serif;margin-bottom:20px;">${text}</div>
        <a href="${rewardsUrl}" style="display:inline-block;background:#166534;color:#ffffff;padding:12px 28px;border-radius:6px;text-decoration:none;font-size:14px;font-family:sans-serif;font-weight:700;">${label}</a>
      </div>
    </div>`;
}

// Daily Crossword CTA. Email cannot run a grid, so the block links to
// the crossword page on the site. EMAILPLACEHOLDER is substituted per
// recipient in every send path (the same placeholder the Reader
// Rewards block and the unsubscribe URL use), and /crossword reads the
// ?email= param so a reader arriving from their issue is recognized
// for points when crossword points are turned on. In the editor
// preview and the public archive snapshot the placeholder stays
// literal, so a preview never shows a real reader's link.
function renderCrossword(content: Record<string, unknown>): string {
  const title = String(content.title || "Today's Daily Crossword");
  const text = String(
    content.text ||
      "A fresh 5 × 5 mini, every day. Same puzzle for everyone, bragging rights for whoever finishes first."
  );
  const label = String(content.buttonLabel || "Play Today's Crossword →");
  const playUrl = "{{APP_URL}}/crossword?email=EMAILPLACEHOLDER";
  return `
    <div style="padding:20px 40px;">
      <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:24px;text-align:center;">
        <div style="font-family:sans-serif;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#166534;margin-bottom:10px;">Daily Crossword</div>
        <div style="font-size:22px;letter-spacing:4px;margin-bottom:12px;">⬛⬜⬛⬜⬛</div>
        <div style="font-size:18px;font-weight:700;color:#111827;font-family:Georgia,serif;line-height:1.3;margin-bottom:10px;">${title}</div>
        <div style="font-size:14px;color:#4b5563;line-height:1.6;font-family:sans-serif;margin-bottom:20px;">${text}</div>
        <a href="${playUrl}" style="display:inline-block;background:#166534;color:#ffffff;padding:12px 28px;border-radius:6px;text-decoration:none;font-size:14px;font-family:sans-serif;font-weight:700;">${label}</a>
      </div>
    </div>`;
}

function renderDivider(): string {
  return `<div class="block" style="padding:8px 40px;"><hr class="divider" style="border:none;border-top:1px solid #e5e7eb;margin:0;" /></div>`;
}

function renderWeather(content: Record<string, unknown>, weather?: WeatherSnapshot): string {
  const label = String(content.label || "Today's Weather");

  // No data yet (e.g. a render path that skipped the fetch) — show a quiet
  // placeholder instead of breaking the email.
  if (!weather) {
    return `
    <div style="padding:20px 40px;">
      <div style="font-family:sans-serif;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#6b7280;margin-bottom:14px;padding-bottom:8px;border-bottom:2px solid #e5e7eb;">
        ${label}
      </div>
      <div style="background:#f0f9ff;border:1px solid #bae6fd;border-radius:10px;padding:20px;text-align:center;">
        <div style="font-size:13px;color:#0369a1;font-family:sans-serif;">Today&rsquo;s weather snapshot will appear here when the newsletter is sent.</div>
      </div>
    </div>`;
  }

  const hourCells = weather.hours.map((h) => `
    <td align="center" valign="top" style="padding:10px 2px;">
      <div style="font-size:11px;font-weight:700;color:#0369a1;font-family:sans-serif;margin-bottom:4px;">${h.time}</div>
      <div style="font-size:22px;margin-bottom:4px;">${h.emoji}</div>
      <div style="font-size:13px;font-weight:700;color:#111827;font-family:sans-serif;">${h.tempF}&deg;</div>
      <div style="font-size:10px;color:#38bdf8;font-family:sans-serif;margin-top:2px;">${h.precipChance > 0 ? `💧 ${h.precipChance}%` : "&nbsp;"}</div>
    </td>`).join("");

  return `
    <div style="padding:20px 40px;">
      <div style="font-family:sans-serif;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#6b7280;margin-bottom:14px;padding-bottom:8px;border-bottom:2px solid #e5e7eb;">
        ${label}
      </div>
      <div style="background:#f0f9ff;border:1px solid #bae6fd;border-radius:10px;padding:20px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:12px;">
          <tr>
            <td valign="middle">
              <div style="font-size:13px;font-weight:700;color:#0369a1;font-family:sans-serif;margin-bottom:2px;">${weather.locationName} right now</div>
              <div style="font-size:15px;color:#0c4a6e;font-family:sans-serif;">${weather.condition}</div>
            </td>
            <td valign="middle" align="right">
              <span style="font-size:40px;vertical-align:middle;">${weather.emoji}</span>
              <span style="font-size:40px;font-weight:700;color:#0c4a6e;font-family:Georgia,serif;vertical-align:middle;">${weather.currentTempF}&deg;</span>
            </td>
          </tr>
        </table>
        <div style="font-size:12px;color:#475569;font-family:sans-serif;margin-bottom:14px;">
          Feels like ${weather.feelsLikeF}&deg; &nbsp;·&nbsp; Humidity ${weather.humidity}% &nbsp;·&nbsp; Wind ${weather.windMph} mph
        </div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #bae6fd;table-layout:fixed;">
          <tr>
            ${hourCells}
          </tr>
        </table>
      </div>
    </div>`;
}

function renderButton(content: Record<string, unknown>, tracking?: TrackingConfig): string {
  if (!content.url) return "";
  const url = trackedUrl(tracking, String(content.url), "button", content.label ? String(content.label) : undefined);
  return `
    <div class="button-block">
      <a href="${url}" class="cta-button">${content.label || "Read More"}</a>
    </div>`;
}

function renderFooter(content: Record<string, unknown>): string {
  return `
    <div class="footer">
      <p>${content.text || "You are receiving this because you subscribed to The Gist."}</p>
      <p>
        <a href="{{UNSUBSCRIBE_URL}}">${content.unsubscribeText || "Unsubscribe"}</a>
        &nbsp;·&nbsp;
        <a href="{{PROFILE_URL}}" style="color:#6b7280;">Update your name</a>
      </p>
    </div>`;
}

function renderFeaturedAd(item: PackagePlacementItem | null | undefined, tracking?: TrackingConfig): string {
  if (!item) return "";
  const ctaUrl = item.ctaUrl ? trackedUrl(tracking, item.ctaUrl, "featured_ad", item.businessName) : "";
  return `
    <div class="block">
      <div style="border:1px solid #e5e7eb;border-radius:8px;overflow:hidden;">
        ${item.imageUrl ? `<img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.businessName)}" style="width:100%;height:180px;object-fit:cover;display:block;" />` : ""}
        <div style="padding:16px;">
          <div style="font-family:sans-serif;font-size:10px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#6b7280;margin-bottom:6px;">Advertisement</div>
          <div style="font-size:18px;font-weight:700;color:#111827;margin:0 0 8px;font-family:Georgia,serif;line-height:1.3;">${escapeHtml(item.headline || item.businessName)}</div>
          <div style="font-size:14px;color:#4b5563;line-height:1.6;margin-bottom:12px;font-family:sans-serif;">${escapeHtml(item.body)}</div>
          ${ctaUrl ? `<a href="${ctaUrl}" style="display:inline-block;background:#166534;color:#ffffff;padding:8px 18px;border-radius:4px;text-decoration:none;font-size:13px;font-family:sans-serif;font-weight:600;">${escapeHtml(item.ctaLabel || "Learn More")}</a>` : ""}
        </div>
      </div>
    </div>`;
}

// Solo spotlight listing: the client's Community Partner listing
// spotlighted on its own, rendered as a single spotlight card in the
// same format as the Community Partners spotlight block (logo, name,
// message, button), labeled as advertising. One per issue.
function renderCompactReminder(item: PackagePlacementItem | null | undefined, tracking?: TrackingConfig): string {
  if (!item) return "";
  const ctaUrl = item.ctaUrl ? trackedUrl(tracking, item.ctaUrl, "compact_reminder", item.businessName) : "";
  const name = escapeHtml(item.businessName);
  return `
    <div style="padding:20px 40px;">
      <div style="font-family:sans-serif;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#6b7280;margin-bottom:14px;padding-bottom:8px;border-bottom:2px solid #e5e7eb;">
        Community Partner Spotlight
      </div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e5e7eb;border-radius:8px;margin-bottom:12px;">
        <tr>
          <td width="88" valign="top" style="padding:14px 0 14px 14px;">
            ${item.imageUrl
              ? `<img src="${escapeHtml(item.imageUrl)}" alt="${name}" width="72" height="72" style="display:block;width:72px;height:72px;border-radius:6px;object-fit:contain;border:1px solid #f3f4f6;" />`
              : `<div style="width:72px;height:72px;border-radius:6px;background:#f3f4f6;border:1px solid #e5e7eb;"></div>`}
          </td>
          <td valign="middle" style="padding:14px;">
            <div style="font-size:10px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#6b7280;font-family:sans-serif;margin-bottom:2px;">Advertisement</div>
            <div style="font-size:14px;font-weight:700;color:#111827;font-family:sans-serif;margin-bottom:4px;">${name}</div>
            <div style="font-size:13px;color:#4b5563;line-height:1.5;font-family:sans-serif;margin-bottom:10px;">${escapeHtml(item.body)}</div>
            ${ctaUrl ? `<a href="${ctaUrl}" style="display:inline-block;background:#166534;color:#ffffff;padding:7px 14px;border-radius:4px;text-decoration:none;font-size:12px;font-family:sans-serif;font-weight:600;white-space:nowrap;">${escapeHtml(item.ctaLabel || "Learn More")}</a>` : ""}
          </td>
        </tr>
      </table>
    </div>`;
}

export function renderTemplate(
  blocks: Block[],
  articles: ArticleForRender[] = [],
  sponsors: {
    spotlights?: SpotlightItem[];
    presentingSponsor?: PresentingSponsorItem | null;
    presentingPartners?: PresentingPartnerItem[];
    presentingSpotlight?: PresentingPartnerItem[];
    inArticleAds?: InArticleAdItem[];
    callouts?: CalloutItem[];
    boardItems?: BoardItem[];
    featuredAd?: PackagePlacementItem | null;
    compactReminder?: PackagePlacementItem | null;
    plusSupporters?: string[];
  } = {},
  tracking?: TrackingConfig,
  events: EventItem[] = [],
  polls?: Map<string, PollData>,
  wordyData?: WordyData,
  weatherData?: WeatherSnapshot,
  theme: ThemeColors = DEFAULT_THEME,
  productSpotlights?: Map<string, ProductSpotlightItem>,
  guideSpotlights?: Map<string, GuideSpotlightItem>,
  preheader?: string,
  weatherHeader?: WeatherHeaderContext
): string {
  const { spotlights = [], presentingSponsor = null, presentingPartners = [], presentingSpotlight = [], inArticleAds = [], callouts = [], boardItems = [], featuredAd = null, compactReminder = null, plusSupporters = [] } = sponsors;

  const bodyContent = blocks
    .map((block) => {
      switch (block.type) {
        case "header":
          return renderHeader(block.content);
        case "text":
          return renderText(block.content);
        case "image":
          return renderImage(block.content, weatherData, weatherHeader);
        case "articles":
          return renderArticles(block.content, articles, inArticleAds, tracking, callouts);
        case "divider":
          return renderDivider();
        case "button":
          return renderButton(block.content, tracking);
        case "footer":
          return renderFooter(block.content);
        case "spotlight":
          return renderSpotlight(spotlights, tracking);
        case "board":
          return renderBoard(boardItems, tracking);
        case "featured_ad":
          return renderFeaturedAd(featuredAd, tracking);
        case "compact_reminder":
          return renderCompactReminder(compactReminder, tracking);
        case "presenting_sponsor":
          return presentingSponsor ? renderPresentingSponsor(presentingSponsor, tracking) : "";
        case "presenting_logo_bar":
          return renderPresentingLogoBar(presentingPartners, tracking);
        case "presenting_spotlight":
          return renderPresentingSpotlight(presentingSpotlight, tracking);
        case "events":
          return renderEvents(events);
        case "referral":
          return renderReferral(block.content);
        case "poll":
          return renderPoll(block.content, polls);
        case "wordy":
          return renderWordy(block.content, wordyData);
        case "match":
          return renderMatch(block.content);
        case "games":
          return renderGames(block.content, wordyData);
        case "tip_jar":
          return renderTipJar(block.content);
        case "deals_signup":
          return renderDealsSignup();
        case "plus_supporters":
          return renderPlusSupporters(plusSupporters);
        case "rewards":
          return renderRewards(block.content);
        case "crossword":
          return renderCrossword(block.content);
        case "weather":
          return renderWeather(block.content, weatherData);
        case "product_spotlight": {
          // featureType picks the map key: a guide resolves under
          // `guide:<miniId>`, the Deals book under "deals", and anything
          // else (including legacy blocks with no featureType) is a
          // product keyed by productId, exactly as before.
          const featureType = String(block.content.featureType || "product");
          const key =
            featureType === "guide"
              ? `guide:${String(block.content.miniId || "")}`
              : featureType === "deals"
                ? "deals"
                : String(block.content.productId || "");
          const item = productSpotlights?.get(key);
          return item ? renderProductSpotlight(block.content, item, tracking) : "";
        }
        case "guide_spotlight": {
          const item = guideSpotlights?.get(String(block.content.miniId || ""));
          return item ? renderGuideSpotlight(block.content, item, tracking) : "";
        }
        default:
          return "";
      }
    })
    .join("\n");

  // Name roll in every issue (Chad Dec 22, 2026): if the template has no
  // plus_supporters block, append the roll so members are named daily
  // without Chad hand-editing every template. Empty before launch, when
  // there are no members, so pre-launch issues are unchanged.
  const supportersHtml =
    plusSupporters.length > 0 && !blocks.some((b) => b.type === "plus_supporters")
      ? renderPlusSupporters(plusSupporters)
      : "";

  const openPixel = tracking
    ? `<img src="${tracking.baseUrl}/api/track/open?r=${RECIPIENT_PLACEHOLDER}" width="1" height="1" alt="" style="display:none;width:1px;height:1px;border:0;" />`
    : "";

  // Apply the workspace brand colors. The renderer is authored with the
  // Decatur defaults (#166534 secondary / #16a34a primary); swap them for the
  // workspace theme so every city gets its own look in email.
  const themedStyles =
    theme.primary === DEFAULT_THEME.primary && theme.secondary === DEFAULT_THEME.secondary
      ? EMAIL_STYLES
      : EMAIL_STYLES.replaceAll("#166534", theme.secondary).replaceAll("#16a34a", theme.primary);

  let html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="X-UA-Compatible" content="IE=edge" />
  <title>The Gist</title>
  <style>${themedStyles}</style>
</head>
<body>
  ${preheaderHtml(preheader)}
  <div class="wrapper">
    ${bodyContent}
    ${supportersHtml}
  </div>
  ${openPixel}
</body>
</html>`;

  if (theme.primary !== DEFAULT_THEME.primary || theme.secondary !== DEFAULT_THEME.secondary) {
    html = html.replaceAll("#166534", theme.secondary).replaceAll("#16a34a", theme.primary);
  }
  return html;
}
