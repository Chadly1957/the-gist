import { getWorkspaceUrl } from "@/lib/workspace";
import { getWorkspace } from "@/lib/workspace";
import { workspaceUnique } from "@/lib/workspace";
import { prisma } from "@/lib/db";
import { basePrisma } from "@/lib/db-base";
import type { ComposePayload } from "@/lib/newsletter-scheduling";
import { dedupeSubscribersByEmail } from "@/lib/newsletter-scheduling";
import { renderTemplate, Block, SpotlightItem, PresentingSponsorItem, PresentingPartnerItem, InArticleAdItem, EventItem, PollData, WordyData, getDealsBlockCopy, resolveDealsPlaceholders } from "@/lib/template-renderer";
import { resolveProductSpotlightItems } from "@/lib/products";
import { resolveGuideSpotlightItems } from "@/lib/minis";
import { getActiveBoardPosts } from "@/lib/board";
import { STARRED_MAX_SPOTS, STARRED_SHOWING_STATUSES } from "@/lib/starred-board";
import { fetchWeatherSnapshot, WeatherSnapshot } from "@/lib/weather";
import { hasWeatherHeaderBlock } from "@/lib/weather-header";
import { getEmailClient } from "@/lib/email";
import { signTrackingUrl } from "@/lib/tracking";
import { blurbToHtml } from "@/lib/url";
import { normalizePreheader } from "@/lib/preheader";
import { loadIssuePlacements, insertPlacementBlocks, markPlacementsDelivered } from "@/lib/package-placements";
import { toCalloutItem, markCalloutsDelivered } from "@/lib/callouts";
import { isPlusLaunched, plusRollNames } from "@/lib/plus-server";
import { PLUS_PITCH_COPY } from "@/lib/template-renderer";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = prisma as any;

export class NewsletterQueueError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export interface QueueNewsletterResult {
  sendId: string;
  recipientCount: number;
  status: string;
  message: string;
}

function generateRefCode(): string {
  return Math.random().toString(36).slice(2, 10).toUpperCase();
}

/**
 * Render an issue FRESH and queue it for the background sender.
 * Shared by Send now (admin route) and scheduled sends (queue cron at
 * due time), so weather header, board posts, sponsor placements, Plus
 * roll, and subscriber list all reflect send-day state, never a
 * compose-time snapshot. Caller must establish the workspace context
 * (request workspace, or withWorkspace in cron).
 *
 * No-double-send: when scheduledNewsletterId is set it is stored on the
 * send row under a unique constraint, so one scheduled issue can only
 * ever create one send. Recipients are created from a deduped list and
 * claimed per-recipient by the queue processor before any provider call.
 */
