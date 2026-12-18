import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getWeekBookingStats, shapePortalWeekBooking } from "@/lib/sponsor-week-stats";
import { STARRED_LIVE_STATUSES, STARRED_MAX_SPOTS } from "@/lib/starred-board";
import { personalCellData } from "@/lib/personal-cell";
import { getPortalPackage } from "@/lib/portal-package-data";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const token = new URL(req.url).searchParams.get("token");
  if (!token) return NextResponse.json({ error: "Token required." }, { status: 400 });

  const profile = await prisma.sponsorProfile.findUnique({
    where: { magicToken: token },
    include: {
      spotlights: { orderBy: { createdAt: "desc" } },
      bookings: { orderBy: { date: "asc" } },
    },
  });

  if (!profile) return NextResponse.json({ error: "Invalid or expired link." }, { status: 404 });

  // Portal visit tracking (2026-12-03): stamp the visit so the admin
  // dashboard can show how many sponsors actually use their portal.
  // A stamp failure must never break the portal load.
  try {
    await prisma.sponsorProfile.update({
      where: { id: profile.id },
      data: { lastPortalVisitAt: new Date() },
    });
  } catch {
    // ignore: visit tracking is best-effort
  }

  // Clicks attributed to this sponsor's business name
  const clicks = await prisma.linkClick.findMany({
    where: {
      label: profile.businessName,
      linkType: { in: ["spotlight", "in_article_ad", "presenting_sponsor", "featured_ad", "compact_reminder"] },
    },
    select: { linkType: true, createdAt: true },
  });

  const spotlightClicks = clicks.filter((c) => c.linkType === "spotlight").length;
  const adClicks = clicks.filter((c) => c.linkType !== "spotlight").length;

  // Per-booking click counts
  const BOOKING_LINK_TYPE: Record<string, string> = {
    in_article: "in_article_ad",
    presenting: "presenting_sponsor",
  };
  const bookingClicks: Record<string, number> = {};
  for (const booking of profile.bookings) {
    const linkType = BOOKING_LINK_TYPE[booking.type];
    bookingClicks[booking.id] = clicks.filter(
      (c) => c.linkType === linkType && c.createdAt.toISOString().slice(0, 10) === booking.date
    ).length;
  }

  // ── Impressions ──────────────────────────────────────────────────────────
  // Spotlight: unique opens across all sends where this spotlight appeared
  const spotlightIds = profile.spotlights.map((s) => s.id);
  let spotlightImpressions = 0;

  if (spotlightIds.length > 0) {
    const appearances = await prisma.newsletterSendSpotlight.findMany({
      where: { spotlightId: { in: spotlightIds } },
      select: { newsletterSendId: true },
    });
    const sendIds = Array.from(new Set(appearances.map((a) => a.newsletterSendId)));
    if (sendIds.length > 0) {
      spotlightImpressions = await prisma.newsletterRecipient.count({
        where: { newsletterSendId: { in: sendIds }, openCount: { gt: 0 } },
      });
    }
  }

  // Booking: unique opens of the newsletter on each booking's date
  const bookingImpressions: Record<string, number> = {};
  const bookingDates = Array.from(new Set(profile.bookings.map((b) => b.date)));

  for (const date of bookingDates) {
    const send = await prisma.newsletterSend.findFirst({
      where: {
        sentAt: { gte: new Date(date + "T00:00:00Z"), lte: new Date(date + "T23:59:59Z") },
        status: "sent",
      },
      select: { id: true },
    });
    if (send) {
      const opens = await prisma.newsletterRecipient.count({
        where: { newsletterSendId: send.id, openCount: { gt: 0 } },
      });
      for (const booking of profile.bookings.filter((b) => b.date === date)) {
        bookingImpressions[booking.id] = opens;
      }
    }
  }

  const adImpressions = Object.values(bookingImpressions).reduce((s, n) => s + n, 0);

  // Game (Decatur Wordy / Gist Match) impressions & clicks for presenting-sponsor bookings
  const presentingBookingIds = profile.bookings.filter((b) => b.type === "presenting").map((b) => b.id);
  const bookingGameStats: Record<
    string,
    { wordyImpressions: number; wordyClicks: number; matchImpressions: number; matchClicks: number }
  > = {};

  if (presentingBookingIds.length > 0) {
    const gameGroups = await prisma.gameSponsorEvent.groupBy({
      by: ["bookingId", "game", "eventType"],
      where: { bookingId: { in: presentingBookingIds } },
      _count: true,
    });
    for (const id of presentingBookingIds) {
      bookingGameStats[id] = { wordyImpressions: 0, wordyClicks: 0, matchImpressions: 0, matchClicks: 0 };
    }
    for (const g of gameGroups) {
      const stats = bookingGameStats[g.bookingId];
      const n = g._count as unknown as number;
      if (g.game === "wordy" && g.eventType === "impression") stats.wordyImpressions += n;
      else if (g.game === "wordy" && g.eventType === "click") stats.wordyClicks += n;
      else if (g.game === "match" && g.eventType === "impression") stats.matchImpressions += n;
      else if (g.game === "match" && g.eventType === "click") stats.matchClicks += n;
    }
  }

  // -- Weekly bookings (new system) -------------------------------------------
  // Stripe session IDs are never exposed; the portal shows payment state only.
  const weekBookingsRaw = await prisma.sponsorWeekBooking.findMany({
    where: { sponsorId: profile.id },
    include: { week: { select: { weekStart: true } } },
    orderBy: { week: { weekStart: "desc" } },
  });
  const weekBookings = [];
  for (const b of weekBookingsRaw) {
    const stats = await getWeekBookingStats({
      businessName: b.businessName,
      tier: b.tier,
      weekStart: b.week.weekStart,
    });
    weekBookings.push(
      shapePortalWeekBooking(
        {
          id: b.id,
          tier: b.tier,
          weekStart: b.week.weekStart,
          status: b.status,
          amountCents: b.amountCents,
          paidAt: b.paidAt,
          businessName: b.businessName,
          logoUrl: b.logoUrl,
          website: b.website,
          aboutText: b.aboutText,
          chadWritesCopy: b.chadWritesCopy,
          finalAdCopy: b.finalAdCopy,
        },
        stats
      )
    );
  }

  // -- Starred Community Board subscriptions --------------------------------
  // The profile's subscriptions (live ones drive the portal buy/manage UI)
  // plus workspace availability for the "n of 5 left" state.
  const starredRows = await prisma.starredBoardSubscription.findMany({
    where: { sponsorId: profile.id },
    include: { spotlight: { select: { businessName: true } } },
    orderBy: { createdAt: "desc" },
  });
  const starredSubscriptions = starredRows.map((s) => ({
    id: s.id,
    spotlightId: s.spotlightId,
    businessName: s.spotlight.businessName,
    status: s.status,
    startedAt: s.startedAt ? s.startedAt.toISOString() : null,
    currentPeriodEnd: s.currentPeriodEnd ? s.currentPeriodEnd.toISOString() : null,
    cancelAtPeriodEnd: s.cancelAtPeriodEnd,
    monthlyAmountCents: s.monthlyAmountCents,
  }));
  const starredTaken = await prisma.starredBoardSubscription.count({
    where: { workspaceId: profile.workspaceId, status: { in: [...STARRED_LIVE_STATUSES] } },
  });
  const starredAvailability = {
    spotsTotal: STARRED_MAX_SPOTS,
    spotsTaken: starredTaken,
    spotsLeft: Math.max(0, STARRED_MAX_SPOTS - starredTaken),
  };

  // -- Premium Directory subscriptions --------------------------------------
  // The profile's subscriptions (live ones drive the portal buy/manage UI).
  const premiumRows = await prisma.premiumDirectorySubscription.findMany({
    where: { sponsorId: profile.id },
    include: { spotlight: { select: { businessName: true } } },
    orderBy: { createdAt: "desc" },
  });
  const premiumSubscriptions = premiumRows.map((s) => ({
    id: s.id,
    spotlightId: s.spotlightId,
    businessName: s.spotlight.businessName,
    status: s.status,
    startedAt: s.startedAt ? s.startedAt.toISOString() : null,
    currentPeriodEnd: s.currentPeriodEnd ? s.currentPeriodEnd.toISOString() : null,
    cancelAtPeriodEnd: s.cancelAtPeriodEnd,
    monthlyAmountCents: s.monthlyAmountCents,
  }));

  // Package state for this business (Dec 2026): catalog, capacity, own
  // clients/applications/placements. Decatur pricing never reaches an
  // Effingham portal; see lib/portal-package-data.
  const packageState = await getPortalPackage(profile).catch(() => null);

  // Never echo the magic token back: the portal already holds it in the
  // URL, and the profile object should not carry the credential around.
  const { magicToken: _magicToken, ...safeProfile } = profile;

  return NextResponse.json({
    profile: safeProfile,
    packageState,
    analytics: {
      spotlightClicks,
      spotlightImpressions,
      adClicks,
      adImpressions,
      bookingClicks,
      bookingImpressions,
      bookingGameStats,
    },
    weekBookings,
    starredSubscriptions,
    starredAvailability,
    premiumSubscriptions,
  });
}

export async function PATCH(req: NextRequest) {
  const body = await req.json();
  const { token, businessName, contactName } = body;
  if (!token) return NextResponse.json({ error: "Token required." }, { status: 401 });

  const profile = await prisma.sponsorProfile.findUnique({ where: { magicToken: token } });
  if (!profile) return NextResponse.json({ error: "Invalid token." }, { status: 404 });

  const data: {
    businessName?: string;
    contactName?: string;
    personalCell?: string | null;
    textingOptInAt?: Date | null;
  } = {};
  if (businessName?.trim()) data.businessName = businessName.trim();
  if (contactName?.trim()) data.contactName = contactName.trim();
  // Private personal cell + texting consent. No preserveBlank here: in
  // the portal, clearing the field or unchecking the box is an explicit
  // edit and must take effect.
  const cell = personalCellData(body, profile);
  if (cell.error) return NextResponse.json({ error: cell.error }, { status: 400 });
  Object.assign(data, cell.data);

  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: "Nothing to update." }, { status: 400 });
  }

  const updated = await prisma.sponsorProfile.update({ where: { id: profile.id }, data });
  return NextResponse.json({ profile: updated });
}

