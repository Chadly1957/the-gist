import { getWorkspace, getWorkspaceUrl } from "@/lib/workspace";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getAdminSession } from "@/lib/auth";
import { sponsorSlug } from "@/lib/sponsor-slug";
import { STARRED_LIVE_STATUSES, STARRED_MAX_SPOTS } from "@/lib/starred-board";
import { PREMIUM_LIVE_STATUSES } from "@/lib/premium-directory";
import { classifyGrant } from "@/lib/free-grants";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const [spotlights, bookings, profiles, kitSends, starredRows, premiumRows, packageClients] = await Promise.all([
      prisma.spotlightListing.findMany({
        orderBy: { createdAt: "desc" },
        include: { sponsor: { select: { businessName: true, contactName: true, email: true, magicToken: true } } },
      }),
      prisma.adBooking.findMany({
        orderBy: { date: "asc" },
        include: { sponsor: { select: { businessName: true, contactName: true, email: true } } },
      }),
      prisma.sponsorProfile.findMany({
        orderBy: { createdAt: "desc" },
        select: { id: true, businessName: true, contactName: true, email: true, phone: true, personalCell: true, textingOptInAt: true, website: true, magicToken: true, active: true, notes: true, createdAt: true },
      }),
      // Amp Kit: kit sends newest first, so the first row seen per
      // sponsor is their most recent kit.
      prisma.sponsorKitSend.findMany({
        orderBy: { sentAt: "desc" },
        select: { sponsorId: true, sentAt: true },
      }),
      // Starred Community Board: live subscriptions per listing, plus the
      // workspace count for the "Starred n/5" counter.
      prisma.starredBoardSubscription.findMany({
        where: { status: { in: [...STARRED_LIVE_STATUSES] } },
        select: { id: true, spotlightId: true, status: true, startedAt: true, currentPeriodEnd: true, cancelAtPeriodEnd: true, monthlyAmountCents: true, stripeSubscriptionId: true, stripeSessionId: true },
      }),
      // Premium Directory: live subscriptions per listing, plus the
      // workspace count for the "Premium n" counter.
      prisma.premiumDirectorySubscription.findMany({
        where: { status: { in: [...PREMIUM_LIVE_STATUSES] } },
        select: { id: true, spotlightId: true, status: true, startedAt: true, currentPeriodEnd: true, cancelAtPeriodEnd: true, monthlyAmountCents: true, stripeSubscriptionId: true, stripeSessionId: true },
      }),
      // Package entitlements, so $0 package rows are not mistaken for
      // free grants in the toggle UI.
      prisma.packageClient.findMany({
        select: { premiumSubscriptionId: true, starredSubscriptionId: true },
      }),
    ]);

    const appUrl = await getWorkspaceUrl();

    const lastKitBySponsor = new Map<string, string>();
    for (const row of kitSends) {
      if (!lastKitBySponsor.has(row.sponsorId)) {
        lastKitBySponsor.set(row.sponsorId, row.sentAt.toISOString());
      }
    }

    const starredBySpotlight = new Map<string, {
      id: string; status: string; startedAt: string | null; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean; source: string;
    }>();
    const packageStarredIds: string[] = [];
    const packagePremiumIds: string[] = [];
    for (const c of packageClients) {
      if (c.starredSubscriptionId) packageStarredIds.push(c.starredSubscriptionId);
      if (c.premiumSubscriptionId) packagePremiumIds.push(c.premiumSubscriptionId);
    }
    for (const row of starredRows) {
      if (!starredBySpotlight.has(row.spotlightId)) {
        starredBySpotlight.set(row.spotlightId, {
          id: row.id,
          status: row.status,
          startedAt: row.startedAt ? row.startedAt.toISOString() : null,
          currentPeriodEnd: row.currentPeriodEnd ? row.currentPeriodEnd.toISOString() : null,
          cancelAtPeriodEnd: row.cancelAtPeriodEnd,
          source: classifyGrant(row, packageStarredIds),
        });
      }
    }

    const premiumBySpotlight = new Map<string, {
      id: string; status: string; startedAt: string | null; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean; source: string;
    }>();
    for (const row of premiumRows) {
      if (!premiumBySpotlight.has(row.spotlightId)) {
        premiumBySpotlight.set(row.spotlightId, {
          id: row.id,
          status: row.status,
          startedAt: row.startedAt ? row.startedAt.toISOString() : null,
          currentPeriodEnd: row.currentPeriodEnd ? row.currentPeriodEnd.toISOString() : null,
          cancelAtPeriodEnd: row.cancelAtPeriodEnd,
          source: classifyGrant(row, packagePremiumIds),
        });
      }
    }

    // Callout click counts per booking (LinkClick.adBookingId).
    let calloutClicks = new Map<string, number>();
    try {
      const clickRows = await prisma.linkClick.groupBy({
        by: ["adBookingId"],
        where: { linkType: "callout", adBookingId: { not: null } },
        _count: { _all: true },
      });
      for (const row of clickRows) {
        if (row.adBookingId) calloutClicks.set(row.adBookingId, row._count._all);
      }
    } catch {
      // adBookingId column not migrated yet; clicks show as 0.
      calloutClicks = new Map();
    }

    const workspace = await getWorkspace();

    return NextResponse.json({
      workspaceName: workspace.name,
      workspaceArea: workspace.area,
      spotlights: spotlights.map((s) => ({ ...s, starred: starredBySpotlight.get(s.id) ?? null, premium: premiumBySpotlight.get(s.id) ?? null })),
      starredCount: starredRows.length,
      starredMax: STARRED_MAX_SPOTS,
      premiumCount: premiumRows.length,
      bookings: bookings.map((b) => ({ ...b, clicks: calloutClicks.get(b.id) ?? 0 })),
      profiles: profiles.map((p) => ({
        ...p,
        portalUrl: `${appUrl}/sponsor/portal?token=${p.magicToken}`,
        joinUrl: `${appUrl}/join/${sponsorSlug(p)}`,
        lastKitSentAt: lastKitBySponsor.get(p.id) ?? null,
      })),
    });
  } catch (err) {
    console.error("[admin/sponsors] GET failed:", err);
    return NextResponse.json({ spotlights: [], bookings: [], profiles: [], error: "Database error — run prisma db push if you just added a schema field." }, { status: 500 });
  }
}