export async function queueNewsletterSend(
  payload: ComposePayload,
  opts: { scheduledNewsletterId?: string; requireAllArticles?: boolean } = {}
): Promise<QueueNewsletterResult> {
  const { subject, preheader: rawPreheader, templateId, articleIds, blurb, newsletterDate } = payload;
  const preheader = normalizePreheader(rawPreheader);

  if (!subject || !templateId) {
    throw new NewsletterQueueError("Subject and template are required.", 400);
  }

  // Fetch template
  const template = await prisma.template.findUnique({ where: { id: templateId } });
  if (!template) {
    throw new NewsletterQueueError("Template not found.", 404);
  }

  // Fetch selected articles
  const articles = await prisma.article.findMany({
    where: { id: { in: articleIds ?? [] } },
    orderBy: { publishedAt: "desc" },
  });
  if (opts.requireAllArticles && articleIds.length > 0 && articles.length !== articleIds.length) {
    throw new NewsletterQueueError(
      "One or more selected articles no longer exist. Nothing was sent; edit the scheduled issue and try again.",
      409
    );
  }

  let blocks: Block[] = JSON.parse(template.blocks);

  // Inject optional blurb into first text block
  if (blurb) {
    blocks = blocks.map((b, i) =>
      b.type === "text" && i === blocks.findIndex((x) => x.type === "text")
        ? { ...b, content: { ...b.content, html: `${b.content.html}${blurbToHtml(blurb)}` } }
        : b
    ) as Block[];
  }

  // Fetch sponsor data for this newsletter date
  const date = newsletterDate || new Date().toISOString().split("T")[0];

  // Dual-purpose Deals block: buyers see an "Open Your Deals Book" portal
  // button, everyone else sees the buy-now pitch. Resolved per recipient below.
  const sendWorkspace = await getWorkspace();
  const plusLaunched = await isPlusLaunched(sendWorkspace.id);
  // After Plus launch the non-member pitch is Plus, whatever the saved
  // template block still says. Before launch, template copy rules.
  const dealsCopy = plusLaunched ? PLUS_PITCH_COPY : getDealsBlockCopy(blocks);
  const plusSupporters = plusLaunched ? await plusRollNames(sendWorkspace.id) : [];

  // Load settings first so we can use configured limits
  const allSettings = Object.fromEntries(
    (await prisma.setting.findMany()).map((r) => [r.key, r.value])
  );
  const spotlightCount = Math.max(1, parseInt(allSettings.spotlight_count || "5") || 5);
  // Standard slots are a soft cap (spec section 12): a per-issue override in
  // SponsorDayConfig wins, otherwise fall back to the in_article_count setting.
  const dayConfig = await prisma.sponsorDayConfig.findUnique({
    where: await workspaceUnique("date", date),
  });
  // Featured cap is one per issue for new placements (packages Phase 1).
  // Already-approved bookings for the date always render, so a legacy
  // second booking sold under the old two-slot cap is never dropped.
  const inArticleCount = Math.max(1, dayConfig?.maxInArticle ?? (parseInt(allSettings.in_article_count || "1") || 1));

  const dateEnd = new Date(date + "T00:00:00");
  dateEnd.setDate(dateEnd.getDate() + 30);
  const dateEndStr = dateEnd.toISOString().split("T")[0];

  // Starred Community Partners placements ($40/mo, max 5): pinned at the
  // top of the Community Partners block in every issue, in first-come
  // (startedAt) order. Fetched first so the rotating query can exclude
  // their listing ids — a starred business must never appear twice in
  // the same issue. The scoped prisma client limits this to the request
  // workspace, like the rotating query below.
  const rawStarred = await prisma.starredBoardSubscription.findMany({
    where: { status: { in: [...STARRED_SHOWING_STATUSES] } },
    orderBy: { startedAt: "asc" },
    take: STARRED_MAX_SPOTS,
    include: {
      spotlight: {
        include: {
          sponsor: { select: { businessName: true, logoUrl: true, description: true, website: true } },
        },
      },
    },
  });
  const starredSpotlightIds = rawStarred.map((r) => r.spotlightId);

  const [rawSpotlights, dateBookings] = await Promise.all([
    prisma.spotlightListing.findMany({
      where: { status: { in: ["approved", "active"] }, id: { notIn: starredSpotlightIds } },
      orderBy: [{ lastShownAt: { sort: "asc", nulls: "first" } }, { shownCount: "asc" }],
      take: spotlightCount,
      // Rotation picks the placement row; the business copy comes from
      // the profile (single source of truth, unified 2026-11-12). The
      // listing columns are legacy snapshots kept as a fallback.
      include: {
        sponsor: { select: { businessName: true, logoUrl: true, description: true, website: true } },
      },
    }),
    prisma.adBooking.findMany({
      where: { date, status: "approved" },
      include: { sponsor: { select: { businessName: true, logoUrl: true } } },
    }),
  ]);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rawEvents: EventItem[] = await (prisma as any).event.findMany({
    where: { status: "approved", eventDate: { gte: date, lte: dateEndStr } },
    orderBy: { eventDate: "asc" },
  });
  const events: EventItem[] = rawEvents;

  // Starred cards first, then the rotating five; same mapping for both
  // (profile is the single source of truth, listing columns are the
  // fallback). With 0 starred sold this is exactly the old array.
  const spotlights: SpotlightItem[] = [
    ...rawStarred.map((r) => ({
      businessName: r.spotlight.sponsor.businessName,
      logoUrl: r.spotlight.sponsor.logoUrl ?? r.spotlight.logoUrl,
      description: r.spotlight.sponsor.description ?? r.spotlight.description,
      ctaLabel: r.spotlight.ctaLabel,
      ctaUrl: r.spotlight.sponsor.website ?? r.spotlight.ctaUrl,
      starred: true,
    })),
    ...rawSpotlights.map((s) => ({
      businessName: s.sponsor.businessName,
      logoUrl: s.sponsor.logoUrl ?? s.logoUrl,
      description: s.sponsor.description ?? s.description,
      ctaLabel: s.ctaLabel,
      ctaUrl: s.sponsor.website ?? s.ctaUrl,
    })),
  ];

  const presentingRaw = dateBookings.find((b) => b.type === "presenting");
  const presentingSponsor: PresentingSponsorItem | null = presentingRaw
    ? {
        businessName: presentingRaw.sponsor.businessName,
        headline: presentingRaw.headline,
        body: presentingRaw.body,
        ctaUrl: presentingRaw.ctaUrl,
        ctaLabel: presentingRaw.ctaLabel,
        imageUrl: presentingRaw.imageUrl,
        presentingBlurb: presentingRaw.presentingBlurb,
      }
    : null;

  const inArticleAds: InArticleAdItem[] = dateBookings
    .filter((b) => b.type === "in_article")
    .slice(0, Math.max(inArticleCount, dateBookings.filter((b) => b.type === "in_article").length))
    .map((b) => ({
      businessName: b.sponsor.businessName,
      headline: b.headline,
      body: b.body,
      ctaUrl: b.ctaUrl,
      ctaLabel: b.ctaLabel,
      imageUrl: b.imageUrl,
    }));

  // Callouts scheduled for this issue date (Admin > Sponsors > Bookings).
  // One per issue is enforced at booking time; extras render stacked so
  // a paid placement is never silently dropped.
  const calloutBookings = dateBookings.filter((b) => b.type === "callout");
  const callouts = calloutBookings.map(toCalloutItem);

  // Presenting Partnerships: active partners for this city. Logo bar gets all
  // of them; the spotlight rotates 2 per issue by day-of-year (fair round-robin).
  let presentingPartners: PresentingPartnerItem[] = [];
  let presentingSpotlight: PresentingPartnerItem[] = [];
  try {
    const ws = await getWorkspace();
    const active = await (prisma as any).presentingPartnership.findMany({
      where: { status: "active", workspaceIds: { has: ws.id } },
      orderBy: { createdAt: "asc" },
    });
    // Canonical identity: name/logo/website come from the directory
    // profile record; headline/body/cta stay partnership instance copy.
    const profileIds = active.map((p: any) => p.sponsorProfileId).filter(Boolean);
    const profiles = profileIds.length
      ? await basePrisma.sponsorProfile.findMany({ where: { id: { in: profileIds } }, select: { id: true, businessName: true, logoUrl: true, website: true } })
      : [];
    const profileById = new Map(profiles.map((pr: any) => [pr.id, pr]));
    presentingPartners = active.map((p: any) => ({
      businessName: profileById.get(p.sponsorProfileId)?.businessName ?? p.businessName,
      logoUrl: profileById.get(p.sponsorProfileId)?.logoUrl ?? p.logoUrl,
      website: profileById.get(p.sponsorProfileId)?.website ?? p.website,
      headline: p.headline,
      body: p.body,
      ctaUrl: p.ctaUrl,
      ctaLabel: p.ctaLabel,
      imageUrl: p.imageUrl,
    }));
    if (active.length > 0) {
      const dayOfYear = Math.floor((Date.parse(date + "T12:00:00Z") - Date.parse(new Date(date + "T12:00:00Z").getFullYear() + "-01-01T12:00:00Z")) / 86400000);
      const start = dayOfYear % active.length;
      const count = Math.min(2, active.length);
      for (let i = 0; i < count; i++) {
        presentingSpotlight.push(presentingPartners[(start + i) % active.length]);
      }
    }
  } catch {
    // PresentingPartnership table may not exist pre-migration; blocks render empty.
  }

  const emailClient = await getEmailClient(allSettings);
  const activeSubscriberRows = emailClient
    ? await prisma.subscriber.findMany({ where: { active: true }, select: { id: true, email: true } })
    : [];
  // A person can have duplicate Subscriber rows in a workspace. Queue each
  // email address once so duplicate rows never become duplicate emails.
  const activeSubscribers = dedupeSubscribersByEmail(activeSubscriberRows);
  const willSend = !!emailClient && activeSubscribers.length > 0;

  // Create Poll + PollOption DB records for any poll blocks.
  // Wrapped in try/catch so a missing Poll table (pre-migration) never blocks sending.
  const appUrl = await getWorkspaceUrl();
  const themeWs = await getWorkspace();
  const theme = { primary: themeWs.primaryColor, secondary: themeWs.secondaryColor };
  const pollBlocks = blocks.filter((b) => b.type === "poll");
  const pollsMap = new Map<string, PollData>();
  if (pollBlocks.length > 0 && db.poll) {
    for (const b of pollBlocks) {
      try {
        const blockId = String(b.content.blockId || b.id);
        const question = String(b.content.question || "What do you think?");
        const rawOptions = [b.content.option0, b.content.option1, b.content.option2, b.content.option3]
          .map(String)
          .filter(Boolean);
        if (rawOptions.length < 2) continue;
        const poll = await db.poll.create({ data: { question } });
        const options = await Promise.all(
          rawOptions.map((label: string, i: number) =>
            db.pollOption.create({ data: { pollId: poll.id, label, sortOrder: i } })
          )
        );
        pollsMap.set(blockId, { pollId: poll.id, appUrl, options: options.map((o: { id: string; label: string }) => ({ id: o.id, label: o.label })) });
      } catch {
        // Poll tables not yet created — skip poll, newsletter still sends
      }
    }
  }

  // Look up Wordy data for the newsletter date (if the template has a wordy or games block)
  const hasWordyBlock = blocks.some((b) => b.type === "wordy" || b.type === "games");
  let wordyData: WordyData | undefined;
  if (hasWordyBlock) {
    try {
      const wordyWord = await prisma.wordyWord.findUnique({ where: await workspaceUnique("date", date) });
      if (wordyWord) {
        const puzzleNum = wordyWord.puzzleNum ?? (await prisma.wordyWord.count({ where: { date: { lte: date } } }));
        wordyData = { puzzleNum, wordLength: wordyWord.word.length, appUrl };
      }
    } catch { /* WordyWord table may not exist yet */ }
  }

  // Fetch the weather snapshot at send time (if the template has a weather block).
  // Wrapped in try/catch so a weather API hiccup never blocks the send.
  const weatherBlock = blocks.find((b) => b.type === "weather");
  let weatherData: WeatherSnapshot | undefined;
  if (weatherBlock || hasWeatherHeaderBlock(blocks)) {
    try {
      const ws = await getWorkspace();
      const blockLat = parseFloat(String(weatherBlock?.content.latitude || ""));
      const blockLon = parseFloat(String(weatherBlock?.content.longitude || ""));
      // Block-level coordinates override the workspace location when set
      const lat = !Number.isNaN(blockLat) ? blockLat : ws.latitude ?? 39.8403;
      const lon = !Number.isNaN(blockLon) ? blockLon : ws.longitude ?? -88.9454;
      const locationName = String(weatherBlock?.content.locationName || "") || ws.area || "Decatur";
      const timezone = ws.timezone || "America/Chicago";
      weatherData = await fetchWeatherSnapshot(lat, lon, locationName, timezone);
    } catch {
      // Weather unavailable — the block renders a graceful placeholder
    }
  }

  // Resolve any manually selected product_spotlight products for this
  // workspace. Missing/inactive selections render empty; never blocks a send.
  const productSpotlights = await resolveProductSpotlightItems(blocks, appUrl);

  // Same for guide_spotlight blocks: only active guides in this workspace
  // resolve. Missing/inactive selections render empty; never blocks a send.
  const guideSpotlights = await resolveGuideSpotlightItems(blocks, appUrl);

  // Gist Board: live approved posts ride along automatically, directly
  // above the Community Partners spotlight block (or at the end when the
  // template has no spotlight block). No editor change needed: the block
  // is appended at send time, and an empty board renders the invite
  // section so every issue carries a way onto the board.
  let boardItems: Awaited<ReturnType<typeof getActiveBoardPosts>> = [];
  try {
    const ws = await getWorkspace();
    boardItems = await getActiveBoardPosts(ws.id);
    if (!blocks.some((b) => b.type === "board")) {
      const boardBlock: Block = { id: "board-auto", type: "board", content: {} };
      const spotlightIdx = blocks.findIndex((b) => b.type === "spotlight");
      if (spotlightIdx >= 0) blocks.splice(spotlightIdx, 0, boardBlock);
      else blocks.push(boardBlock);
    }
  } catch {
    // Board lookup never blocks a send.
  }

  // Package placements promised for this issue date. Blocks auto-insert
  // so a promised featured or compact placement always renders.
  const placements = await loadIssuePlacements(date);
  blocks = insertPlacementBlocks(blocks, placements);

  // Render HTML once. Open/click tracking links embed a recipient-id
  // placeholder that gets swapped in per-recipient below, so the template
  // only needs to be rendered a single time regardless of list size.
  const htmlBody = renderTemplate(
    blocks,
    articles.map((a) => ({ ...a, publishedAt: a.publishedAt })),
    { spotlights, presentingSponsor, presentingPartners, presentingSpotlight, inArticleAds, callouts, boardItems, featuredAd: placements.featuredAd, compactReminder: placements.compactReminder, plusSupporters },
    willSend ? { baseUrl: appUrl, sign: signTrackingUrl } : undefined,
    events,
    pollsMap,
    wordyData,
    weatherData,
    theme,
    productSpotlights,
    guideSpotlights,
    preheader,
    { workspaceSlug: sendWorkspace.slug, appUrl }
  )
    .replace(
      /\{\{UNSUBSCRIBE_URL\}\}/g,
      willSend
        ? `${appUrl}/unsubscribe?r=RIDPLACEHOLDER&email=EMAILPLACEHOLDER`
        : `${appUrl}/unsubscribe`
    )
    .replace(/\{\{PROFILE_URL\}\}/g, willSend ? `${appUrl}/profile?r=RIDPLACEHOLDER` : `${appUrl}/profile`)
    .replace(/\{\{APP_URL\}\}/g, appUrl);

  // Create referral codes now so the queue processor can read them per
  // recipient; the codes themselves are created once, here.
  const hasReferral = htmlBody.includes("REFCODEPLACEHOLDER");
  if (hasReferral && activeSubscribers.length > 0) {
    const subscriberIds = activeSubscribers.map((s) => s.id);
    const existingCodes = await db.referralCode.findMany({
      where: { subscriberId: { in: subscriberIds } },
    });
    const hasCode = new Set(existingCodes.map((rc: { subscriberId: string }) => rc.subscriberId));
    const missingSubscribers = activeSubscribers.filter((s) => !hasCode.has(s.id));
    for (const sub of missingSubscribers) {
      for (let attempt = 0; attempt < 5; attempt++) {
        try {
          const code = generateRefCode();
          await db.referralCode.create({ data: { subscriberId: sub.id, code } });
          break;
        } catch {
          // unique constraint violation — retry with new code
        }
      }
    }
  }

  // Clean snapshot for public archive: no tracking tokens, no personalization.
  // The Deals block shows the non-buyer pitch here (no per-recipient buyer data).
  const htmlSnapshot = resolveDealsPlaceholders(
    renderTemplate(
      blocks,
      articles.map((a) => ({ ...a, publishedAt: a.publishedAt })),
      { spotlights, presentingSponsor, presentingPartners, presentingSpotlight, inArticleAds, callouts, boardItems, featuredAd: placements.featuredAd, compactReminder: placements.compactReminder, plusSupporters },
      undefined,
      events,
      pollsMap,
      wordyData,
      weatherData,
      theme,
      productSpotlights,
      guideSpotlights,
      preheader,
      { workspaceSlug: sendWorkspace.slug, appUrl }
    )
      .replace(/\{\{UNSUBSCRIBE_URL\}\}/g, `${appUrl}/unsubscribe`)
      .replace(/\{\{PROFILE_URL\}\}/g, `${appUrl}/profile`)
      .replace(/\{\{APP_URL\}\}/g, appUrl),
    dealsCopy,
    plusLaunched ? `${appUrl}/plus?source=newsletter` : `${appUrl}/deals?source=newsletter`
  );

  // The send itself runs in the background (see /api/cron/newsletter-queue):
  // this request only validates, renders, and queues the send, then returns
  // immediately. That keeps the browser under Cloudflare's 100s proxy
  // timeout (a full send takes minutes) and lets Decatur and Effingham
  // sends be queued at the same time from two tabs — each workspace's send
  // is its own queue row, and the processor works through them one at a
  // time so the two never fight over the SES rate limit.
  const status = emailClient ? "sending" : "draft";

  const newsletterSend = await prisma.newsletterSend.create({
    data: {
      subject,
      preheader: preheader || null,
      htmlBody,
      htmlSnapshot,
      recipientCount: willSend ? activeSubscribers.length : 0,
      status,
      dealsCopy,
      scheduledNewsletterId: opts.scheduledNewsletterId ?? null,
    },
  });

  if (willSend) await markPlacementsDelivered(placements);
  if (willSend) await markCalloutsDelivered(calloutBookings.map((b) => b.id), newsletterSend.id);

  // Link polls to this send
  if (pollsMap.size > 0 && db.poll) {
    try {
      const pollIds = Array.from(pollsMap.values()).map((p) => p.pollId);
      await db.poll.updateMany({ where: { id: { in: pollIds } }, data: { newsletterSendId: newsletterSend.id } });
    } catch {
      // Non-fatal if poll tables don't exist yet
    }
  }

  if (willSend) {
    // Single bulk INSERT instead of one round-trip per subscriber. The
    // queue processor picks these rows up and sends them; recipients with
    // a resendEmailId are already sent and never re-sent.
    await prisma.newsletterRecipient.createMany({
      data: activeSubscribers.map((s) => ({
        newsletterSendId: newsletterSend.id,
        subscriberId: s.id,
        email: s.email,
      })),
    });
  }

  // Record spotlight appearances and update rotation counters now, at queue
  // time, so the rotation advances even though the SES send happens in the
  // background. (Previously this ran after a successful synchronous send; a
  // queued send completes within minutes in the normal case.)
  await Promise.all([
    ...rawSpotlights.map((s) =>
      prisma.spotlightListing.update({
        where: { id: s.id },
        data: { lastShownAt: new Date(), shownCount: { increment: 1 } },
      })
    ),
    ...rawSpotlights.map((s) =>
      prisma.newsletterSendSpotlight.create({
        data: { newsletterSendId: newsletterSend.id, spotlightId: s.id },
      })
    ),
    ...rawStarred.map((r) =>
      prisma.spotlightListing.update({
        where: { id: r.spotlightId },
        data: { lastShownAt: new Date(), shownCount: { increment: 1 } },
      })
    ),
    ...rawStarred.map((r) =>
      prisma.newsletterSendSpotlight.create({
        data: { newsletterSendId: newsletterSend.id, spotlightId: r.spotlightId },
      })
    ),
  ]);

  if (status === "draft") {
    return {
      sendId: newsletterSend.id,
      recipientCount: 0,
      status,
      message:
        "Newsletter saved as draft. Configure SMTP in Settings to send to your list.",
    };
  }

  return {
    sendId: newsletterSend.id,
    recipientCount: activeSubscribers.length,
    status,
    message: `Sending in the background to ${activeSubscribers.length.toLocaleString()} subscribers. You can close this tab; check Recent Sends for the result.`,
  };
}
