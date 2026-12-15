// Server-side portal package data (Dec 2026): the signed-in business's
// package clients, applications, assigned placements, and capacity
// state, scoped strictly to their SponsorProfile and workspace. Package
// pricing is Decatur only: Effingham portals get no catalog and no
// Decatur prices, just the launching-in-Decatur-first state.
import { basePrisma } from "./db-base";
import {
  PACKAGES,
  PRESENTING_PACKAGE_CAP,
  PACKAGE_REVIEW_BOOKING_URL,
  packageByKey,
} from "./packages";
import { placementBelongsToProfile, placementEditable } from "./portal-package";

const LIVE_CLIENT_STATUSES = ["pending_payment", "active", "past_due", "cancelled"];

export interface PortalProfileRef {
  id: string;
  workspaceId: string;
  businessName: string;
  email: string;
  category: string | null;
}

export async function ownPackageClients(profile: PortalProfileRef) {
  return basePrisma.packageClient.findMany({
    where: {
      workspaceId: profile.workspaceId,
      OR: [
        { sponsorId: profile.id },
        // Legacy rows created before sponsor linking: exact email match
        // in the same workspace only.
        { sponsorId: null, email: profile.email.toLowerCase() },
      ],
    },
    orderBy: { createdAt: "desc" },
  });
}

export async function getPortalPackage(profile: PortalProfileRef) {
  const workspace = await basePrisma.workspace.findUnique({
    where: { id: profile.workspaceId },
    select: { slug: true },
  });
  const isDecatur = workspace?.slug === "decatur";
  const today = new Date().toISOString().slice(0, 10);

  const [clients, applications] = await Promise.all([
    ownPackageClients(profile),
    basePrisma.packageApplication.findMany({
      where: {
        workspaceId: profile.workspaceId,
        OR: [
          { sponsorId: profile.id },
          { sponsorId: null, email: profile.email.toLowerCase() },
        ],
      },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
  ]);
  const clientIds = clients.map((c) => c.id);

  const placementRows = await basePrisma.placementEntry.findMany({
    where: {
      workspaceId: profile.workspaceId,
      OR: [
        ...(clientIds.length ? [{ packageClientId: { in: clientIds } }] : []),
        { businessName: profile.businessName, packageKey: { not: null } },
      ],
    },
    orderBy: [{ date: "asc" }, { format: "asc" }],
    take: 200,
  });
  const placements = placementRows
    .filter((p) => placementBelongsToProfile(p, profile, clientIds))
    .map((p) => ({
      id: p.id,
      packageClientId: p.packageClientId,
      packageKey: p.packageKey,
      packageName: p.packageKey ? packageByKey(p.packageKey)?.name || p.packageKey : null,
      format: p.format,
      formatLabel: p.format === "featured" ? "Featured ad" : "Solo spotlight listing",
      date: p.date,
      headline: p.headline,
      body: p.body,
      ctaLabel: p.ctaLabel,
      ctaUrl: p.ctaUrl,
      imageUrl: p.imageUrl,
      status: p.status,
      actionCode: p.actionCode,
      actionCount: p.actionCount,
      editable: placementEditable(p.status, p.date, today),
      editStatus: p.editStatus,
      pending:
        p.editStatus === "pending"
          ? {
              headline: p.pendingHeadline,
              body: p.pendingBody,
              ctaLabel: p.pendingCtaLabel,
              ctaUrl: p.pendingCtaUrl,
              imageUrl: p.pendingImageUrl,
            }
          : null,
    }));

  // Capacity surface for the apply form (Decatur only). Category names
  // of held Presenting positions are shown so a business can see a
  // conflict before applying; no other business names leak.
  let capacity = null;
  if (isDecatur) {
    const presenting = await basePrisma.packageClient.findMany({
      where: {
        workspaceId: profile.workspaceId,
        packageKey: "presenting_partner",
        status: { in: LIVE_CLIENT_STATUSES },
      },
      select: { category: true, sponsorId: true },
    });
    capacity = {
      presentingCap: PRESENTING_PACKAGE_CAP,
      presentingTaken: presenting.length,
      presentingLeft: Math.max(0, PRESENTING_PACKAGE_CAP - presenting.length),
      presentingCategoriesTaken: Array.from(
        new Set(
          presenting
            .filter((c) => c.sponsorId !== profile.id && c.category)
            .map((c) => c.category as string)
        )
      ),
    };
  }

  return {
    isDecatur,
    catalog: isDecatur
      ? PACKAGES.map((p) => ({
          key: p.key,
          slug: p.slug,
          name: p.name,
          priceCents: p.priceCents,
          goal: p.goal,
          tagline: p.tagline,
          featuredPerMonth: p.featuredPerMonth,
          compactPerMonth: p.compactPerMonth,
          starred: p.starred,
          creative: p.creative,
          refreshes: p.refreshes,
          reporting: p.reporting,
          badge: p.badge || null,
          recommended: !!p.recommended,
          monthlyReview: p.monthlyReview,
        }))
      : [],
    capacity,
    reviewBookingUrl: PACKAGE_REVIEW_BOOKING_URL,
    clients: clients.map((c) => {
      const def = packageByKey(c.packageKey);
      const mine = placements.filter((p) => p.packageClientId === c.id);
      const cycle = new Date().toISOString().slice(0, 7);
      const thisCycle = mine.filter((p) => p.date.startsWith(cycle) && p.status !== "cancelled");
      return {
        id: c.id,
        packageKey: c.packageKey,
        packageName: def?.name || c.packageKey,
        priceCents: def?.priceCents ?? null,
        status: c.status,
        category: c.category,
        currentPeriodStart: c.currentPeriodStart?.toISOString() || null,
        currentPeriodEnd: c.currentPeriodEnd?.toISOString() || null,
        cancelAtPeriodEnd: c.cancelAtPeriodEnd,
        holdExpiresAt: c.holdExpiresAt?.toISOString() || null,
        premiumIncluded: true,
        starredIncluded: !!def?.starred,
        featuredPerMonth: def?.featuredPerMonth ?? 0,
        compactPerMonth: def?.compactPerMonth ?? 0,
        scheduledThisCycle: {
          featured: thisCycle.filter((p) => p.format === "featured").length,
          compact: thisCycle.filter((p) => p.format === "compact").length,
          delivered: thisCycle.filter((p) => p.status === "delivered").length,
        },
        offerWallStatus: c.offerWallStatus,
        offerWallText: c.offerWallText,
        approvalStatus: c.approvalStatus,
        approvalRound: c.approvalRound,
        refreshesUsed: c.refreshesUsed,
        refreshesPerMonth: def?.refreshesPerMonth ?? 0,
        assetDeadline: c.assetDeadline,
        intakePath: `/package-intake/${c.intakeToken}`,
        reviewStatus: c.reviewStatus,
        reviewBookedFor: c.reviewBookedFor,
        intake: {
          goal: c.goal,
          offer: c.offer,
          destinationUrl: c.destinationUrl,
          actionCode: c.actionCode,
          imageUrl: c.imageUrl,
        },
      };
    }),
    applications: applications.map((a) => ({
      id: a.id,
      packageKey: a.packageKey,
      packageName: packageByKey(a.packageKey)?.name || a.packageKey,
      status: a.status,
      desiredStart: a.desiredStart,
      createdAt: a.createdAt.toISOString(),
    })),
    placements,
  };
}
